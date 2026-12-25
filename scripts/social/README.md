# Lean X posting, rules and cost

**Status: OFF until manually enabled and verified.** The approved lean plan is at most one linked report per New York calendar day plus up to four distinct text-only standalone reports. It does not fill an arbitrary quota: if no eligible article is new, it stays quiet. The separate daily content desk may prepare clearly attributed evergreen educational drafts for human review; this workflow does not generate them.

Code: `scripts/xpost.mjs`, tests: `scripts/xpost.test.mjs`, workflow: `.github/workflows/xpost.yml`, config: `data/social.json`. Uses X's official OAuth 2.0 user-context API and exactly one `POST /2/tweets` per published report. No media uploads, link replies, automatic follows, likes, mentions, unsolicited replies, DMs or reposts.

## Cost and budget

[X's published API pricing](https://docs.x.com/x-api/getting-started/pricing): text post without URL estimated **$0.015**, post with URL **$0.20**. Verify actual prices, credit funding, billing cycle and spend controls in the Developer Console before activation. No purchase or auto-recharge is authorized by this repository.

- Max planned cost per ET day: 1 × $0.20 + 4 × $0.015 = **$0.26**.
- Over 30 days: **$7.80**; over 31: **$8.06**, before any external service/app charges. Actual spend depends on eligible articles and current X prices.
- The operator must verify a hard account/developer-console limit no higher than **$10** per billing cycle and leave auto-recharge off. Set the corresponding repository variable and renew verification each UTC month. If the account has other billable API activity, a different billing-cycle boundary, preexisting spend or changed pricing, use a lower verified cap or keep publishing off.
- The script reserves the estimated post charge in a UTC-month ledger before the API request. Even an ambiguous failure counts against the budget. Legacy two-post attempts count conservatively as $0.215 each. The local estimate is not a substitute for the console's actual billing cap.
- Reading the public website is not billed by X; the workflow makes no X read calls. OAuth refresh and post-response IDs are checked, and the first post needs human verification on X. No paid request just to test access.

## Owner setup and guarded activation

1. At https://console.x.com, verify ownership of **@AIAttackNews** and create/authorize a confidential automated app for this publication. Confirm the current OAuth 2.0 read/write scopes, callback `http://127.0.0.1:8080/callback`, and actual pricing/spending controls; the existing helper is `scripts/social/x-auth.mjs`.
2. Confirm the actual account cap is no higher than the approved $10, no auto-recharge, and any credits require explicit owner approval. Do not buy credits or enter billing information merely because the workflow exists.
3. Apply X's current automated-account disclosure and rules. The account should be visibly labeled automated and operated through the official API.
4. Securely provide the GitHub Actions secrets `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REFRESH_TOKEN` (initial authorization only) and `X_TOKEN_KEY` (64 hex characters). Never put secrets or live tokens in source, issues, or chat. Refresh tokens are rotated and sealed using AES-256-GCM before persistence on the social branch.
5. **Leave live mode off** until all verification is complete. Verify the actual social branch and any past posting reservations before initializing a ledger. For dry rehearsal, use `X_POSTING_MODE=dry node scripts/xpost.mjs` on a checkout or the workflow's dry mode. It prints the strongest currently eligible draft; it never touches X, changes the ledger, or uploads anything.
6. Once account/cap verification is complete, set repository variables `X_ACCOUNT_VERIFIED_HANDLE=AIAttackNews`, `X_BUDGET_VERIFIED_MONTH_UTC=YYYY-MM` (the verified current UTC month), `X_MONTHLY_CAP_USD` (actual verified positive cap ≤10). These are explicit operator attestations, not independent API checks. Reset or clear them when any verification changes; the script stops at the next UTC month without renewed verification.
7. Only after the account and cost controls are independently confirmed, the dry rehearsal and state audit are reviewed, and the owner authorizes activation, set `X_POSTING_MODE=live`. Supervise the initial run, verify the actual post at the intended X profile and its website link, track charges and confirm attribution. A successful workflow alone is not proof of public posting. Stop if the account or price is wrong, output is unverified, or the owner pauses.

**Kill switch:** set `X_POSTING_MODE=paused` (or off/unset); for an immediate API hard stop, revoke the app or reduce its console spend limit to $0. Do not automatically re-enable.

## Editorial and delivery rules

- Only canonical internal auto-published reports bearing a valid `publishedAt` timestamp within six hours. No future timestamps. The canonical article page must respond successfully to an HTTPS request without redirects before any X post.
- Eligible labels: `confirmed` or `reported`; the attribution and AI-involvement label appear in the text. Multi-source `newsOnly` context may be eligible only in the **AI company security**, **AI defense**, and **Security research** sections, with `aiLink: none`, and is labeled as context, not an AI attack.
- No Developing, claimed, suspected, unverified, contested or experimental stories, policy/political persuasion, unconfirmed allegations, or headlines with exploit instructions/operational detail. Conservative automatic checks hold uncertain or unsafe headlines for human review; the upstream source verification remains essential. Two distinct recognized source domains are required, and the post cites source outlet names in its intact headline or source line.
- Day's **first eligible post** uses the linked slot: strongest currently eligible report based on fresh confirmed breaking priority, confirmed, then reported, then factual context, newest within each tier. No system can know the strongest future article. Later distinct articles use standalone text, never a second link or a repeat of the linked article.
- The one linked post has exactly one canonical article URL with `utm_source=x&utm_medium=social&utm_campaign=daily_news`. Standalone posts contain no URLs, bare domains, emails, or mentions. A conservative weighted-length check holds text that will not fit X's limits without cutting off qualifications; there is at most one hashtag.
- All formats, including breaking, keep a 45-minute minimum gap. ET daily caps: 1 linked, 4 standalone, 5 total. Never exceed the UTC ledger amount certified by the account operator. No synthetic filler.
- The serialized workflow fails closed if an existing social branch's ledger is missing, corrupt, malformed, duplicate, or unreadable, or if there is a state push conflict. Only a positively confirmed absent branch may be initialized. It stores each encrypted refresh-token rotation remotely before the paid post. It persists the article ID, normalized title, format and reservation in the social branch before the paid call. Nothing is posted if the state cannot be pushed. Later runs treat reserved and successful records as already attempted. Reconcile any ambiguous outcome manually against the actual X account and developer-console billing; never blindly retry.
- Old pending link replies are retained as evidence and excluded from future retries. They may already have been posted or charged, and legacy records conservatively consume both format allowances that day. Never remove a reservation simply to recover quota.
- Dry mode never calls X or the article origin, never changes token/ledger, and performs no Git push. Tests simulate X responses and remote Git persistence locally and make no real X requests.

## Human engagement

`x-watchlist.json` lists verified sources and lead-only accounts for editorial review. Human-reviewed suggestions only; no automated follow/unfollow, likes, mentions, replies or DMs. The editor can read sources without following them. See [X Automation Rules](https://help.x.com/en/rules-and-policies/x-automation).
