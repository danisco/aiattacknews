// Developing lane: one first-hand source, labeled, upgraded when an independent second source appears.
import test from "node:test";
import assert from "node:assert/strict";
import { checkProposal, checkUpgrade, firstHandProblem, developingReport, DEV_LABEL } from "./autopublish.mjs";
import * as R from "../assets/render.js";
import { devBlock } from "./pages.mjs";
import { decide } from "./review.mjs";
import { pickNext } from "./xpost.mjs";

delete process.env.AUTOPUBLISH_PAUSED;
const now = new Date("2026-12-02T15:00:00Z");
const MS = "https://www.microsoft.com/en-us/security/blog/2026/12/02/example-agent-campaign/";
const dev = () => ({
  slug: "example-vendor-agent-campaign",
  developing: true,
  news: { id: "example-vendor-agent-campaign", date: "2026-12-02", title: "Microsoft says a new campaign hands victims' PCs to an AI coding agent", summary: "Microsoft Threat Intelligence says a campaign it tracked this week installs an AI coding agent on victims' computers and feeds it prompts that collect browser data. Microsoft named no actor.", section: "Agent-run attacks", aiLink: "reported", sources: [{ name: "Microsoft Threat Intelligence", url: MS, firstHand: "vendor-research" }] },
  incident: { id: "example-vendor-agent-campaign-2026", date: "2026-12-02", type: "agent", aiRole: "AI coding agent run with attacker prompts (Microsoft)", aiLink: "reported", title: "Microsoft: campaign hands victims' PCs to an AI coding agent", summary: "Microsoft says a campaign installs an AI coding agent and feeds it data-theft prompts.", notes: [], status: "Reported by Microsoft", severity: "medium", target: "Windows users", sources: [{ label: "Microsoft Threat Intelligence", url: MS }] },
  page: null
});
const run = (p, o = {}) => checkProposal(p, { offline: true, now, ...o });
const has = (r, re) => r.reasons.some((x) => re.test(x));
const setSrc = (p, src) => { p.news.sources = [src]; p.incident.sources = [{ label: src.name, url: src.url }]; };

test("developing: one vendor-research source passes", async () => { const r = await run(dev()); assert.deepEqual(r.reasons, []); assert.ok(r.ok); });
test("developing: a second source is refused (a two-source story is a normal story)", async () => {
  const p = dev(); p.news.sources.push({ name: "Reuters", url: "https://www.reuters.com/x" }); p.incident.sources.push({ label: "Reuters", url: "https://www.reuters.com/x" });
  const r = await run(p); assert.ok(has(r, /exactly 1 source/));
});
test("developing: a news outlet is never first-hand", async () => {
  const p = dev(); setSrc(p, { name: "Reuters", url: "https://www.reuters.com/x", firstHand: "victim-statement" }); p.news.aiLink = p.incident.aiLink = "claimed";
  const r = await run(p); assert.ok(has(r, /news outlet/));
});
test("developing: vendor not on the allow-list is refused", async () => {
  const p = dev(); setSrc(p, { name: "Some Blog", url: "https://some-security-blog.example/post", firstHand: "vendor-research" });
  const r = await run(p); assert.ok(has(r, /allow-list/));
});
test("developing: the source must declare its first-hand kind", async () => {
  const p = dev(); delete p.news.sources[0].firstHand; const r = await run(p); assert.ok(has(r, /firstHand/));
});
test("developing: social media is never first-hand", async () => {
  const p = dev(); setSrc(p, { name: "X", url: "https://x.com/someone/status/1", firstHand: "victim-statement" }); p.news.aiLink = p.incident.aiLink = "claimed";
  const r = await run(p); assert.ok(has(r, /social media/));
});
test("developing: a vendor alone cannot confirm; a government advisory can", async () => {
  const p = dev(); p.news.aiLink = p.incident.aiLink = "confirmed"; let r = await run(p); assert.ok(has(r, /not allowed with a single vendor-research/));
  setSrc(p, { name: "CISA", url: "https://www.cisa.gov/news-events/alerts/2026/12/02/example-ai-agent-advisory", firstHand: "government" });
  p.news.summary = "CISA says in an advisory published today that attackers used an AI agent framework to automate intrusions at several US organizations, and lists steps defenders should take.";
  r = await run(p); assert.deepEqual(r.reasons, []);
});
test("developing: a victim statement supports only claimed or none", async () => {
  const p = dev(); setSrc(p, { name: "Example Corp", url: "https://investors.example-corp.com/news/security-update", firstHand: "victim-statement" });
  let r = await run(p); assert.ok(has(r, /not allowed with a single victim-statement/));
  p.news.aiLink = p.incident.aiLink = "claimed"; r = await run(p); assert.deepEqual(r.reasons, []);
});
test("developing: never on the confirmed-cases list", async () => { const p = dev(); p.case = { id: p.slug }; const r = await run(p); assert.ok(has(r, /never go on the confirmed-cases list/)); });
test("developing: the summary must attribute the claim", async () => {
  const p = dev(); p.news.summary = "A campaign this week installs an AI coding agent on victims' computers and feeds it prompts that collect browser data and cookies from them.";
  const r = await run(p); assert.ok(has(r, /who the claim comes from/));
});
test("developing: capped number of open Developing stories", async () => { const r = await run(dev(), { cfg: { developing: { maxOpen: 0 } } }); assert.ok(has(r, /limit 0/)); });
test("developing: can be switched off", async () => { const r = await run(dev(), { cfg: { developing: { enabled: false } } }); assert.ok(has(r, /switched off/)); });
test("developing: flag cannot be smuggled in on news or incident", async () => { const p = dev(); delete p.developing; p.news.developing = true; const r = await run(p); assert.ok(has(r, /cannot set developing/)); assert.ok(has(r, /at least 2 sources/)); });
test("developing: rumor labels still need an Unconfirmed note", async () => { const p = dev(); p.news.aiLink = p.incident.aiLink = "suspected"; const r = await run(p); assert.ok(has(r, /needs a note/)); });
test("full stories still need two sources (rule unchanged)", async () => { const p = dev(); delete p.developing; const r = await run(p); assert.ok(has(r, /at least 2 sources/)); });
test("firstHandProblem helper", () => {
  assert.equal(firstHandProblem({ url: "https://www.ncsc.gov.uk/news/x", firstHand: "government" }, "reported"), null);
  assert.match(firstHandProblem({ url: "https://www.example.com/x", firstHand: "government" }, "reported"), /not a government domain/);
  assert.equal(firstHandProblem({ url: "https://www.anthropic.com/news/x", firstHand: "ai-lab" }, "reported"), null);
  assert.match(firstHandProblem({ url: "https://www.anthropic.com/news/x", firstHand: "ai-lab" }, "contested"), /not allowed/);
});

