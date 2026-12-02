import test from "node:test";
import assert from "node:assert/strict";
import {
  selectLead, formerLeads, isHighImportance, storyTime, sortNews, withIncidentFacts,
  oneLine, shortTarget, renderLead, renderFeed, renderPrevious, renderThreat, feedItem,
  LEAD_WINDOW_HOURS
} from "../assets/render.js";

const now = Date.parse("2026-12-02T20:00:00Z"); // Dec 2, 3:00 PM ET
const item = (id, hoursAgo, over = {}) => ({
  id,
  title: "Headline " + id,
  summary: "The attackers used an AI agent against the target in a short campaign that security teams can act on today.",
  date: "2026-12-02",
  publishedAt: new Date(now - hoursAgo * 3600000).toISOString(),
  aiLink: "reported",
  section: "Advisories",
  internal: true,
  url: "/news/" + id + ".html",
  sources: [{ name: "Example", url: "https://example.com/" + id }],
  ...over
});

test("LEAD_WINDOW_HOURS is 24", () => {
  assert.equal(LEAD_WINDOW_HOURS, 24);
});

test("selectLead picks the newest high-importance story within 24 hours", () => {
  const items = [
    item("old-confirmed", 30, { aiLink: "confirmed" }),
    item("fresh-claimed", 2, { aiLink: "claimed" }),
    item("fresh-reported", 1, { aiLink: "reported" })
  ];
  const lead = selectLead(items, now);
  assert.equal(lead.id, "fresh-claimed");
});

test("selectLead prefers confirmed or claimed over a newer experimental story in the window", () => {
  const items = [
    item("exp", 1, { aiLink: "experimental" }),
    item("confirmed", 5, { aiLink: "confirmed" })
  ];
  assert.equal(selectLead(items, now).id, "confirmed");
});

test("a high-severity story in the window counts as high importance", () => {
  const items = [
    item("exp", 1, { aiLink: "experimental" }),
    item("high-reported", 4, { aiLink: "reported", severity: "high" })
  ];
  assert.equal(isHighImportance(items[1]), true);
  assert.equal(selectLead(items, now).id, "high-reported");
});

test("if nothing in the window is high importance, selectLead uses the newest story in the window", () => {
  const items = [
    item("old-confirmed", 40, { aiLink: "confirmed" }),
    item("exp", 3, { aiLink: "experimental" }),
    item("reported", 1, { aiLink: "reported" })
  ];
  assert.equal(selectLead(items, now).id, "reported");
});

test("if nothing is in the 24-hour window, selectLead falls back to the newest story overall", () => {
  const items = [
    item("older", 50, { aiLink: "confirmed", date: "2026-11-30" }),
    item("newer", 30, { aiLink: "experimental", date: "2026-12-01" })
  ];
  assert.equal(selectLead(items, now).id, "newer");
});

test("selectLead returns null for an empty list and prefers confirmed when times tie", () => {
  assert.equal(selectLead([], now), null);
  const t = new Date(now - 2 * 3600000).toISOString();
  const items = [
    item("claimed", 2, { aiLink: "claimed", publishedAt: t }),
    item("confirmed", 2, { aiLink: "confirmed", publishedAt: t })
  ];
  assert.equal(selectLead(items, now).id, "confirmed");
});

test("formerLeads lists older high-importance stories, newest first, and skips the current lead", () => {
  const items = [
    item("lead", 1, { aiLink: "claimed" }),
    item("cisa", 20, { aiLink: "confirmed" }),
    item("dwp", 40, { aiLink: "confirmed" }),
    item("exp", 8, { aiLink: "experimental" })
  ];
  const prev = formerLeads(items, "lead", 5);
  assert.deepEqual(prev.map((x) => x.id), ["cisa", "dwp"]);
  const html = renderPrevious(items, "lead");
  assert.match(html, /Previous top stories/);
  assert.match(html, /Headline cisa/);
  assert.doesNotMatch(html, /Headline lead/);
  assert.doesNotMatch(html, /Headline exp/);
});

