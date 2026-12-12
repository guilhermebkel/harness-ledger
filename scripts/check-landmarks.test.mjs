import { describe, expect, it } from "vitest";
import { checkLandmarks } from "./check-landmarks.mjs";

const GOOD_PAGE = [
  "<!doctype html><html lang=\"en\"><body>",
  "<a class=\"skip-link\" href=\"#top\">Skip to content</a>",
  "<header><nav>Menu</nav></header>",
  "<main id=\"top\">",
  "<section class=\"hero\" aria-labelledby=\"hero-title\"><h1 id=\"hero-title\">Ledger</h1></section>",
  "<section id=\"how\" aria-labelledby=\"how-title\"><h2 id=\"how-title\">How</h2></section>",
  "<svg role=\"img\" aria-labelledby=\"flow-t\"><title id=\"flow-t\">Flow</title></svg>",
  "</main>",
  "<footer>Footer</footer>",
  "</body></html>",
].join("\n");

const withEdit = (search, replacement) => {
  const html = GOOD_PAGE.replace(search, replacement);
  return checkLandmarks(html);
};

describe("checkLandmarks()", () => {
  it("accepts a page with its skip link, one main, named sections and named images", () => {
    expect(checkLandmarks(GOOD_PAGE)).toStrictEqual([]);
  });

  it("fails when the first focusable element is not a skip link", () => {
    const skipLink = "<a class=\"skip-link\" href=\"#top\">Skip to content</a>";
    expect(withEdit(skipLink, "")).toStrictEqual([
      "skip link: the first focusable element must be a link to #id that says skip",
    ]);
  });

  it("fails when the page has two main elements", () => {
    expect(withEdit("</main>", "</main><main>x</main>")).toStrictEqual(["main: 2 found, expected 1"]);
  });

  it("fails when a section has no aria-labelledby", () => {
    expect(withEdit("<section id=\"how\" aria-labelledby=\"how-title\">", "<section id=\"how\">")).toStrictEqual([
      "section how: aria-labelledby must name one existing element",
    ]);
  });

  it("fails when a section names a heading that does not exist", () => {
    expect(withEdit("aria-labelledby=\"how-title\"", "aria-labelledby=\"gone\"")).toStrictEqual([
      "section how: aria-labelledby must name one existing element",
    ]);
  });

  it("fails an image without alt text", () => {
    expect(withEdit("<footer>", "<img src=\"a.png\"><footer>")).toStrictEqual(["img without alt: a.png"]);
  });

  it("fails a picture with no name", () => {
    expect(withEdit("aria-labelledby=\"flow-t\"", "")).toStrictEqual([
      "svg role=img without a name (aria-label or aria-labelledby to an existing element)",
    ]);
  });
});