// ---- upgrades ----
const data = () => ({
  news: { items: [{ id: "dev-story", date: "2026-12-02", title: "Microsoft says a campaign hands PCs to an AI agent", summary: "Microsoft says a campaign hands PCs to an AI agent.", aiLink: "reported", developing: true, publishedAt: "2026-12-02T09:00:00-05:00", internal: false, url: MS, incident: "dev-story-2026", sources: [{ name: "Microsoft Threat Intelligence", url: MS, firstHand: "vendor-research" }] },
    { id: "full-story", date: "2026-12-01", title: "Full story", summary: "Full story.", aiLink: "reported", incident: "full-story-2026", sources: [{ name: "A", url: "https://therecord.media/used" }, { name: "B", url: "https://www.wired.com/used" }] }] },
  inc: { incidents: [{ id: "dev-story-2026", aiLink: "reported", notes: [], developing: true, sources: [{ label: "Microsoft Threat Intelligence", url: MS }] }, { id: "full-story-2026", aiLink: "reported", notes: [], sources: [] }] }
});
const up = () => ({ upgrade: "dev-story", sources: [{ name: "The Record", url: "https://therecord.media/new-agent-campaign" }], note: "The Record independently reported the same campaign, citing two affected companies." });
const runUp = (p, d = data()) => checkUpgrade(p, { offline: true, now, data: d });

test("upgrade: an independent reputable second source passes", async () => { const r = await runUp(up()); assert.deepEqual(r.reasons, []); assert.ok(r.ok && r.upgrade); });
test("upgrade: also reachable through checkProposal", async () => { const r = await checkProposal(up(), { offline: true, now }); assert.ok(r.upgrade); });
test("upgrade: same domain as the first-hand source does not count", async () => { const p = up(); p.sources = [{ name: "Microsoft blog 2", url: "https://www.microsoft.com/en-us/security/blog/other" }]; const r = await runUp(p); assert.ok(has(r, /different reputable domain/)); });
test("upgrade: only Developing stories can be upgraded", async () => { const p = up(); p.upgrade = "full-story"; const r = await runUp(p); assert.ok(has(r, /only a Developing story/)); });
test("upgrade: unknown target", async () => { const p = up(); p.upgrade = "nope"; const r = await runUp(p); assert.ok(has(r, /not found/)); });
test("upgrade: cannot rewrite the story", async () => { const p = up(); p.title = "New title"; const r = await runUp(p); assert.ok(has(r, /may only set/)); });
test("upgrade: unreputable or reused sources are refused", async () => {
  let p = up(); p.sources = [{ name: "Blog", url: "https://random-blog.example/x" }]; let r = await runUp(p); assert.ok(has(r, /reputable list/));
  p = up(); p.sources = [{ name: "The Record", url: "https://therecord.media/used" }]; r = await runUp(p); assert.ok(has(r, /already used/));
});
test("upgrade: label rules are re-checked", async () => { const p = up(); p.aiLink = "suspected"; let r = await runUp(p); assert.ok(has(r, /needs a note/)); p.notes = ["Unconfirmed: the vendor rates this low confidence."]; r = await runUp(p); assert.deepEqual(r.reasons, []); });
test("upgrade: note is required and plain", async () => { const p = up(); p.note = "short"; let r = await runUp(p); assert.ok(has(r, /20-400/)); p.note = "Confirmed by <b>someone</b> at the agency today."; r = await runUp(p); assert.ok(has(r, /HTML/)); });

