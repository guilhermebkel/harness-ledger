import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

// Why: the site folder is the one GitHub Pages publishes (release.yml, pages job); checks read it directly, without a build.
export const SITE_DIR = join(process.cwd(), "site");
const TITLE_MIN = 10;
const TITLE_MAX = 65;
const DESCRIPTION_MIN = 70;
const DESCRIPTION_MAX = 175;
const MAIN_WORDS_MIN = 250;
const SHARE_IMAGE_WIDTH = 1200;
const SHARE_IMAGE_HEIGHT = 630;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const PNG_SIGNATURE_BYTES = 8;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const SITEMAP_PATH = "/sitemap.xml";
const ROBOTS_FILE = "robots.txt";
const LLMS_FILE = "llms.txt";
const CNAME_FILE = "CNAME";
const NOT_FOUND_FILE = "404.html";
const REPOSITORY_URL = "https://github.com/guilhermebkel/harness-ledger";
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
const OPEN_GRAPH_KEYS = ["og:title", "og:description", "og:url", "og:type", "og:image", "og:image:width", "og:image:height", "og:image:alt", "og:site_name", "og:locale"];
const TWITTER_KEYS = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"];
const EXPECTED_TYPES = ["WebSite", "Person", "SoftwareApplication", "WebPage", "FAQPage"];
// Why: search and AI crawlers are all allowed on purpose (docs/seo-standards.md, "AI search"); a Disallow for any of them, or for every crawler, fails the check.
export const ROBOTS_AGENTS = [
  "*", "googlebot", "bingbot", "oai-searchbot", "chatgpt-user", "gptbot", "claude-searchbot", "claude-user", "claudebot",
  "perplexitybot", "perplexity-user", "google-extended", "applebot", "applebot-extended", "ccbot",
];
const LINK_TARGET = /\]\((https?:\/\/[^)\s]+)\)/gu;
const LOC_PATTERN = /<loc>([^<]*)<\/loc>/gu;
const SCHEME = /^[a-z]+:/iu;
const INDEX_FILE = /^index\.html$/u;
const FOLDER_INDEX = /\/index\.html$/u;
const HTML_SUFFIX = /\.html$/u;
const NO_INDEX = /noindex/u;

const documentOf = (html) => new JSDOM(html).window.document;

const hasNoIndex = (document) => [...document.querySelectorAll("meta[name=\"robots\"]")].some((node) => NO_INDEX.test(node.getAttribute("content") ?? ""));

const metaValues = (document, selector, attribute = "content") => [...document.querySelectorAll(selector)].map((node) => node.getAttribute(attribute));

const exactlyOne = (count, label) => (count === 1 ? [] : [`${label}: ${count} found, expected one`]);

const checkTitleAndLanguage = (document) => {
  const problems = exactlyOne(document.head.querySelectorAll("title").length, "title");
  const length = document.title.length;
  if (length < TITLE_MIN || length > TITLE_MAX) {
    problems.push(`title: ${length} characters, expected ${TITLE_MIN}-${TITLE_MAX}`);
  }
  if (!document.documentElement.getAttribute("lang")) {
    problems.push("html lang: missing");
  }
  return problems;
};

const checkDescription = (document) => {
  const descriptions = metaValues(document, "meta[name=\"description\"]");
  if (descriptions.length !== 1) {
    return [`description: ${descriptions.length} found, expected one`];
  }
  const { length } = descriptions[0];
  return length < DESCRIPTION_MIN || length > DESCRIPTION_MAX
    ? [`description: ${length} characters, expected ${DESCRIPTION_MIN}-${DESCRIPTION_MAX}`]
    : [];
};

const checkCanonical = (document, origin) => {
  const canonicals = metaValues(document, "link[rel=\"canonical\"]", "href");
  if (canonicals.length !== 1 || !canonicals[0].startsWith(`${origin}/`)) {
    return ["canonical: must be one absolute URL on the site"];
  }
  const [ogUrl] = metaValues(document, "meta[property=\"og:url\"]");
  return ogUrl === canonicals[0] ? [] : ["og:url: must equal the canonical URL"];
};

