import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const BYTES_PER_KIB = 1024;
// Why: the landing page is one static folder; the budgets read the files GitHub Pages serves, from this folder.
export const SITE_DIR = join(process.cwd(), "site");
// Why: the page's HTML, gzipped, includes its inline CSS, its JSON-LD and the inline picture of the diagram; the budget is the measured size plus a short margin.
export const HTML_BUDGET_KIB = 40;
// Why: a stylesheet or script the page links from this repository is counted; the owner's tag loader (gbkel.js) is outside it.
export const SCRIPT_BUDGET_KIB = 4;
export const STYLE_BUDGET_KIB = 4;
// Why: fonts are counted as files, not gzipped: woff2 is already compressed; the budget is the sum of every face the page declares.
export const FONT_BUDGET_KIB = 120;
// Why: the browser fetches the icons on load; the share image (og.png) is read by crawlers, so check-seo checks its size instead.
export const ICON_BUDGET_KIB = 8;

const FONT_FACE = /@font-face\s*\{([^}]*)\}/gu;
const FIRST_URL = /url\(["']?([^"')]+)/u;
const WOFF2_SUFFIX = ".woff2";
const SCHEME = /^[a-z]+:/iu;
const ABSOLUTE_PATH = /^\//u;
const NO_URL = "(no url)";

const isLocal = (source) => source !== undefined && !SCHEME.test(source) && !source.startsWith("//");

const fileOf = (dir, source) => join(dir, source.replace(ABSOLUTE_PATH, ""));

const gzipSizeOf = (file) => {
  const bytes = readFileSync(file);
  return gzipSync(bytes).length;
};

const sizeOf = (file) => statSync(file).size;

export const collectFontFiles = (css) => {
  return [...css.matchAll(FONT_FACE)].map((match) => FIRST_URL.exec(match[1])?.[1] ?? NO_URL);
};

export const findFontFaceProblems = (css) => {
  // Why: each @font-face loads woff2 first (the smallest format a browser reads), names a unicode-range (a subset of one script) and a font-display.
  return [...css.matchAll(FONT_FACE)].flatMap((match) => {
    const block = match[1];
    const firstUrl = FIRST_URL.exec(block)?.[1] ?? NO_URL;
    const problems = [];
    if (!firstUrl.endsWith(WOFF2_SUFFIX)) {
      problems.push(`first format is not woff2: ${firstUrl}`);
    }
    if (!block.includes("unicode-range")) {
      problems.push(`no unicode-range (not a subset): ${firstUrl}`);
    }
    if (!block.includes("font-display")) {
      problems.push(`no font-display: ${firstUrl}`);
    }
    return problems;
  });
};

export const findOverBudget = ({ label, total, budget }) => {
  return total > budget ? `${label}: ${total} bytes > ${budget}` : undefined;
};

const localSources = (document, selector, attribute) => {
  return [...document.querySelectorAll(selector)].map((node) => node.getAttribute(attribute)).filter(isLocal);
};

export const collectBudgetProblems = (dir) => {
  const html = readFileSync(join(dir, "index.html"), "utf8");
  const { document } = new JSDOM(html).window;
  const scripts = localSources(document, "script[src]:not([nomodule])", "src");
  const styles = localSources(document, "link[rel=\"stylesheet\"][href]", "href");
  const icons = localSources(document, "link[rel~=\"icon\"][href], link[rel=\"apple-touch-icon\"][href], link[rel=\"manifest\"][href]", "href");
  const inlineStyles = [...document.querySelectorAll("style")].map((node) => node.textContent);
  const fontProblems = inlineStyles.flatMap((css) => findFontFaceProblems(css));
  const fontFiles = inlineStyles
    .flatMap((css) => collectFontFiles(css))
    .filter((source) => source.endsWith(WOFF2_SUFFIX))
    .map((source) => fileOf(dir, source));
  const fontBytes = fontFiles.reduce((sum, file) => sum + sizeOf(file), 0);
  const scriptBytes = scripts.reduce((sum, source) => sum + gzipSizeOf(fileOf(dir, source)), 0);
  const styleBytes = styles.reduce((sum, source) => sum + gzipSizeOf(fileOf(dir, source)), 0);
  const iconBytes = icons.reduce((sum, source) => sum + sizeOf(fileOf(dir, source)), 0);
  const htmlBytes = Buffer.from(html);
  const problems = [
    findOverBudget({ label: "HTML (gzip)", total: gzipSync(htmlBytes).length, budget: HTML_BUDGET_KIB * BYTES_PER_KIB }),
    findOverBudget({ label: "linked scripts (gzip)", total: scriptBytes, budget: SCRIPT_BUDGET_KIB * BYTES_PER_KIB }),
    findOverBudget({ label: "linked styles (gzip)", total: styleBytes, budget: STYLE_BUDGET_KIB * BYTES_PER_KIB }),
    findOverBudget({ label: "fonts", total: fontBytes, budget: FONT_BUDGET_KIB * BYTES_PER_KIB }),
    findOverBudget({ label: "icons", total: iconBytes, budget: ICON_BUDGET_KIB * BYTES_PER_KIB }),
    ...fontProblems.map((problem) => `font: ${problem}`),
  ];
  return problems.filter((problem) => problem !== undefined);
};

const isMain = () => {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
};

if (isMain()) {
  const problems = collectBudgetProblems(SITE_DIR);
  if (problems.length > 0) {
    const lines = problems.map((problem) => `check-budgets: ${problem}`);
    process.stderr.write(`${lines.join("\n")}\n`);
    process.exit(1);
  }
  process.stdout.write("check-budgets: the landing page is within its budgets.\n");
}
