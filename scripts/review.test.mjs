import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { decide, review, signals, RULE, stampStatus } from "./review.mjs";
import { renderThreat, feedItem, ago } from "../assets/render.js";

const now = new Date("2026-12-02T20:00:00Z"); // Dec 2, 15:00 ET
const inc = (id, date, aiLink, severity, over = {}) => ({ id, date, aiLink, severity, title: "Title " + id, sources: [{ label: "Src " + id, url: "https://example.com/" + id }], ...over });
const base = { summary: "Old summary", headline: "Old headline", lead: "n-high", reasons: [], updated: "2026-12-01T12:20:00-05:00" };
const news = [{ id: "n-high", incident: "i-high", date: "2026-11-30", publishedAt: "2026-11-30T12:00:00-05:00" }, { id: "n-new", incident: "i-med", date: "2026-12-02" }];

test("keeps the level and only bumps reviewedAt when the rule agrees", () => {
  const incidents = [inc("i-high", "2026-11-30", "confirmed", "high")];
  const r = review({ threat: { ...base, level: "high" }, incidents, cases: [], news, now });
  assert.equal(r.report.changed, false);
  assert.equal(r.threat.level, "high");
  assert.equal(r.threat.summary, "Old summary");
  assert.equal(r.threat.headline, "Old headline");
  assert.equal(r.threat.updated, base.updated);
  assert.equal(r.threat.reviewedAt, "2026-12-02T15:00:00-05:00");
});

test("reviewedAt moves on every run", () => {
  const t = { ...base, level: "high" };
  const incidents = [inc("i-high", "2026-11-30", "confirmed", "high")];
  const a = review({ threat: t, incidents, cases: [], news, now }).threat;
  const b = review({ threat: a, incidents, cases: [], news, now: new Date(now.getTime() + 900000) }).threat;
  assert.notEqual(a.reviewedAt, b.reviewedAt);
  assert.equal(b.reviewedAt, "2026-12-02T15:15:00-05:00");
});

test("only CONFIRMED events count: claimed, reported, suspected and experimental never raise the level", () => {
  const incidents = ["claimed", "reported", "suspected", "unverified", "contested", "experimental", "none"].map((l, k) => inc("x" + k, "2026-12-02", l, "high"));
  const d = decide({ incidents, cases: [], current: "low", today: "2026-12-02" });
  assert.equal(d.level, "low");
  assert.equal(d.changed, false);
});

test("a confirmed high-severity event in the last 7 days raises to High", () => {
  const d = decide({ incidents: [inc("a", "2026-11-27", "confirmed", "high")], cases: [], current: "medium", today: "2026-12-02" });
  assert.equal(d.level, "high");
  assert.equal(d.changed, true);
});

test("a confirmed medium incident or a listed case gives Medium; nothing gives Low", () => {
  assert.equal(decide({ incidents: [inc("a", "2026-12-01", "confirmed", "medium")], cases: [], current: "low", today: "2026-12-02" }).level, "medium");
  assert.equal(decide({ incidents: [], cases: [{ id: "c", confirmedOn: "2026-12-01", date: "2026-11-20" }], current: "low", today: "2026-12-02" }).level, "medium");
  assert.equal(decide({ incidents: [inc("a", "2026-10-01", "confirmed", "high")], cases: [], current: "low", today: "2026-12-02" }).level, "low");
});

test("a case does not double count its own incident", () => {
  const incidents = [inc("a", "2026-12-01", "confirmed", "medium")];
  const s = signals({ incidents, cases: [{ id: "c", incident: "a", confirmedOn: "2026-12-01" }], today: "2026-12-02", windowDays: 7 });
  assert.equal(s.medium.length, 1);
});

test("hysteresis: High is held until nothing qualifies for 14 days, then drops straight to what 14 days supports", () => {
  const incidents = [inc("a", "2026-11-22", "confirmed", "high"), inc("b", "2026-11-29", "confirmed", "medium")]; // high is 10 days old
  const d = decide({ incidents, cases: [], current: "high", today: "2026-12-02" });
  assert.equal(d.level, "high", "10-day-old high event still holds the level");
  const later = decide({ incidents, cases: [], current: "high", today: "2026-12-07" }); // high now 15 days old, medium 8 days old
  assert.equal(later.level, "medium");
  assert.equal(later.changed, true);
  const none = decide({ incidents, cases: [], current: "high", today: "2026-12-20" });
  assert.equal(none.level, "low");
});

