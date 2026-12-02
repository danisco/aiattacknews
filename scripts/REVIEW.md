# Threat-level review

`scripts/review.mjs` recomputes the level from the data in this repo. No AI, no network, same input gives the same output.
It runs (1) in `collect.yml` every collector run (about every 15 minutes) and (2) in `autopublish.yml` after each publish.

## The rule

Only **confirmed** events count (`aiLink: "confirmed"` incidents, and entries on the confirmed-cases list). Claimed, reported,
suspected, unverified, contested and experimental items never move the level.

| Level | Raised to it when, within the last **7 days** (Eastern time dates) |
|---|---|
| High | at least one confirmed incident with severity `high` or `critical` |
| Medium | at least one confirmed incident of any severity, or a confirmed case |
| Low | none of the above |

* **Raise:** the level goes up straight to what the 7-day window supports.
* **Hold:** the level is kept while anything qualifying for it exists in the last **14 days** (stops flapping).
* **Lower:** only when the 14-day window supports less; it then drops straight to what that window supports.
* **Critical** is never set, changed or lowered automatically (it needs several countries and sustained loss of essential
  services). A run just notes that it is manual.

## What it writes

* `reviewedAt` in `data/threat.json` on every run (the card reads "Assessment reviewed 12 min ago").
* `level`, `headline`, `summary`, `reasons`, `lead` and `updated` **only when the level changes**. The text then comes from
  fixed templates filled with existing incident titles and their first source link. The existing wording is kept otherwise.
* `data/status.json` (baked `checkedAt` / `reviewedAt` / `level`).

## How it reaches the live site

* The collector writes `status.json` to the `inbox` branch (no deploy) every run. The page fetches it from
  `raw.githubusercontent.com` (CDN cache up to 5 min) and shows "Checked N min ago" and the live review time. If the fetch
  fails it falls back to the stamp baked into the page.
* The workflow commits to `main` (which deploys) only when the level changes or the baked stamp is older than 3 hours.
  A publish also refreshes the baked stamp.
* A live review time is used only if the `level` in `status.json` matches the level on the page.

```
node scripts/review.mjs            # dry run
node scripts/review.mjs --write    # update data/threat.json and data/status.json
```
