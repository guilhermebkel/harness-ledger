import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { SITE_DIR } from "./check-seo.mjs";

const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]";
const SKIP_TEXT = /skip/iu;

const idsOf = (document, value) => (value ?? "").split(/\s+/u).filter(Boolean).map((id) => document.getElementById(id));

const checkSkipLink = (document) => {
  const [first] = document.body.querySelectorAll(FOCUSABLE);
  if (first === undefined || !SKIP_TEXT.test(first.textContent) || !first.getAttribute("href")?.startsWith("#")) {
    return ["skip link: the first focusable element must be a link to #id that says skip"];
  }
  const target = first.getAttribute("href").slice(1);
  return document.getElementById(target) === null ? [`skip link: no element with id ${target}`] : [];
};

// Why: the page has one main (the target of the skip link) and at least one header and footer for assistive technology to find.
const REGION_RULES = { main: { exactly: 1 }, header: { exactly: undefined }, footer: { exactly: undefined } };

const checkRegions = (document) => {
  return Object.entries(REGION_RULES).flatMap(([name, { exactly }]) => {
    const count = document.querySelectorAll(name).length;
    const isOk = exactly === undefined ? count >= 1 : count === exactly;
    const expected = exactly === undefined ? "at least one" : `${exactly}`;
    return isOk ? [] : [`${name}: ${count} found, expected ${expected}`];
  });
};

const checkSections = (document) => {
  return [...document.querySelectorAll("main section")].flatMap((section) => {
    const label = section.id || section.className || "section";
    const targets = idsOf(document, section.getAttribute("aria-labelledby"));
    if (targets.length !== 1 || targets[0] === null) {
      return [`section ${label}: aria-labelledby must name one existing element`];
    }
    return [];
  });
};

const isNamed = (document, node) => {
  if ((node.getAttribute("aria-label") ?? "") !== "") {
    return true;
  }
  const targets = idsOf(document, node.getAttribute("aria-labelledby"));
  return targets.length > 0 && targets.every((target) => target !== null);
};

const checkAlternatives = (document) => {
  const images = [...document.querySelectorAll("img")]
    .filter((node) => !node.hasAttribute("alt"))
    .map((node) => `img without alt: ${node.getAttribute("src")}`);
  const pictures = [...document.querySelectorAll("svg[role=\"img\"]")]
    .filter((node) => !isNamed(document, node))
    .map(() => "svg role=img without a name (aria-label or aria-labelledby to an existing element)");
  return [...images, ...pictures];
};

export const checkLandmarks = (html) => {
  const { document } = new JSDOM(html).window;
  return [
    ...checkSkipLink(document),
    ...checkRegions(document),
    ...checkSections(document),
    ...checkAlternatives(document),
  ];
};

const isMain = () => {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
};

if (isMain()) {
  const html = readFileSync(join(SITE_DIR, "index.html"), "utf8");
  const problems = checkLandmarks(html);
  if (problems.length > 0) {
    process.stdout.write(`${problems.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("check-landmarks: the landing page has its skip link, regions and names.\n");
  }
}
