# Automatic publishing

Cadence is set by the **editor run** (an AI assistant on a schedule). Everything else is in this repo and free
(GitHub Actions on a public repo).

```
collector (every 15 min, .github/workflows/collect.yml)  ->  inbox branch: candidates.json
editor run (scheduled)        node scripts/leads.mjs        -> fresh leads not yet covered or reviewed
                              verify in the original sources, write proposals/<slug>.json
                              git push origin HEAD:auto/<slug>   (ONE new file: proposals/<slug>.json)
Auto-publish workflow         .github/workflows/autopublish.yml  -> rules check -> page, images, build -> main -> Vercel
```

## Proposal file

`proposals/<slug>.json` (see `scripts/autopublish.test.mjs` for a full example):

```json
{
  "slug": "example-agency-ai-intrusion",
  "news":     { "id": "<slug>", "date": "YYYY-MM-DD", "title": "...", "summary": "...", "section": "AI-assisted attacks",
                "aiLink": "confirmed|claimed|reported|suspected|unverified|contested|experimental|none",
                "sources": [ { "name": "Reuters", "url": "https://..." }, { "name": "...", "url": "https://..." } ] },
  "incident": { "id": "<slug>-2026", "date": "YYYY-MM-DD", "type": "assisted|agent|malware|supply-chain|advisory|experimental|unverified|disruption",
                "aiRole": "...", "aiLink": "<same as news>", "title": "...", "summary": "...", "notes": ["Unconfirmed: ..."],
                "status": "...", "severity": "low|medium|high|null", "target": "...", "location": {"label":"Canada","lon":-75.7,"lat":45.4},
                "containment": "contained|ongoing|unknown", "location_precision": "exact|city|country|region",
                "sources": [ { "label": "...", "url": "https://..." }, { "label": "...", "url": "https://..." } ] },
  "page": { "sections": [ { "h2": "What happened", "paragraphs": ["..."], "bullets": ["..."] }, ... ],
            "related": [ { "url": "/news/existing-page.html", "label": "..." } ] }
}
```

`page` may be `null` for a short feed item that links to the primary source.

### Optional map fields

`containment` and `location_precision` are optional on `news` and on `incident`. Leave them out unless a source states the fact. The build and the auto-publish check reject any other value. Existing stories without the fields stay valid. The AI Attack Map copies a field onto a point only when it is already set; it never infers one.

| Field | Allowed values | Meaning |
| --- | --- | --- |
| `containment` | `contained`, `ongoing`, `unknown` | What a source says about whether the incident is still active |
| `location_precision` | `exact`, `city`, `country`, `region` | How precise the coordinates in `location` are |

Put `location_precision` next to `incident.location` when the coordinates are only a country, a city or a region. Do not invent a city from a country name, and do not mark an incident contained unless a source says so. Coordinates themselves stay `{ "label", "lon", "lat" }` on `incident.location` (or, if a story names its own place, on `news.location`).

Optional "What to do" box: add `"whatToDo": ["..."]` (1 to 5 plain-text items, 25 to 400 characters each) and `"whatToDoFrom": ["<cited source url>"]` inside `page`. Every item must restate defensive guidance that a cited source gives; the check requires `whatToDoFrom` to be URLs already in `news.sources`, and the page links those sources under the box. Leave both out when the sources give no guidance. Without them, the build derives a box from sentences already in the story that give guidance (quoted unchanged, `scripts/growth.mjs`) or shows no box.

Every story page also gets, at build time: a Follow @AIAttackNews button in the header and at the end, share buttons (X, copy link, LinkedIn, Reddit, WhatsApp, native share) with `utm_source` and `utm_medium=share`, `twitter:site`, and a check that og:title, og:description, og:url, og:image and twitter:card are present. All of this lives in `scripts/growth.mjs` and `scripts/pages.mjs` (`upkeepArticles`), so new and old stories get it from the build, not from the editor.

### Developing lane: one first-hand source

For important, fresh news where only one source exists so far. Add `"developing": true` at the top level, cite exactly ONE source in
`news.sources` and `incident.sources` (the same URL) and mark what kind of first-hand source it is:

```json
"developing": true,
"news": { ..., "sources": [ { "name": "Microsoft Threat Intelligence", "url": "https://www.microsoft.com/en-us/security/blog/...", "firstHand": "vendor-research" } ] }
```

| `firstHand` | Accepted when | AI-link labels allowed |
| --- | --- | --- |
| `government` | a government domain (`.gov`, `.mil`, `gov.uk`, `europa.eu`, `canada.ca`, ...) | all except `contested` |
| `vendor-research` | the domain is on the `vendor-research` list in `scripts/autopublish/firsthand.json` | `reported`, `suspected`, `unverified`, `experimental`, `none` |
| `ai-lab` | the domain is on the `ai-lab` list in the same file | `reported`, `suspected`, `unverified`, `experimental`, `none` |
| `victim-statement` | the affected organization's own site; never a news outlet or social media | `claimed`, `none` |

