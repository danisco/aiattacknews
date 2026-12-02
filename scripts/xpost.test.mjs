import test from "node:test";
import assert from "node:assert/strict";
import { pickNext, compose, problems, sealToken, openToken, isBreaking } from "./xpost.mjs";

const cfg = { postableAiLinks: ["confirmed", "reported", "experimental"], maxRegularPerDay: 2, maxBreakingPerDay: 1, maxTotalPerDay: 3, minGapMinutes: 45, maxAgeHours: 6, breakingWindowMinutes: 120, hashtag: "#AIsecurity", quietHoursET: null, siteUrl: "https://aiattacknews.com" };
const now = Date.parse("2026-12-02T15:00:00Z");
const mk = (id, mins, over = {}) => ({ id, title: "Title " + id, summary: "s", aiLink: "reported", internal: true, url: "/news/" + id + ".html", publishedAt: new Date(now - mins * 60000).toISOString(), sources: [{ name: "The Register", url: "https://theregister.com/a" }, { name: "Dark Reading", url: "https://darkreading.com/b" }], ...over });
const base = { incidents: [], threat: {}, now, cfg, state: { posted: [] } };

test("picks newest eligible; skips non-postable AI links and old items", () => {
  const news = [mk("a", 30, { aiLink: "suspected" }), mk("b", 40), mk("c", 600)];
  assert.equal(pickNext({ ...base, news }).item.id, "b");
});
test("never posts items without publishedAt (manual/old) or external-only items", () => {
  const news = [mk("a", 10, { publishedAt: undefined }), mk("b", 10, { internal: false })];
  assert.equal(pickNext({ ...base, news }).item, null);
});
test("already posted is skipped; min gap holds regular posts", () => {
  const state = { posted: [{ id: "x", at: new Date(now - 10 * 60000).toISOString(), kind: "regular" }] };
  assert.equal(pickNext({ ...base, state, news: [mk("a", 5)] }).item, null);
  assert.equal(pickNext({ ...base, state, news: [mk("x", 5)] }).item, null);
});
test("daily caps: regular, breaking and total", () => {
  const at = (m) => new Date(now - m * 60000).toISOString();
  const state = { posted: [{ id: "p1", at: at(300), kind: "regular" }, { id: "p2", at: at(200), kind: "regular" }] };
  assert.equal(pickNext({ ...base, state, news: [mk("a", 5)] }).item, null);
  const gov = mk("g", 20, { aiLink: "confirmed", sources: [{ name: "CISA", url: "https://www.cisa.gov/x" }] });
  assert.equal(pickNext({ ...base, state, news: [gov] }).kind, "breaking");
  state.posted.push({ id: "p3", at: at(100), kind: "breaking" });
  assert.equal(pickNext({ ...base, state, news: [mk("g2", 20, { aiLink: "confirmed", sources: gov.sources })] }).item, null);
});
test("breaking needs confirmed + (gov source | high severity | threat lead) + fresh", () => {
  const it = mk("a", 30, { aiLink: "confirmed", incident: "i" });
  assert.equal(isBreaking(it, { severity: "high" }, {}, now, cfg), true);
  assert.equal(isBreaking(it, { severity: "medium" }, {}, now, cfg), false);
  assert.equal(isBreaking(it, { severity: "medium" }, { lead: "a" }, now, cfg), true);
  assert.equal(isBreaking({ ...it, aiLink: "reported" }, { severity: "high" }, {}, now, cfg), false);
  assert.equal(isBreaking(mk("o", 300, { aiLink: "confirmed" }), { severity: "high" }, {}, now, cfg), false);
});
test("compose: no link in main post, one URL in reply, one hashtag, fits 280, passes checks", () => {
  const c = compose(mk("a", 5, { title: "A #hashtag and @mention in a very long title ".repeat(8) }), cfg);
  assert.deepEqual(problems(c, cfg), []);
  assert.ok(c.text.length <= 280 && !/https?:|@/.test(c.text));
  assert.equal((c.text.match(/#/g) || []).length, 1);
  assert.match(c.reply, /Full report: https:\/\/aiattacknews\.com\/news\/a\.html/);
});
test("problems blocks personal names, other emails, extra hashtags, links in main post", () => {
  const ok = compose(mk("a", 5), cfg);
  assert.ok(problems({ ...ok, text: ok.text + " #two" }, cfg).length);
  assert.ok(problems({ ...ok, text: "see aiattacknews.com" }, cfg).length);
  assert.ok(problems({ ...ok, reply: ok.reply + " me@example.com" }, cfg).length);
  assert.ok(problems({ ...ok, reply: ok.reply + " davi" }, cfg).length);
});
test("refresh token is sealed with AES-256-GCM and round-trips; wrong key fails", () => {
  const key = "11".repeat(32), sealed = sealToken("refresh-token-value", key);
  assert.ok(!sealed.includes("refresh-token-value"));
  assert.equal(openToken(sealed, key), "refresh-token-value");
  assert.throws(() => openToken(sealed, "22".repeat(32)));
});
