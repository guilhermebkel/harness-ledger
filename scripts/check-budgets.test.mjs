import { describe, expect, it } from "vitest";
import { SITE_DIR, collectBudgetProblems, findFontFaceProblems, findOverBudget } from "./check-budgets.mjs";

const GOOD_FACE
  = "@font-face{font-family:\"Geist\";font-weight:400;font-display:swap;src:url(fonts/geist-latin-400-normal.woff2) format(\"woff2\");unicode-range:U+0000-00FF}";

describe("findFontFaceProblems()", () => {
  it("accepts a face with woff2 first, a unicode-range and font-display", () => {
    expect(findFontFaceProblems(GOOD_FACE)).toStrictEqual([]);
  });

  it("fails a face whose first format is not woff2", () => {
    const ttfFace = GOOD_FACE.replace("fonts/geist-latin-400-normal.woff2", "fonts/geist.ttf");

    expect(findFontFaceProblems(ttfFace)).toStrictEqual(["first format is not woff2: fonts/geist.ttf"]);
  });

  it("fails a face without a unicode-range (not a subset)", () => {
    const wholeFace = GOOD_FACE.replace(";unicode-range:U+0000-00FF", "");

    expect(findFontFaceProblems(wholeFace)).toStrictEqual([
      "no unicode-range (not a subset): fonts/geist-latin-400-normal.woff2",
    ]);
  });

  it("fails a face without font-display", () => {
    const noDisplay = GOOD_FACE.replace("font-display:swap;", "");

    expect(findFontFaceProblems(noDisplay)).toStrictEqual(["no font-display: fonts/geist-latin-400-normal.woff2"]);
  });
});

describe("findOverBudget()", () => {
  it("returns nothing when the total is within the budget", () => {
    expect(findOverBudget({ label: "fonts", total: 100, budget: 100 })).toBeUndefined();
  });

  it("names the label, the total and the budget when the total is over", () => {
    expect(findOverBudget({ label: "fonts", total: 101, budget: 100 })).toBe("fonts: 101 bytes > 100");
  });
});

describe("collectBudgetProblems()", () => {
  it("passes the landing page in site/", () => {
    expect(collectBudgetProblems(SITE_DIR)).toStrictEqual([]);
  });
});
