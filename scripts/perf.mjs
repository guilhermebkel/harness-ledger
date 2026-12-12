import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { createGzip } from "node:zlib";
import { pathToFileURL } from "node:url";
import { SITE_DIR } from "./check-seo.mjs";

export const PERF_PORT = 3115;
export const PERF_ROUTES = ["/"];
// Why: the scores are Lighthouse's 0 to 1 category scores; accessibility is 1 because a lower score is a finding, not a budget.
export const SCORE_BUDGETS = { "performance": 0.9, "accessibility": 1, "best-practices": 0.95, "seo": 0.95 };
// Why: the timings are read on the phone profile only, where the page is slowest; they are in the units Lighthouse reports (ms, unitless CLS).
export const MOBILE_TIMING_BUDGETS = {
  "largest-contentful-paint": 2000,
  "cumulative-layout-shift": 0.02,
  "total-blocking-time": 300,
};
// Why: one Lighthouse run can spike on the CI runner, so each profile runs this many times and the median of each number is the one checked.
export const RUNS_PER_PROFILE = 3;
// Why: the owner's tag loader is outside this repository; blocked as in the other sites, so its third-party chain does not move the timings.
export const BLOCKED_URL_PATTERNS = ["*static.guilherr.me*"];
const SERVER_ATTEMPTS = 100;
const SERVER_RETRY_MS = 100;
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};
const NOT_FOUND = 404;
const OK = 200;

export const findBudgetFailures = ({ route, profile, scores, timings }) => {
  const label = `${route} (${profile})`;
  const scoreFailures = Object.entries(SCORE_BUDGETS)
    .filter(([category, budget]) => scores[category] < budget)
    .map(([category, budget]) => `${label} ${category} ${scores[category]} < ${budget}`);
  const timingFailures = Object.entries(MOBILE_TIMING_BUDGETS)
    .filter(([audit, budget]) => profile === "mobile" && timings[audit] > budget)
    .map(([audit, budget]) => `${label} ${audit} ${timings[audit]} > ${budget}`);
  return [...scoreFailures, ...timingFailures];
};

const SORT_PAIR = 2;

export const findMedian = (values) => {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / SORT_PAIR);
  if (sorted.length % SORT_PAIR === 0) {
    return (sorted[middle - 1] + sorted[middle]) / SORT_PAIR;
  }
  return sorted[middle];
};

export const readMedianResult = (results) => {
  const scores = Object.fromEntries(
    Object.keys(SCORE_BUDGETS).map((category) => [
      category,
      findMedian(results.map((result) => result.scores[category])),
    ]),
  );
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [
      audit,
      findMedian(results.map((result) => result.timings[audit])),
    ]),
  );
  return { scores, timings };
};

const readResult = (lhr) => {
  const scores = Object.fromEntries(Object.entries(lhr.categories).map(([name, category]) => [name, category.score]));
  const timings = Object.fromEntries(
    Object.keys(MOBILE_TIMING_BUDGETS).map((audit) => [audit, lhr.audits[audit].numericValue]),
  );
  return { scores, timings };
};

export const findPageFile = (dir, pathname) => {
  // Why: the server answers the folder of a page with its index.html, as GitHub Pages does, and never a path outside the site folder.
  const file = join(dir, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
  return file.startsWith(dir) ? file : undefined;
};

const COMPRESSIBLE_TYPES = ["text/", "application/xml", "application/manifest+json", "image/svg+xml", "text/javascript"];
const isCompressible = (type) => COMPRESSIBLE_TYPES.some((prefix) => type.startsWith(prefix));

export const startStaticServer = (dir, port) => {
  return createServer((request, response) => {
    const file = findPageFile(dir, new URL(request.url ?? "/", "http://localhost").pathname);
    if (file === undefined || !existsSync(file) || statSync(file).isDirectory()) {
      response.writeHead(NOT_FOUND).end();
      return;
    }
    const type = MIME_TYPES[extname(file)] ?? "application/octet-stream";
    // Why: GitHub Pages gzips text files for a client that accepts it; the local server does the same, so the timings are of the bytes a visitor gets.
    if (isCompressible(type) && (request.headers["accept-encoding"] ?? "").includes("gzip")) {
      response.writeHead(OK, { "content-type": type, "content-encoding": "gzip" });
      createReadStream(file).pipe(createGzip()).pipe(response);
      return;
    }
    response.writeHead(OK, { "content-type": type });
    createReadStream(file).pipe(response);
  }).listen(port);
};

const waitForServer = async (url) => {
  // Why: the server starts in the background; the loop retries the connection, it does not sleep for a fixed time.
  for (let attempt = 0; attempt < SERVER_ATTEMPTS; attempt += 1) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, SERVER_RETRY_MS));
    }
  }
  throw new Error(`perf: the server at ${url} did not start.`);
};

