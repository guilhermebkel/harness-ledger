# Landing page: Lighthouse gate, budgets, self-hosted fonts and checked SEO

The landing page `site/` is static HTML published by the `Release` workflow (ADR 0012), but nothing checked it before a release: a font came from Google Fonts, no step measured the page, and its metadata, structured data and `llms.txt` were only kept by hand.

Now CI runs a `perf` job on every pull request. It runs `pnpm check:seo`, `pnpm check:landmarks`, `pnpm check:budgets` and `pnpm perf`, the same four that `pnpm check` runs.

- `scripts/perf.mjs` serves `site/` as GitHub Pages does (gzip included) and runs Lighthouse three times per profile (mobile and desktop); the median of each number is checked. Thresholds: performance at least 0.9, accessibility 1, best practices and SEO at least 0.95, and on mobile LCP at most 2000 ms, CLS at most 0.02, TBT at most 300 ms.
- `scripts/check-budgets.mjs` caps the gzipped HTML (the page's inline CSS, JSON-LD and picture are in it), the linked scripts and styles, the fonts and the icons the browser loads. Every `@font-face` loads woff2 first, names a unicode-range and a font-display.
- `scripts/check-seo.mjs` checks the metadata, the structured data, the sitemap, `robots.txt` (no crawler disallowed), `llms.txt` and the share image. `scripts/check-landmarks.mjs` checks the skip link, the regions and the names of sections and pictures.
- The fonts are Geist, Geist Mono and Caveat, the latin subset from the `@fontsource` packages, in `site/fonts/` with their OFL licence.

The two checks read the HTML with `jsdom` and Lighthouse runs through `chrome-launcher`; both are development dependencies, so the bundled script (ADR 0004) keeps no runtime dependency. Lighthouse 13 needs Node 22.19 or later: the `perf` job runs on Node 22, and `scripts/perf.mjs` loads it only when it runs, so the unit tests keep working on Node 20.

## Consequences

- A budget or a threshold is raised only with a line here that says why, measured on the same runner. A failing check is a page to fix, not a limit to move.
- The LCP element of the hero is the robot picture; its entrance is part of the motion design, so the mobile LCP sits near the 2000 ms limit (1957 ms on the last measurement). A change to the hero's animation is measured with `pnpm perf`.
- `chrome-launcher` finds an installed Chrome (the ubuntu runners have one); `CHROME_PATH` chooses another. Running `pnpm perf` locally needs Chrome.
- `llms.txt` links to the site or to the repository, not to other sites: the documents of this project live on GitHub.
- `site/CNAME` names `harnessledger.guilherr.me`; the share image, the canonical URL and the sitemap use that domain.
