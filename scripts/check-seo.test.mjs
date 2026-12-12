import { describe, expect, it } from "vitest";
import { SITE_DIR, checkLlms, checkPage, checkRobots, checkSite, checkSitemap, readPngSize } from "./check-seo.mjs";

const ORIGIN = "https://example.test";
const SITEMAP = `Sitemap: ${ORIGIN}/sitemap.xml`;
const LLMS_ORIGIN = "https://harnessledger.guilherr.me";
const REPOSITORY = "https://github.com/guilhermebkel/harness-ledger";
const BODY_WORDS = Array.from({ length: 260 }, () => "ledger").join(" ");
const GOOD_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${ORIGIN}/#website` },
    { "@type": "Person", "@id": `${ORIGIN}/#author`, "name": "Author" },
    { "@type": "SoftwareApplication", "@id": `${ORIGIN}/#app`, "author": { "@id": `${ORIGIN}/#author` } },
    { "@type": "WebPage", "@id": `${ORIGIN}/#page` },
    { "@type": "FAQPage", "@id": `${ORIGIN}/#faq`, "mainEntity": [{ "@type": "Question", "name": "Is it free?" }] },
  ],
});
const GOOD_PAGE = [
  "<!doctype html><html lang=\"en\"><head>",
  "<title>Ledger test page for the checks</title>",
  "<meta name=\"description\" content=\"A description that is long enough to pass the check, with a few words in it to read well.\">",
  `<link rel="canonical" href="${ORIGIN}/">`,
  "<meta name=\"robots\" content=\"index, follow\">",
  "<meta property=\"og:title\" content=\"Ledger\">",
  "<meta property=\"og:description\" content=\"Ledger description\">",
  `<meta property="og:url" content="${ORIGIN}/">`,
  "<meta property=\"og:type\" content=\"website\">",
  `<meta property="og:image" content="${ORIGIN}/og.png">`,
  "<meta property=\"og:image:width\" content=\"1200\">",
  "<meta property=\"og:image:height\" content=\"630\">",
  "<meta property=\"og:image:alt\" content=\"Ledger share image\">",
  "<meta property=\"og:site_name\" content=\"Ledger\">",
  "<meta property=\"og:locale\" content=\"en_US\">",
  "<meta name=\"twitter:card\" content=\"summary_large_image\">",
  "<meta name=\"twitter:title\" content=\"Ledger\">",
  "<meta name=\"twitter:description\" content=\"Ledger description\">",
  `<meta name="twitter:image" content="${ORIGIN}/og.png">`,
  `<script type="application/ld+json">${GOOD_JSON_LD}</script>`,
  "<link rel=\"icon\" href=\"favicon.svg\">",
  "</head><body>",
  "<a class=\"skip-link\" href=\"#top\">Skip to content</a>",
  "<main id=\"top\"><h1>Ledger</h1>",
  "<details><summary>Is it free?</summary><p>Yes.</p></details>",
  `<p>${BODY_WORDS}</p>`,
  "<p>Updated <time datetime=\"2026-12-02\">December 2, 2026</time>.</p>",
  `<a href="${REPOSITORY}" target="_blank" rel="noopener">Repo</a>`,
  "</main></body></html>",
].join("\n");

const withEdit = (search, replacement) => {
  const html = GOOD_PAGE.replace(search, replacement);
  return checkPage(html, { origin: ORIGIN, dir: SITE_DIR });
};

const pngHeader = (width, height) => {
  const header = Buffer.alloc(24);
  Buffer.from("89504e470d0a1a0a", "hex").copy(header, 0);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
};

describe("checkPage()", () => {
  it("accepts a page that meets every rule", () => {
    expect(checkPage(GOOD_PAGE, { origin: ORIGIN, dir: SITE_DIR })).toStrictEqual([]);
  });

  it("fails a page without its h1", () => {
    expect(withEdit("<h1>Ledger</h1>", "")).toContain("h1: 0 found, expected one");
  });

  it("fails a title outside 10 to 65 characters", () => {
    const longTitle = "x".repeat(66);
    expect(withEdit("Ledger test page for the checks", longTitle)).toContain("title: 66 characters, expected 10-65");
  });

  it("fails a description shorter than 70 characters", () => {
    const shortDescription = "<meta name=\"description\" content=\"Too short\">";
    expect(withEdit(/<meta name="description" content="[^"]*">/u, shortDescription)).toContain(
      "description: 9 characters, expected 70-175",
    );
  });

  it("fails a canonical that differs from og:url", () => {
    const otherUrl = `<meta property="og:url" content="${ORIGIN}/other">`;
    expect(withEdit(`<meta property="og:url" content="${ORIGIN}/">`, otherUrl)).toContain(
      "og:url: must equal the canonical URL",
    );
  });

  it("fails a page marked noindex", () => {
    expect(withEdit("content=\"index, follow\"", "content=\"noindex\"")).toContain(
      "robots: noindex is not allowed on this page",
    );
  });

  it("fails a page without the Twitter summary card type", () => {
    expect(withEdit("content=\"summary_large_image\"", "content=\"summary\"")).toContain(
      "twitter:card: must be summary_large_image",
    );
  });

  it("fails a FAQ question that is not visible on the page", () => {
    expect(withEdit("<summary>Is it free?</summary>", "<summary>Something else?</summary>")).toContain(
      "json-ld: FAQ question is not visible on the page: Is it free?",
    );
  });

  it("fails a font loaded from a third-party host", () => {
    const googleFont = "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Geist\">\n</head>";
    expect(withEdit("</head>", googleFont)).toContain(
      "font from a third-party host: https://fonts.googleapis.com/css2?family=Geist",
    );
  });

  it("fails a local file the page names that does not exist", () => {
    expect(withEdit("href=\"favicon.svg\"", "href=\"missing.svg\"")).toContain("local file is missing: missing.svg");
  });

  it("fails an external link that opens a new tab without noopener", () => {
    expect(withEdit(" rel=\"noopener\">Repo", ">Repo")).toContain(`external link without rel="noopener": ${REPOSITORY}`);
  });

  it("fails a page whose text is too short to read without JavaScript", () => {
    expect(withEdit(BODY_WORDS, "short text")).toStrictEqual([
      expect.stringMatching(/^content: \d+ words in the static HTML, expected at least 250$/u),
    ]);
  });
});