const assertPortFree = async (url) => {
  // Why: a server already on the port would be measured in place of this site, so the run stops instead.
  const busy = await fetch(url).then(() => true, () => false);
  if (busy) {
    throw new Error(`perf: port ${PERF_PORT} is already in use; stop the other server and run again.`);
  }
};

const startChrome = async (chromeLauncher) => {
  try {
    // Why: chrome-launcher reads CHROME_PATH itself and otherwise finds the installed Chrome, so the script reads no environment variable.
    return await chromeLauncher.launch({
      chromeFlags: ["--headless=new", "--no-sandbox"],
    });
  } catch (error) {
    throw new Error(`perf: Chrome cannot start (${error.message}). Install Google Chrome or set CHROME_PATH.`, {
      cause: error,
    });
  }
};

const loadLighthouse = async () => {
  // Why: Lighthouse 13 needs Node 22.19 or later, and the unit tests of this file run on Node 20; loading it here keeps the import light.
  const [lighthouseModule, desktopModule, chromeLauncher] = await Promise.all([
    import("lighthouse"),
    import("lighthouse/core/config/desktop-config.js"),
    import("chrome-launcher"),
  ]);
  return { lighthouse: lighthouseModule.default, desktopConfig: desktopModule.default, chromeLauncher };
};

const runProfiles = async ({ chrome, route, tools }) => {
  // Why: the phone profile is Lighthouse's default; the desktop profile is its desktop config.
  const profileConfig = { mobile: undefined, desktop: tools.desktopConfig };
  const failures = [];
  for (const profile of Object.keys(profileConfig)) {
    const flags = { port: chrome.port, output: "json", logLevel: "error", blockedUrlPatterns: BLOCKED_URL_PATTERNS };
    const results = [];
    for (let run = 0; run < RUNS_PER_PROFILE; run += 1) {
      const runnerResult = await tools.lighthouse(`http://localhost:${PERF_PORT}${route}`, flags, profileConfig[profile]);
      results.push(readResult(runnerResult.lhr));
    }
    const { scores, timings } = readMedianResult(results);
    process.stdout.write(
      `${route} ${profile} (median of ${RUNS_PER_PROFILE}): ${JSON.stringify(scores)} ${JSON.stringify(timings)}\n`,
    );
    failures.push(...findBudgetFailures({ route, profile, scores, timings }));
  }
  return failures;
};

const isMain = () => {
  return process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
};

if (isMain()) {
  // Why: the site is served from its folder as GitHub Pages serves it, so the timings are of the files the page is published with.
  const url = `http://localhost:${PERF_PORT}/`;
  await assertPortFree(url);
  const server = startStaticServer(SITE_DIR, PERF_PORT);
  const failures = [];
  let chrome;
  let tools;
  try {
    tools = await loadLighthouse();
    chrome = await startChrome(tools.chromeLauncher);
    await waitForServer(url);
    for (const route of PERF_ROUTES) {
      failures.push(...(await runProfiles({ chrome, route, tools })));
    }
  } finally {
    await chrome?.kill();
    server.close();
  }
  for (const failure of failures) {
    process.stderr.write(`over budget: ${failure}\n`);
  }
  if (failures.length > 0) {
    process.exit(1);
  }
}