const checkShareCard = (document, origin) => {
  const problems = [];
  for (const key of OPEN_GRAPH_KEYS) {
    problems.push(...exactlyOne(metaValues(document, `meta[property="${key}"]`).length, key));
  }
  for (const key of TWITTER_KEYS) {
    problems.push(...exactlyOne(metaValues(document, `meta[name="${key}"]`).length, key));
  }
  const [image] = metaValues(document, "meta[property=\"og:image\"]");
  if (image !== undefined && !image.startsWith(`${origin}/`)) {
    problems.push("og:image: must be an absolute URL on the site");
  }
  const [width] = metaValues(document, "meta[property=\"og:image:width\"]");
  const [height] = metaValues(document, "meta[property=\"og:image:height\"]");
  if (width !== String(SHARE_IMAGE_WIDTH) || height !== String(SHARE_IMAGE_HEIGHT)) {
    problems.push(`og:image: width and height must be ${SHARE_IMAGE_WIDTH} and ${SHARE_IMAGE_HEIGHT}`);
  }
  const [card] = metaValues(document, "meta[name=\"twitter:card\"]");
  const hasSummaryCard = card === "summary_large_image";
  if (!hasSummaryCard) {
    problems.push("twitter:card: must be summary_large_image");
  }
  return problems;
};

export const readJsonLd = (document) => {
  const blocks = [...document.querySelectorAll("script[type=\"application/ld+json\"]")].map((node) => node.textContent);
  const problems = [];
  const nodes = blocks.flatMap((block) => {
    try {
      const value = JSON.parse(block);
      return value["@graph"] ?? [value];
    } catch {
      problems.push("json-ld: a script is not valid JSON");
      return [];
    }
  });
  return { nodes, problems };
};

const checkJsonLd = (document) => {
  const { nodes, problems } = readJsonLd(document);
  const ids = nodes.map((node) => node["@id"]).filter((id) => id !== undefined);
  if (new Set(ids).size !== ids.length) {
    problems.push("json-ld: an @id is used by more than one node");
  }
  const types = nodes.flatMap((node) => [node["@type"]].flat());
  for (const type of EXPECTED_TYPES) {
    if (!types.includes(type)) {
      problems.push(`json-ld: no ${type} node`);
    }
  }
  const person = nodes.find((node) => node["@type"] === "Person");
  const application = nodes.find((node) => node["@type"] === "SoftwareApplication");
  if (person && application?.author?.["@id"] !== person["@id"]) {
    problems.push("json-ld: the SoftwareApplication author must be the Person's @id");
  }
  const questions = nodes.find((node) => node["@type"] === "FAQPage")?.mainEntity ?? [];
  const summaries = [...document.querySelectorAll("summary")].map((node) => node.textContent.trim());
  for (const question of questions) {
    if (!summaries.includes(question.name)) {
      problems.push(`json-ld: FAQ question is not visible on the page: ${question.name}`);
    }
  }
  return problems;
};

const checkStaticContent = (document) => {
  const visible = document.body.cloneNode(true);
  visible.querySelectorAll("script, style").forEach((node) => node.remove());
  const words = visible.textContent.trim().split(/\s+/u).length;
  const problems = [];
  if (words < MAIN_WORDS_MIN) {
    problems.push(`content: ${words} words in the static HTML, expected at least ${MAIN_WORDS_MIN}`);
  }
  if (document.querySelectorAll("body time[datetime]").length === 0) {
    problems.push("content: no visible update date (time[datetime])");
  }
  return problems;
};

const isLocalReference = (value) => Boolean(value) && !SCHEME.test(value) && !value.startsWith("//") && !value.startsWith("#");

