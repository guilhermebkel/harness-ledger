import { describe, expect, it } from "vitest";
import { SITE_DIR } from "./check-seo.mjs";
import { findBudgetFailures, findMedian, findPageFile, readMedianResult } from "./perf.mjs";

const PASSING_SCORES = { "performance": 0.95, "accessibility": 1, "best-practices": 1, "seo": 1 };
const PASSING_TIMINGS = { "largest-contentful-paint": 1200, "cumulative-layout-shift": 0, "total-blocking-time": 50 };

describe("findBudgetFailures()", () => {
  it("returns nothing when every score and mobile timing meets its budget", () => {
    const mobile = { route: "/", profile: "mobile", scores: PASSING_SCORES, timings: PASSING_TIMINGS };

    expect(findBudgetFailures(mobile)).toStrictEqual([]);
  });

  it("fails a performance score under 0.9", () => {
    const scores = { ...PASSING_SCORES, performance: 0.89 };

    expect(findBudgetFailures({ timings: PASSING_TIMINGS, route: "/", profile: "desktop", scores })).toStrictEqual([
      "/ (desktop) performance 0.89 < 0.9",
    ]);
  });

  it("fails an accessibility score under 1", () => {
    const scores = { ...PASSING_SCORES, accessibility: 0.99 };

    expect(findBudgetFailures({ timings: PASSING_TIMINGS, route: "/", profile: "desktop", scores })).toStrictEqual([
      "/ (desktop) accessibility 0.99 < 1",
    ]);
  });

  it("fails a mobile largest contentful paint over 2000 ms", () => {
    const timings = { ...PASSING_TIMINGS, "largest-contentful-paint": 2001 };

    expect(findBudgetFailures({ route: "/", profile: "mobile", scores: PASSING_SCORES, timings })).toStrictEqual([
      "/ (mobile) largest-contentful-paint 2001 > 2000",
    ]);
  });

  it("does not read the timings on the desktop profile", () => {
    const timings = { ...PASSING_TIMINGS, "total-blocking-time": 900 };

    expect(findBudgetFailures({ route: "/", profile: "desktop", scores: PASSING_SCORES, timings })).toStrictEqual([]);
  });
});

describe("findMedian()", () => {
  it("returns the middle value of an odd count", () => {
    expect(findMedian([3, 1, 2])).toBe(2);
  });

  it("returns the mean of the two middle values of an even count", () => {
    expect(findMedian([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("readMedianResult()", () => {
  const runWith = (performance, largestContentfulPaint) => ({
    scores: { ...PASSING_SCORES, performance },
    timings: { ...PASSING_TIMINGS, "largest-contentful-paint": largestContentfulPaint },
  });
  const runs = [runWith(0.9, 1000), runWith(0.95, 3000), runWith(1, 1500)];

  it("takes the median of each score across the runs", () => {
    expect(readMedianResult(runs).scores.performance).toBe(0.95);
  });

  it("takes the median of each timing across the runs", () => {
    expect(readMedianResult(runs).timings["largest-contentful-paint"]).toBe(1500);
  });
});

describe("findPageFile()", () => {
  it("answers a folder with its index.html", () => {
    expect(findPageFile(SITE_DIR, "/")).toBe(`${SITE_DIR}/index.html`);
  });

  it("refuses a path that leaves the site folder", () => {
    expect(findPageFile(SITE_DIR, "/../package.json")).toBeUndefined();
  });
});
