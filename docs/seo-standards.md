# SEO and GEO standards

What the landing page has, and what enforces it. The page is one static file, `site/index.html`, with `site/robots.txt`, `site/sitemap.xml`, `site/llms.txt` and the share image `site/og.png`. The rules are checked on those files by `pnpm check:seo` (`scripts/check-seo.mjs`) and `pnpm check:landmarks` (`scripts/check-landmarks.mjs`); they run in `pnpm check` and in the `perf` job of CI. A rule marked **(review)** has no test; a person checks it when the page changes.

## Every page

- **One `h1`, one `title` of 10 to 65 characters, one `meta description` of 70 to 175 characters, `html lang`.** Enforced by `check:seo`.
- **One canonical link, absolute, on `https://harnessledger.guilherr.me/`, equal to `og:url`.** Enforced by `check:seo`. The domain is the one in `site/CNAME`.
- **No `noindex`.** Enforced by `check:seo`.
- **Open Graph and Twitter tags** (title, description, url, type, image with its size and alt, site name, locale; the card is `summary_large_image`). Enforced by `check:seo`.
- **A share image of 1200×630 PNG**, checked from its header. Enforced by `check:seo`.
- **The text is in the static HTML**: at least 250 words without running any script, and one visible update date (`time[datetime]`). Enforced by `check:seo`.
- **Every local file the page names exists, and no external link opens a tab without `rel="noopener"`.** Enforced by `check:seo`.
- **Fonts are served from the site**, with woff2 first, a unicode-range and a font-display. Enforced by `check:seo` (no third-party font host) and `check:budgets` (the faces).
- **A skip link as the first focusable element, one `main`, a `header` and a `footer`, every section named by a heading, every picture named.** Enforced by `check:landmarks`.

## Structured data

- One JSON-LD graph with a `WebSite`, a `Person` (the author), a `SoftwareApplication`, a `WebPage` and a `FAQPage`. Each `@id` is used once, and the application's author is the person's `@id`. Enforced by `check:seo`.
- Every FAQ question is also a visible `summary` on the page. Enforced by `check:seo`.
- The `softwareVersion` and the `dateModified` are rewritten by the `Release` workflow (`scripts/site-version.mjs`); keep one `dateModified` in the graph.

## Crawlers and files

- **Every crawler is allowed**, search and training alike, on purpose: `robots.txt` has one group per agent, and `check:seo` fails if one of them, or every crawler (`*`), is disallowed. The agents are Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, GPTBot, Claude-SearchBot, Claude-User, ClaudeBot, PerplexityBot, Perplexity-User, Google-Extended, Applebot, Applebot-Extended and CCBot.
- **`sitemap.xml`** lists the page once, with its canonical URL. Enforced by `check:seo`.
- **`llms.txt`** starts with the name as a heading and a one-line summary as a blockquote. Each link goes to a page of the site that exists or to the repository. Enforced by `check:seo`.
- **The summary of `llms.txt` and the page say the same thing (review).** When a command, an agent or a retention note changes, both files and the README change in the same pull request.

## Practices

- **Short, self-contained sentences with their numbers and dates.** A claim that the page cannot support is not written, whatever the search engine.
- **No text written only for AI and no second version of the page for a crawler.** Nothing is hidden from people to be read by a model. **(review)**

## Sources

- Google, "AI features and your website", Search Central: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- OpenAI, "Overview of OpenAI crawlers": https://platform.openai.com/docs/bots
- Google, "Google's crawlers and fetchers": https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers
- Anthropic, "Does Anthropic crawl data from the web, and how can site owners block the crawler?": https://support.anthropic.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
