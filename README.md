# AI Attack News

Static site for [aiattacknews.com](https://aiattacknews.com): a sourced, live-updating tracker of cyberattacks that involve AI agents or AI tools. Deployed on Vercel from `main` with zero configuration (no framework, no build step on Vercel).

## How it works

- `data/threat.json`: current threat level (low, medium, high, critical), headline, rationale with sources, and the scale definitions.
- `data/news.json`: the feed. Each item links to its original source; `internal: true` items also have a page under `/news/`.
- `data/incidents.json`: the incident database. Every record needs at least one source URL and an `aiLink` label:
  `confirmed`, `claimed`, `reported`, `suspected`, `unverified`, `contested`, `experimental` or `none` (context only).
- `assets/render.js`: the renderers, shared by the browser and the build.
- `assets/app.js`: loads the JSON client-side (no cache), re-renders when data changes, and handles search and filters.
- `src/index.html`: page template. `index.html` is generated; do not edit it by hand.

## Updating

1. Edit the JSON in `data/` (never add an item without a real source URL; label unconfirmed claims).
2. Run `node scripts/build.mjs`. It validates the data and regenerates `index.html`, `feed.xml` and `sitemap.xml`.
3. If the threat level or headline changed, run `python3 scripts/og.py` (Pillow) to redraw `og/home.png` and the icons.
4. Commit and push to `main`.

## Checks

`python3 -m http.server` in the repo root, then open http://localhost:8000. The build fails on invalid data.

Fonts: Geist and Geist Mono, SIL Open Font License 1.1 (`assets/fonts/OFL.txt`).