const checkLocalFiles = (document, dir) => {
  const references = [
    ...metaValues(document, "link[href]", "href"),
    ...metaValues(document, "script[src]", "src"),
    ...metaValues(document, "img[src]", "src"),
    ...metaValues(document, "a[href]:not([href^=\"#\"])", "href"),
  ].filter(isLocalReference);
  return references
    .map((reference) => reference.split(/[?#]/u)[0])
    .filter((path) => !existsSync(join(dir, path)))
    .map((path) => `local file is missing: ${path}`);
};

const checkAnchors = (document) => {
  return metaValues(document, "a[href^=\"#\"]", "href")
    .filter((href) => href.length > 1)
    .filter((href) => document.getElementById(href.slice(1)) === null)
    .map((href) => `anchor has no target: ${href}`);
};

const checkExternalLinks = (document) => {
  return [...document.querySelectorAll("a[target=\"_blank\"]")]
    .filter((node) => !(node.getAttribute("rel") ?? "").split(" ").includes("noopener"))
    .map((node) => `external link without rel="noopener": ${node.getAttribute("href")}`);
};

const checkFontHosts = (document) => {
  // Why: the fonts are served from this site (ADR 0013); a third-party font host is a request the page does not need.
  return ["href", "src"].flatMap((attribute) => metaValues(document, `[${attribute}]`, attribute))
    .filter((value) => FONT_HOSTS.some((host) => value.includes(host)))
    .map((value) => `font from a third-party host: ${value}`);
};

export const checkPage = (html, { origin, dir }) => {
  const document = documentOf(html);
  const problems = [
    ...exactlyOne(document.querySelectorAll("h1").length, "h1"),
    ...checkTitleAndLanguage(document),
    ...checkDescription(document),
    ...checkCanonical(document, origin),
    ...checkShareCard(document, origin),
    ...checkJsonLd(document),
    ...checkStaticContent(document),
    ...checkLocalFiles(document, dir),
    ...checkAnchors(document),
    ...checkExternalLinks(document),
    ...checkFontHosts(document),
  ];
  if (hasNoIndex(document)) {
    problems.push("robots: noindex is not allowed on this page");
  }
  return problems;
};

export const readPngSize = (buffer) => {
  // Why: the share image is read from its IHDR chunk, so a file that is not the right PNG fails the check, not a social card.
  if (buffer.subarray(0, PNG_SIGNATURE_BYTES).toString("hex") !== PNG_SIGNATURE) {
    return null;
  }
  return { width: buffer.readUInt32BE(PNG_WIDTH_OFFSET), height: buffer.readUInt32BE(PNG_HEIGHT_OFFSET) };
};

export const checkShareImageFile = (html, { dir }) => {
  const [image] = metaValues(documentOf(html), "meta[property=\"og:image\"]");
  if (image === undefined) {
    return [];
  }
  const file = join(dir, new URL(image).pathname);
  if (!existsSync(file)) {
    return [`og:image has no file: ${image}`];
  }
  const size = readPngSize(readFileSync(file));
  return size?.width === SHARE_IMAGE_WIDTH && size?.height === SHARE_IMAGE_HEIGHT
    ? []
    : [`og:image is not a ${SHARE_IMAGE_WIDTH}x${SHARE_IMAGE_HEIGHT} PNG: ${image}`];
};

const parseRobotsLine = (rawLine) => {
  // Why: a robots.txt line is "field: value", with a comment after "#"; a line without a colon says nothing.
  const line = rawLine.split("#")[0].trim();
  const separator = line.indexOf(":");
  if (separator === -1) {
    return [];
  }
  return [{ field: line.slice(0, separator).trim().toLowerCase(), value: line.slice(separator + 1).trim() }];
};

const addAgents = (state, value) => {
  const agent = value.toLowerCase();
  return { ...state, agents: state.readingRules ? [agent] : [...state.agents, agent], readingRules: false };
};

const addRule = (state) => ({ ...state, readingRules: true });

const isDisallowed = (agents, value) => Boolean(value) && agents.some((agent) => ROBOTS_AGENTS.includes(agent));

// Why: a group is its User-agent lines and the rules after them; a User-agent line after a rule starts the next group.
const ROBOTS_STEPS = {
  "user-agent": addAgents,
  "disallow": (state, value) => ({
    ...addRule(state),
    problems: isDisallowed(state.agents, value)
      ? [...state.problems, `robots: ${state.agents.join(", ")} is disallowed from ${value}`]
      : state.problems,
  }),
  "sitemap": (state, value) => ({ ...addRule(state), sitemaps: [...state.sitemaps, value] }),
};

export const checkRobots = (text, origin) => {
  const entries = text.split("\n").flatMap(parseRobotsLine);
  const start = { agents: [], readingRules: false, problems: [], sitemaps: [] };
  const state = entries.reduce((current, { field, value }) => (ROBOTS_STEPS[field] ?? addRule)(current, value), start);
  const sitemapLine = `${origin}${SITEMAP_PATH}`;
  const sitemapProblems = state.sitemaps.includes(sitemapLine) ? [] : [`robots: the sitemap line ${sitemapLine} is missing`];
  return [...state.problems, ...sitemapProblems];
};

export const checkSitemap = (xml, { origin, pageUrls }) => {
  const locations = [...xml.matchAll(LOC_PATTERN)].map((match) => match[1]);
  const problems = [];
  if (new Set(locations).size !== locations.length) {
    problems.push("sitemap: a page is listed more than once");
  }
  for (const url of pageUrls) {
    if (!locations.includes(url)) {
      problems.push(`sitemap: ${url} is missing`);
    }
  }
  for (const url of locations) {
    if (!url.startsWith(origin) || !pageUrls.includes(url)) {
      problems.push(`sitemap: ${url} is not a page of the site`);
    }
  }
  return problems;
};

const pageFileOf = (dir, url) => {
  const { pathname } = new URL(url);
  const file = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
  return join(dir, file);
};

const llmsLinkProblems = (url, { origin, dir }) => {
  if (url.startsWith(origin)) {
    // Why: a link to the site must name a page that exists; the project's documents live in the repository, so a link there is allowed too.
    const file = pageFileOf(dir, url);
    return existsSync(file) ? [] : [`llms.txt: ${url} is not a page of the site`];
  }
  return url.startsWith(REPOSITORY_URL) ? [] : [`llms.txt: ${url} is neither the site nor the repository`];
};

export const checkLlms = (text, { origin, dir }) => {
  const problems = [];
  if (!text.startsWith("# ")) {
    problems.push("llms.txt: must start with the project name as a level-1 heading");
  }
  if (!/^> /mu.test(text)) {
    problems.push("llms.txt: needs a one-line summary as a blockquote");
  }
  const linkProblems = [...text.matchAll(LINK_TARGET)].flatMap(([, url]) => llmsLinkProblems(url, { origin, dir }));
  return [...problems, ...linkProblems];
};

const listHtml = (directory) =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return listHtml(path);
    }
    return name.endsWith(".html") ? [path] : [];
  });

