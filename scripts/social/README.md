# X posting, social rules and cost

Status: **built, switched off.** Nothing posts until `X_POSTING_MODE=live` is set in the repo variables and the X credentials exist.
Code: `scripts/xpost.mjs` (tests: `scripts/xpost.test.mjs`), workflow `.github/workflows/xpost.yml`, config `data/social.json`.

## Why this path (facts checked on docs.x.com, 2026-12-02)

| Option | Result |
| --- | --- |
| X plugin `create_posts` inside the assistant | Publishes immediately as the account owner, no draft mode. The plugin's own rule is one approval per post, so it cannot run unattended. Not used for auto-posting. |
| X API v2 `POST /2/tweets` from a GitHub Action | Works unattended. **Pay-per-use only for new developers**: no free tier, Basic ($200/mo) and Pro ($5,000/mo) are closed to new sign-ups. |
| OAuth 1.0a keys (API key + access token) | **Disabled for newly created apps** and retired Jan 31, 2027. Not an option. |
| OAuth 2.0 user token (Authorization Code + PKCE) | The path. Access token lasts 2 h, refresh token is single-use (about 6 months). The workflow refreshes on every run and stores the new refresh token sealed (AES-256-GCM) on the `social` branch. |

Cost (per request): create post **$0.015**; create post **containing a URL $0.200** (replies too); reading a post $0.005; media upload has no listed price.
One story = main post with image ($0.015) + reply with the link ($0.200) = **$0.215**.
5 regular posts a day = about $1.08/day = **$32/month**. Hard maximum (5 regular + 3 breaking) = $1.72/day = **$52/month**.
New-account credit: $20 free after the first credit purchase with a non-prepaid card, plus a match of the first auto-recharge up to $50; both expire after 3 months and the page says the rollout is partial.
Backstops: a spending limit per billing cycle in the Developer Console, no auto-recharge until the first month is understood.
Reading X for leads does **not** use these credits: the editor routine reads X through Grok Bot's own X tools.

## Setup (owner does these once)

1. Sign in at https://console.x.com as the account that will post. Create an app (name "AI Attack News", use case: news posting).
2. App type **Automated App / Bot** (confidential). User authentication settings: OAuth 2.0 on, callback URL `http://127.0.0.1:8080/callback`, permissions Read and write.
3. Copy the **Client ID** and **Client Secret** (shown once).
4. Billing: add a regular credit or debit card, buy $25 of credits, set a **monthly spending limit** ($55), leave auto-recharge off.
5. Run `X_CLIENT_ID=... X_CLIENT_SECRET=... node scripts/social/x-auth.mjs` on a computer where that account is signed in, press Authorize, copy the printed refresh token.
6. Turn on X's "Automated account" label and say in the bio that the account is automated (required by X's automation rules; proposed line: "Automated news account. Reports are written with AI assistance. contact@aiattacknews.com").
7. Repo secrets (`gh secret set NAME`): `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REFRESH_TOKEN`, `X_TOKEN_KEY` (any 64 hex characters: `openssl rand -hex 32`).
8. `gh variable set X_POSTING_MODE --body dry`. Read the Actions logs for a day: they print the exact posts it would make.
9. First live run, supervised: `gh variable set X_POSTING_MODE --body live`, then `gh workflow run xpost.yml`. Check the post, the image and that the link reply attached to the post (see "Known unknowns").

**Kill switch:** `gh variable set X_POSTING_MODE --body paused` (instant; also revokes nothing). Hard stop: revoke the app in the account's X settings, or set the spending limit to $0.

## Posting rules (enforced in `scripts/xpost.mjs`, tested)

- Only our own published reports that carry a `publishedAt` time (auto-published) and are at most 6 h old. The article page must answer HTTP 200 before posting (waits up to 6 min for the deploy).
- AI-link must be `confirmed`, `reported` or `experimental`. `claimed`, `suspected`, `unverified`, `contested` and `none` are never posted. The post always states the AI-link label.
- Format: main post = our headline (a fact in our own words) + `AI link: <label>` + at most one hashtag (`#AIsecurity`), image attached (the story's 16:9 card), **no link in the main post**. Reply = `Sources:` (up to 3 outlet names) + one link to our report + "Written with AI assistance. Corrections: contact@aiattacknews.com".
- Caps per ET day: 5 regular, 3 breaking, 8 total. Regular posts keep a 45-minute gap. Breaking may skip the gap, never the caps.
- Hard text checks block a post: over 280 characters, more than one hashtag, a link or domain in the main post, an `@` in the main post, any email other than contact@aiattacknews.com, the owner's name or any personal handle.
- No replies to other people, no mentions, no likes, no follows, no DMs, no reposts. (X's automation rules allow replies only to users who engaged first and forbid automated following and liking.)
- State is recorded before posting, so a crash can never double-post. A failed link reply is retried on the next run.

## What counts as hot news

A report is **breaking** when all hold: AI-link `confirmed`, published in the last 120 minutes, and (the incident severity is `high`, or one of its sources is a government domain, or it is the site's lead story). Breaking posts go first and post on the workflow that follows the publish. Everything else is a regular post.
Detection upstream: the hourly editor run already scans the feeds and X; a hot X thread only makes the editor write the report sooner. **Nothing is posted before the report is verified and live on the site.**

## Known unknowns (check on the first supervised post)

- Replying to our own post: X's docs restrict API replies for self-serve apps to posts that summoned the account, but the plugin's error text says authors may reply to their own posts. If the reply is rejected, switch to a thread (same endpoint) or put the link in the main post ($0.20 instead of $0.215).
- Whether a bare domain inside the email address in the reply counts as a second link. It does not change the price (the reply already contains a link).
- Image alt text is not set (the metadata call costs $0.005 and is unverified); add later.

## Following accounts

`x-watchlist.json` lists 38 verified accounts plus 3 lead-only ones. Follow them by hand, a few a day. Do not automate following. The editor reads them through search queries without needing a follow.