describe("readPngSize()", () => {
  it("reads the width and height from the IHDR chunk", () => {
    const header = pngHeader(1200, 630);

    expect(readPngSize(header)).toStrictEqual({ width: 1200, height: 630 });
  });

  it("returns null for a file that is not a PNG", () => {
    const svg = Buffer.from("<svg></svg>");

    expect(readPngSize(svg)).toBeNull();
  });
});

describe("checkRobots()", () => {
  it("accepts a file that allows every crawler and names the sitemap", () => {
    const text = `User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n\n${SITEMAP}\n`;

    expect(checkRobots(text, ORIGIN)).toStrictEqual([]);
  });

  it("fails when an AI crawler is disallowed", () => {
    const text = `User-agent: GPTBot\nDisallow: /\n${SITEMAP}\n`;

    expect(checkRobots(text, ORIGIN)).toStrictEqual(["robots: gptbot is disallowed from /"]);
  });

  it("fails when every crawler is disallowed", () => {
    const text = `User-agent: *\nDisallow: /private\n${SITEMAP}\n`;

    expect(checkRobots(text, ORIGIN)).toStrictEqual(["robots: * is disallowed from /private"]);
  });

  it("accepts an empty Disallow", () => {
    const text = `User-agent: *\nDisallow:\n${SITEMAP}\n`;

    expect(checkRobots(text, ORIGIN)).toStrictEqual([]);
  });

  it("fails when the sitemap line is missing", () => {
    const text = "User-agent: *\nAllow: /\n";

    expect(checkRobots(text, ORIGIN)).toStrictEqual([`robots: the sitemap line ${ORIGIN}/sitemap.xml is missing`]);
  });
});

describe("checkSitemap()", () => {
  const sitemapOf = (...urls) => urls.map((url) => `<url><loc>${url}</loc></url>`).join("");

  it("accepts a sitemap that lists each page once", () => {
    const xml = sitemapOf(`${ORIGIN}/`);

    expect(checkSitemap(xml, { origin: ORIGIN, pageUrls: [`${ORIGIN}/`] })).toStrictEqual([]);
  });

  it("fails a page that is missing from the sitemap", () => {
    const xml = sitemapOf();

    expect(checkSitemap(xml, { origin: ORIGIN, pageUrls: [`${ORIGIN}/`] })).toStrictEqual([`sitemap: ${ORIGIN}/ is missing`]);
  });

  it("fails a listed URL that is not a page", () => {
    const xml = sitemapOf(`${ORIGIN}/`, `${ORIGIN}/gone`);

    expect(checkSitemap(xml, { origin: ORIGIN, pageUrls: [`${ORIGIN}/`] })).toStrictEqual([
      `sitemap: ${ORIGIN}/gone is not a page of the site`,
    ]);
  });
});

describe("checkLlms()", () => {
  const LLMS = `# Ledger\n\n> A one-line summary.\n\n## Docs\n\n- [Site](${LLMS_ORIGIN}/)\n`;
  const options = { origin: LLMS_ORIGIN, dir: SITE_DIR };

  it("accepts links to the site and to the repository", () => {
    const text = `${LLMS}- [Repo](${REPOSITORY}#readme)\n`;

    expect(checkLlms(text, options)).toStrictEqual([]);
  });

  it("fails a link to another website", () => {
    const text = `${LLMS}- [Other](https://example.com/page)\n`;

    expect(checkLlms(text, options)).toStrictEqual(["llms.txt: https://example.com/page is neither the site nor the repository"]);
  });

  it("fails a link to a page of the site that does not exist", () => {
    const text = `${LLMS}- [Gone](${LLMS_ORIGIN}/gone)\n`;

    expect(checkLlms(text, options)).toStrictEqual([`llms.txt: ${LLMS_ORIGIN}/gone is not a page of the site`]);
  });
});

describe("checkSite()", () => {
  it("passes the landing page in site/", () => {
    const problems = checkSite(SITE_DIR);
    expect(problems).toStrictEqual([]);
  });
});