// ---- expiry ----
test("developingReport flags stories past the window", () => {
  const items = [{ id: "a", developing: true, publishedAt: "2026-11-30T09:00:00Z", sources: [{ url: MS }] }, { id: "b", developing: true, publishedAt: "2026-12-02T10:00:00Z", sources: [{ url: MS }] }, { id: "c", publishedAt: "2026-11-01T10:00:00Z" }];
  const r = developingReport(items, { now, expiryHours: 48 });
  assert.equal(r.length, 2); assert.equal(r[0].id, "a"); assert.ok(r[0].overdue); assert.ok(!r[1].overdue);
});

// ---- labels on the site ----
const item = { id: "d", title: "Dev story", date: "2026-12-02", publishedAt: "2026-12-02T14:00:00Z", aiLink: "reported", developing: true, internal: true, url: "/news/d.html", summary: "Microsoft says a thing happened today.", sources: [{ name: "Microsoft", url: MS }] };
test("homepage feed, lead and ticker show the Developing label", () => {
  assert.match(R.feedItem(item), /b-dev/); assert.match(R.feedItem(item), new RegExp(DEV_LABEL));
  assert.match(R.renderLead(item), /Developing/);
  assert.match(R.tickerItemHtml(item, now.getTime()), /tick-dev"[^>]*>DEVELOPING</);
  const plain = { ...item, developing: undefined };
  assert.doesNotMatch(R.feedItem(plain), /b-dev|dev-note/); assert.doesNotMatch(R.tickerItemHtml(plain, now.getTime()), /tick-dev/);
  assert.equal(R.DEV_LABEL, DEV_LABEL);
});
test("Developing stories stay out of 'previous top stories' and the Confirmed filter", () => {
  const c = { ...item, aiLink: "confirmed" };
  assert.equal(R.formerLeads([c], "x").length, 0);
  assert.equal(R.filterFeed([c], "confirmed").length, 0);
});
test("story page banner, overdue flag and upgrade line", () => {
  const b = devBlock(item, { R, now, expiryHours: 48 });
  assert.match(b, /dev-banner/); assert.match(b, /one first-hand source, awaiting independent confirmation/); assert.doesNotMatch(b, /Flagged/);
  assert.match(devBlock(item, { R, now: new Date("2026-12-05T15:00:00Z"), expiryHours: 48 }), /Still unconfirmed after 48 hours/);
  const u = devBlock({ ...item, developing: undefined, upgradedAt: "2026-12-02T16:30:00-05:00", upgradeNote: "The Record confirmed it." }, { R, now });
  assert.match(u, /no longer Developing/); assert.match(u, /The Record confirmed it\./); assert.doesNotMatch(u, /dev-banner/);
  assert.equal(devBlock({ ...item, developing: undefined }, { R, now }), "");
});

// ---- guardrails elsewhere ----
test("a Developing confirmed high-severity incident never moves the threat level", () => {
  const incidents = [{ id: "x", date: "2026-12-02", aiLink: "confirmed", severity: "high", developing: true }];
  const d = decide({ incidents, cases: [], current: "low", today: "2026-12-02" });
  assert.equal(d.level, "low"); assert.ok(!d.changed);
  const d2 = decide({ incidents: [{ ...incidents[0], developing: undefined }], cases: [], current: "low", today: "2026-12-02" });
  assert.equal(d2.level, "high");
});
test("the X auto-poster never posts a Developing story", () => {
  const cfg = { postableAiLinks: ["confirmed", "reported", "experimental"], maxRegularPerDay: 2, maxBreakingPerDay: 1, maxTotalPerDay: 3, minGapMinutes: 45, maxAgeHours: 6, breakingWindowMinutes: 120, hashtag: "#AIsecurity", quietHoursET: null, siteUrl: "https://aiattacknews.com" };
  const r = pickNext({ news: [item], incidents: [], threat: {}, state: { posted: [] }, now: now.getTime(), cfg });
  assert.equal(r.item, null); assert.ok(r.skipped.some((s) => /developing/.test(s.why)));
});
