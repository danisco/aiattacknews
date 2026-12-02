# Inbox: unverified leads

This branch is written every 15 minutes by `.github/workflows/collect.yml` on `main`.
It holds headlines and links from public feeds (see `scripts/sources.json` on main) that mention AI and security.

These are leads, not news. Nothing here is verified or published. An editor opens the original source, verifies it, and proposes a report through a pull request to `main`; nothing reaches aiattacknews.com without editor approval.

- `candidates.json`: the last 14 days of leads, newest first, deduplicated by link and title.
- `state.json`: feed caching headers and the last error per source.

Vercel deployments are disabled for this branch (`vercel.json`).
