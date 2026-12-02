# Publish the landing page only with a release

The landing page `site/` was published by its own workflow, `pages.yml`, on every merge to `main` that touched `site/`, and the `Release` workflow started that workflow again after it rewrote the version in the footer. A merge could therefore put a page on the site that described a version nobody had released yet, and a release had to call a second workflow by name.

Now the `Release` workflow has a `pages` job after `release`. It checks out the tag the release has just cut (or the existing tag when a release is resumed with `none`) and publishes `site/` from it. `pages.yml` is gone.

## Consequences

- A change to `site/` goes live only with the next release. Merging it to `main` changes nothing on the site until someone runs `Release`.
- The published page always matches a tagged version, and its footer and `lastmod` carry that version's date.
- A release that fails before `pages` leaves the site as it was; a resumed release (`bump: none`) publishes the tag again.
- The `pages` job needs the `github-pages` environment and the Pages permissions only on that job; `release` keeps its write permissions for the tag and the release.