const urlOf = (origin, dir, file) => {
  const path = relative(dir, file).split(sep).join("/");
  const route = path.replace(INDEX_FILE, "").replace(FOLDER_INDEX, "/").replace(HTML_SUFFIX, "");
  return `${origin}/${route}`;
};

const readSiteText = (dir, name) => {
  const file = join(dir, name);
  return readFileSync(file, "utf8");
};

const pageProblemsOf = (file, { origin, dir }) => {
  const html = readFileSync(file, "utf8");
  const name = relative(dir, file);
  if (file.endsWith(NOT_FOUND_FILE)) {
    return hasNoIndex(documentOf(html)) ? [] : [`${name}: the not-found page must be noindex`];
  }
  const problems = [...checkPage(html, { origin, dir }), ...checkShareImageFile(html, { dir })];
  return problems.map((problem) => `${name}: ${problem}`);
};

export const checkSite = (dir = SITE_DIR) => {
  const origin = `https://${readSiteText(dir, CNAME_FILE).trim()}`;
  const files = listHtml(dir);
  const pageUrls = files
    .filter((file) => !file.endsWith(NOT_FOUND_FILE))
    .map((file) => urlOf(origin, dir, file));
  const pageProblems = files.flatMap((file) => pageProblemsOf(file, { origin, dir }));
  const robotsText = readSiteText(dir, ROBOTS_FILE);
  const robotsProblems = checkRobots(robotsText, origin).map((problem) => `${ROBOTS_FILE}: ${problem}`);
  const sitemapProblems = checkSitemap(readSiteText(dir, "sitemap.xml"), { origin, pageUrls });
  const llmsText = readSiteText(dir, LLMS_FILE);
  const llmsProblems = checkLlms(llmsText, { origin, dir }).map((problem) => `${LLMS_FILE}: ${problem}`);
  return [...pageProblems, ...robotsProblems, ...sitemapProblems, ...llmsProblems];
};

const isMain = () => {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
};

if (isMain()) {
  const problems = checkSite();
  if (problems.length > 0) {
    process.stdout.write(`${problems.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("check-seo: the landing page passes docs/seo-standards.md.\n");
  }
}
