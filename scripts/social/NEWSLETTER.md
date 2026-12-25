# Weekly newsletter: options, recommendation, format

Prices and limits read from each vendor's own pages on 2026-12-02.

| | Free tier | Paid step | API for agent-drafted issues | Hosted archive | Notes |
| --- | --- | --- | --- | --- | --- |
| **Kit** | **10,000 subscribers**, unlimited broadcasts, forms and landing pages, tags, API v4 | Creator about $33/mo billed annually ($390/yr, for 1,000 subs) adds sequences, automations, no Kit branding | Yes, on Free: `POST /v4/broadcasts` (draft with `send_at: null`, or schedule; `public: true` publishes a web page) | Yes (Creator Profile page) | Kit branding on Free. Every email needs a postal address (CAN-SPAM). |
| Buttondown | 100 subscribers | $9/mo to 1,000, $29/mo to 5,000 | Yes, on every plan including Free: `POST /v1/emails` draft/scheduled | Yes, included | Markdown editor, clean archives, custom sending domain on Free. Cheapest to run once above 100 only if you need the extras. |
| beehiiv | Launch: 2,500 subscribers, unlimited sends, API (without Send API) | Scale about $43/mo, Max about $96/mo (billed annually, from its page) | **No on Free**: creating and sending posts by API needs Max or Enterprise | Yes | Agents could not draft issues on the free tier. |
| Resend + static archive | 3,000 emails/mo and 100/day on the transactional free plan; Broadcasts is a separate contacts-priced plan | Pro $20/mo (50,000 emails) | Yes | You build it | The 100/day cap blocks a weekly send to more than 100 people on the free plan, and unsubscribe and consent handling would be ours to build. |

**Recommendation: Kit Free.** It is the only option that is free with real headroom (10,000 subscribers), has a working API on the free tier for the editor to draft issues, and removes all sending and compliance plumbing. Buttondown is the runner-up if a Markdown archive on the same domain matters more than headroom.
Cost: $0 until 10,000 subscribers. No Grok Bot runs are added except one weekly draft.

## Flow

1. Weekly draft (Friday, 9:00 ET): the editor run reads `data/news.json`, `data/incidents.json` and `data/cases.json` for the last 7 days and writes the issue as HTML.
2. It saves a **draft** broadcast in Kit through the API (`send_at: null`). A human presses Send until the owner decides otherwise; nothing sends automatically.
3. After sending, the issue is published as a page on the site (`/newsletter/YYYY-MM-DD.html`) for search and sharing.

## Issue format ("The AI Attack Brief")

Subject: `AI Attack Brief: <the week's biggest confirmed case in 8 words>`. Preview text: one sentence.

1. **This week in one line** (2 sentences, threat level now and what changed; link to the homepage).
2. **Top attacks** (3 to 5): headline, one fact sentence, AI-link label, date, `Read our report` link, outlet names for sources. Confirmed cases first.
3. **Also reported** (3 to 5 one-liners): reported, experimental and context items, each labeled; anything unconfirmed is labeled as a rumor.
4. **How to protect yourself** (3 tips, plain language, tied to this week's attacks, e.g. verify voice and video requests, passkeys and MFA, patch agent tools and plug-ins, review AI-assistant permissions).
5. **Confirmed-cases update**: new entries added to `/cases.html` this week.
6. **Sources**: every link used, with outlet names.
7. **Footer**: "Written with AI assistance and reviewed against at least two sources per story. Corrections: contact@aiattacknews.com." One-click unsubscribe, why they get it, and the **postal address required by CAN-SPAM** (owner decision: use a business mailbox, not a home address). Only contact@aiattacknews.com is shown as a contact.

Rules inherited from the site: two sources per story, an AI-link label on every item, no personal info, no unconfirmed claim stated as fact.

## Signup box

The Kit form (ID 10383632; public hosted form: https://ai-attack-news.kit.com/1e6138501e) was published December 25, 2026. Kit Free and the branded sender contact@aiattacknews.com were verified; double opt-in is enabled. The homepage build injects `scripts/social/signup-box.html` immediately after Latest, before further site sections. Every generated article and trust-page footer links to the homepage signup. The form submits the address directly to Kit by ordinary HTML POST; the site does not load Kit JavaScript. Kit branding is retained. `src/pages/privacy.html` discloses how the subscription is processed and how to unsubscribe.

Before distributing an issue: verify form submission/confirmation end to end using only an owner-authorized test address; verify the sender, business postal footer and unsubscribe link, and require approval for the first subscriber broadcast. No imports and no automatic sends are enabled by the website integration.
