# AI Attack News

Static site for [aiattacknews.com](https://aiattacknews.com): a sourced, live-updating tracker of cyberattacks that involve AI agents or AI tools. Deployed on Vercel from `main` with zero configuration (no framework, no build step on Vercel).

## How it works

- `data/threat.json`: current threat level (low, medium, high, critical), headline, rationale with sources, and the scale definitions. `reviewedAt` is bumped by the automatic review (`scripts/review.mjs`, rule in `scripts/REVIEW.md`); `updated` is when the level or text last changed.
- `data/status.json`: last check and last review stamp baked into the page. The live copy is `status.json` on the `inbox` branch, written every collector run and read by the page without a redeploy.
- `data/news.json`: the feed. Each item links to its original source; `internal: true` items also have a page under `/news/`. Optional `containment` (`contained`, `ongoing`, `unknown`) and `location_precision` (`exact`, `city`, `country`, `region`) are recorded only when a source states them.
- `map.html` and `data/map.json`: the AI Attack Map. The build plots stories that have coordinates (on the story or its incident) onto a globe, and keeps the flat SVG map as the fallback. It is our reporting, not live telemetry.
- `data/incidents.json`: the incident database. Every record needs at least one source URL and an `aiLink` label:
  `confirmed`, `claimed`, `reported`, `suspected`, `unverified`, `contested`, `experimental` or `none` (context only).
- `assets/render.js`: the renderers, shared by the browser and the build.
- `assets/app.js`: loads the JSON client-side (no cache), re-renders when data changes, and handles search and filters.
- `src/index.html`: page template. `index.html` is generated; do not edit it by hand.

## Updating

1. Edit the JSON in `data/` (never add an item without a real source URL; label unconfirmed claims).
2. Run `node scripts/build.mjs`. It validates the data and regenerates `index.html`, `map.html`, `data/map.json`, `feed.xml` and `sitemap.xml`.
3. If the threat level or headline changed, run `python3 scripts/og.py` (Pillow) to redraw `og/home.png` and the icons.
4. For a new report page, run `python3 scripts/og.py stories` to draw its share images (`og/news/<slug>-16x9|4x3|1x1.jpg`). The build fails if they are missing.
5. Commit and push to `main`. New reports normally go through the automatic path (see `scripts/AUTOPUBLISH.md`). The threat level follows the automatic rule (`scripts/REVIEW.md`); Critical and corrections are made by hand.

The build also keeps every report page in shape (Follow button, share buttons, optional "What to do" box and X card tags from `scripts/growth.mjs`; robots meta, per-story `og:image`, `image` in the NewsArticle JSON-LD, story image, shared footer), regenerates the trust pages from `src/pages/` (About, How we work, Corrections with an automatic log, Privacy), writes `news-sitemap.xml` (reports from the last two days) and `robots.txt`.

## Lead collector

`.github/workflows/collect.yml` runs `scripts/collect.mjs` every 15 minutes. It reads the public feeds in `scripts/sources.json`, keeps headlines that mention AI and security, removes duplicates and writes them to `candidates.json` on the `inbox` branch. It stores only title, link, date and source, never article text, and never touches `main`. Vercel deployments are off for `inbox` (`vercel.json`).

## Search Console

Put the token from Google Search Console's "HTML tag" method in `data/site.json` (`googleSiteVerification`) and rebuild; the build adds the meta tag to the home page.

## Checks

`python3 -m http.server` in the repo root, then open http://localhost:8000. The build fails on invalid data.

Fonts: Geist and Geist Mono, SIL Open Font License 1.1 (`assets/fonts/OFL.txt`).