Extra rules: the summary must attribute the claim; no `case`; at most `maxOpen` (default 6) Developing stories at once; every other hard rule
below still applies (label, freshness, duplicates, wording, copy check, reachable source). Developing stories show the label
"Developing: one first-hand source, awaiting independent confirmation" on the homepage, ticker, story page, share image and RSS, carry
`creativeWorkStatus: "Developing"` in their JSON-LD, are never auto-posted to X, never move the threat level and never enter the cases list.
After `expiryHours` (default 48) without a second source the story page says so and `node scripts/autopublish.mjs developing --warn` flags it.
Settings: `"developing": { "enabled": true, "expiryHours": 48, "maxOpen": 6 }` in `data/site.json` (defaults apply when absent).

### Upgrading a Developing story

`proposals/upgrade-<slug>.json`, pushed to `auto/upgrade-<slug>`:

```json
{ "upgrade": "<slug of the Developing story>",
  "sources": [ { "name": "The Record", "url": "https://therecord.media/..." } ],
  "note": "The Record independently reported the same campaign on Dec 9, citing two affected companies.",
  "aiLink": "reported",
  "notes": [] }
```

`aiLink` and `notes` are optional. Rules: the target must still be Developing; 1 to 4 new reputable sources, at least one from a domain
different from the first-hand source; no source already used elsewhere; the label rules (rumor note, claimed attribution, confirmed needs
a primary source) are re-checked on the combined sources; the note is 20-400 characters in our own words. Applying it adds the sources,
removes the Developing label, records `upgradedAt`, `developingSince` and `upgradeNote`, shows a dated update line on the story and redraws
its share image. The story text itself is never rewritten. After the upgrade the story counts like any other full story.

### Optional: add the story to the confirmed-cases list (`/cases.html`, `data/cases.json`)

Add a top-level `"case"` to the proposal. It is checked with every rule above plus the case rules below, then appended to `data/cases.json`
(the page is rebuilt from that file). Leave it out unless the story clearly meets the inclusion standard on the cases page.

```json
"case": { "id": "<slug>", "date": "YYYY-MM-DD or YYYY-MM", "dateLabel": "Dec 2, 2026", "dateKind": "activity|disclosed", "confirmedOn": "YYYY-MM-DD",
          "title": "...", "attacker": "name, or Unattributed.", "victim": "...", "aiKind": "agent|assisted|malware|impersonation", "aiUse": "what the AI did for the attacker",
          "basis": "government|victim|vendor", "basisText": "who said it, and where", "summary": "...", "caveat": "what is NOT established",
          "incident": "<incident id>", "story": null,
          "sources": [ { "label": "...", "url": "https://..." }, { "label": "...", "url": "https://..." } ] }
```

Case rules (enforced in `scripts/autopublish.mjs`, schema in `scripts/cases.mjs`): AI link must be `confirmed` or `reported` (never claimed, suspected, unverified, contested, experimental or none);
incident type `assisted`, `agent`, `malware` or `advisory`; `id` equals the slug and is new; `incident` equals the incident id; `confirmedOn` within 3 days; case sources are a subset of the story and incident sources
(so every source also passes the live reachability and copy checks), come from 2 different reputable domains, and include a primary source; `basis: government` needs a government source;
every text field is plain text, written in our own words, with no email other than contact@aiattacknews.com and no owner name. Existing cases can never be edited this way.

## Hard rules (enforced in `scripts/autopublish.mjs`, tested in `scripts/autopublish.test.mjs`)

1. At least 2 sources from 2 different reputable domains (`scripts/autopublish/trusted.json`, plus government domains). No social posts. The only exception is a Developing story (above): exactly one first-hand source, clearly labeled, until an upgrade adds the second.
2. Every source must load (4xx/5xx rejects; 401/403/429 is accepted only for trusted domains).
3. An AI-link label is required. Rumor labels (`suspected`, `unverified`, `contested`) need a note starting `Unconfirmed:`, `Alleged:` or `Rumor:`. `claimed` must attribute the claim. `confirmed` needs a primary source.
4. Fresh only: date within the last 3 days, not in the future.
5. No duplicates: no reused source URL, no title/summary overlap of 50 percent or more with an existing story, new ids only.
6. No passage of 10+ words copied from a source unless it is in quotation marks.
7. Pages need 3-8 sections, 180-900 words, and a section such as "What is not known". Pages are rendered from a fixed template (text only, no HTML).
8. Only contact@aiattacknews.com may appear as an email. The owner's name or personal address is rejected.
9. Severity `critical` is held for a human. Existing stories and corrections can never change through this path (except the upgrade of a Developing story, which only adds sources, a note and a label), and a proposal cannot touch the threat level. The level is reviewed separately by the fixed rule in `scripts/REVIEW.md` (the publish workflow runs it after each publish).
10. Limits: `maxPerRun` and `maxPerDay` in `data/site.json`.

## Kill switch

- `gh variable set AUTOPUBLISH_PAUSED --body true` (resume with `--body false`), or
- set `"autoPublish": { "enabled": false }` in `data/site.json` and push to `main`.

While paused, the workflow publishes nothing and leaves the branch.

## Local check

```
node scripts/autopublish.mjs check proposals/<slug>.json      # live source and copy checks
node scripts/autopublish.mjs check --offline proposals/x.json # skip the network checks
node --test scripts/autopublish.test.mjs
node scripts/leads.mjs --limit 12                             # fresh leads
node scripts/leads.mjs --mark ID ID --why skipped             # mark leads as reviewed
```