test("Critical is never set or changed automatically", () => {
  const d = decide({ incidents: [inc("a", "2026-12-02", "confirmed", "critical")], cases: [], current: "high", today: "2026-12-02" });
  assert.equal(d.level, "high");
  const keep = decide({ incidents: [], cases: [], current: "critical", today: "2026-12-02" });
  assert.equal(keep.level, "critical");
  assert.equal(keep.manual, true);
  assert.equal(keep.changed, false);
});

test("a level change uses a templated summary built only from existing incident data", () => {
  const incidents = [inc("i-med", "2026-12-02", "confirmed", "medium", { title: "Agency says an AI tool was used" })];
  const r = review({ threat: { ...base, level: "high", lead: "n-high" }, incidents, cases: [], news, now: new Date("2026-12-20T20:00:00Z") });
  // 18 days later nothing qualifies, so the level falls to Low
  assert.equal(r.threat.level, "low");
  assert.match(r.threat.headline, /No confirmed AI-driven attacks/);
  const r2 = review({ threat: { ...base, level: "low", lead: "n-high" }, incidents, cases: [], news, now });
  assert.equal(r2.threat.level, "medium");
  assert.match(r2.threat.summary, /1 confirmed case in the past 7 days/);
  assert.ok(r2.threat.summary.includes("Agency says an AI tool was used"));
  assert.equal(r2.threat.lead, "n-new");
  assert.deepEqual(r2.threat.reasons, [{ text: "Agency says an AI tool was used", label: "Confirmed", source: { name: "Src i-med", url: "https://example.com/i-med" } }]);
  assert.equal(r2.threat.updated, "2026-12-02T15:00:00-05:00");
  assert.ok(r2.threat.scale === undefined || r2.threat.scale === base.scale);
});

test("review keeps the scale and any other fields untouched", () => {
  const scale = [{ level: "low", label: "Low", text: "x" }];
  const r = review({ threat: { ...base, level: "high", scale }, incidents: [inc("a", "2026-12-01", "confirmed", "high")], cases: [], news, now });
  assert.deepEqual(r.threat.scale, scale);
});

test("windows are as documented", () => {
  assert.equal(RULE.raiseWindowDays, 7);
  assert.equal(RULE.holdWindowDays, 14);
});

test("stampStatus merges and keeps the collector's fields", () => {
  const f = mkdtempSync(tmpdir() + "/st-") + "/status.json";
  writeFileSync(f, JSON.stringify({ checkedAt: "2026-12-02T20:00:00.000Z", sources: { ok: 28, total: 28 } }));
  stampStatus(f, { reviewedAt: "2026-12-02T15:00:00-05:00", level: "high" });
  const s = JSON.parse(readFileSync(f, "utf8"));
  assert.equal(s.checkedAt, "2026-12-02T20:00:00.000Z");
  assert.equal(s.reviewedAt, "2026-12-02T15:00:00-05:00");
  assert.equal(s.sources.ok, 28);
});

test("the threat card shows reviewedAt, falling back to updated", () => {
  const t = { level: "high", headline: "h", summary: "s", updated: "2026-12-01T12:20:00-05:00", reviewedAt: "2026-12-02T15:00:00-05:00", reasons: [] };
  assert.match(renderThreat(t), /Assessment reviewed <time[^>]*datetime="2026-12-02T15:00:00-05:00"/);
  assert.match(renderThreat({ ...t, reviewedAt: undefined }), /datetime="2026-12-01T12:20:00-05:00"/);
});

test("story times read 'Published ...' and keep the prefix when the page ticks them", () => {
  const html = feedItem({ id: "a", date: "2026-12-02", publishedAt: "2026-12-02T10:00:00-05:00", title: "T", summary: "S", section: "Advisories", aiLink: "reported", sources: [], url: "https://example.com" });
  assert.match(html, /<time data-rel data-pre="Published " datetime="2026-12-02T10:00:00-05:00"[^>]*>Published /);
  assert.equal(ago("2026-12-02T10:00:00-05:00", Date.parse("2026-12-02T15:00:00-05:00")), "5 h ago");
});
