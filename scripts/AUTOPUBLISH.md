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
                "sources": [ { "label": "...", "url": "https://..." }, { "label": "...", "url": "https://..." } ] },
  "page": { "sections": [ { "h2": "What happened", "paragraphs": ["..."], "bullets": ["..."] }, ... ],
            "related": [ { "url": "/news/existing-page.html", "label": "..." } ] }
}
```

`page` may be `null` for a short feed item that links to the primary source.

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

1. At least 2 sources from 2 different reputable domains (`scripts/autopublish/trusted.json`, plus government domains). No social posts.
2. Every source must load (4xx/5xx rejects; 401/403/429 is accepted only for trusted domains).
3. An AI-link label is required. Rumor labels (`suspected`, `unverified`, `contested`) need a note starting `Unconfirmed:`, `Alleged:` or `Rumor:`. `claimed` must attribute the claim. `confirmed` needs a primary source.
4. Fresh only: date within the last 3 days, not in the future.
5. No duplicates: no reused source URL, no title/summary overlap of 50 percent or more with an existing story, new ids only.
6. No passage of 10+ words copied from a source unless it is in quotation marks.
7. Pages need 3-8 sections, 180-900 words, and a section such as "What is not known". Pages are rendered from a fixed template (text only, no HTML).
8. Only contact@aiattacknews.com may appear as an email. The owner's name or personal address is rejected.
9. Severity `critical` is held for a human. Existing stories and corrections can never change through this path, and a proposal cannot touch the threat level. The level is reviewed separately by the fixed rule in `scripts/REVIEW.md` (the publish workflow runs it after each publish).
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