test("withIncidentFacts copies target and severity from the linked incident and invents nothing", () => {
  const items = [
    { id: "a", incident: "i-a", title: "A", summary: "S" },
    { id: "b", incident: "missing", title: "B", summary: "S" },
    { id: "c", title: "C", summary: "S", target: "Already set", severity: "low" }
  ];
  const incidents = [{ id: "i-a", target: "Perplexity", severity: "medium" }];
  const out = withIncidentFacts(items, incidents);
  assert.equal(out[0].target, "Perplexity");
  assert.equal(out[0].severity, "medium");
  assert.equal(out[1].target, undefined);
  assert.equal(out[1].severity, undefined);
  assert.equal(out[2].target, "Already set");
  assert.equal(out[2].severity, "low");
});

test("renderLead is compact: headline, label, time and a one-line dek, no source chips or long summary", () => {
  const n = item("p", 2, { aiLink: "claimed", target: "Perplexity", severity: "medium", title: "Perplexity says an agent hunted its keys" });
  const html = renderLead(n);
  assert.match(html, /Lead story/);
  assert.match(html, /Perplexity says an agent hunted its keys/);
  assert.match(html, /Claimed/);
  assert.match(html, /Perplexity<\/span>/);
  assert.match(html, /Medium/);
  assert.match(html, /data-pre="Published "/);
  assert.doesNotMatch(html, /example.com/);
  assert.doesNotMatch(html, /class="chip"/);
  assert.match(html, /class="lead-dek"/);
  assert.ok(!html.includes(n.summary) || oneLine(n.summary) === n.summary);
});

test("renderFeed is newest first, can exclude the lead, and feed items keep the Published time prefix", () => {
  const items = [item("older", 5, { aiLink: "reported" }), item("newer", 1, { aiLink: "claimed" }), item("lead", 0.5, { aiLink: "claimed" })];
  const html = renderFeed(items, "all", 12, "lead");
  assert.ok(html.indexOf("Headline newer") < html.indexOf("Headline older"));
  assert.doesNotMatch(html, /Headline lead/);
  const row = feedItem(items[1]);
  assert.match(row, /<time data-rel data-pre="Published " datetime="[^"]+"[^>]*>Published /);
});

test("oneLine only shortens existing text", () => {
  assert.equal(oneLine("Short fact."), "Short fact.");
  assert.equal(oneLine(""), "");
  const long = "A".repeat(200);
  const out = oneLine(long, 80);
  assert.ok(out.length <= 81);
  assert.match(out, /^A+\u2026$/);
});

test("the threat strip keeps the reviewed timestamp and hides the explanation behind Why?", () => {
  const t = { level: "high", headline: "h", summary: "s", updated: "2026-12-01T12:20:00-05:00", reviewedAt: "2026-12-02T15:00:00-05:00", reasons: [{ label: "Confirmed", text: "A confirmed event.", source: { name: "The Guardian", url: "https://example.com/g" } }] };
  const html = renderThreat(t);
  assert.match(html, /Assessment reviewed <time[^>]*datetime="2026-12-02T15:00:00-05:00"/);
  assert.match(html, /<details class="threat-why"><summary>Why\?<\/summary>/);
  assert.match(html, /A confirmed event/);
  assert.match(html, /methodology\.html/);
});

test("storyTime prefers publishedAt over a date-only field", () => {
  const n = { date: "2026-12-01", publishedAt: "2026-12-02T16:24:09-05:00" };
  assert.equal(storyTime(n), Date.parse("2026-12-02T16:24:09-05:00"));
  assert.ok(storyTime({ date: "2026-12-02" }) > 0);
  assert.deepEqual(sortNews([item("a", 9), item("b", 1)]).map((x) => x.id), ["b", "a"]);
});

test("shortTarget uses the clause before a semicolon and invents no wording", () => {
  assert.equal(shortTarget("Perplexity and two unnamed companies; goal was Amazon Bedrock access to frontier AI models"), "Perplexity and two unnamed companies");
  assert.equal(shortTarget("College Board"), "College Board");
});

test("formerLeads does not include unconfirmed or suspected stories even when severity is high", () => {
  const items = [
    item("lead", 1, { aiLink: "claimed" }),
    item("ghana", 10, { aiLink: "suspected", severity: "high" }),
    item("cisa", 20, { aiLink: "confirmed" })
  ];
  assert.deepEqual(formerLeads(items, "lead").map((x) => x.id), ["cisa"]);
});
