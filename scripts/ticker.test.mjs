import test from "node:test";
import assert from "node:assert/strict";
import { tickerItems, tickerFresh, tickerTag, tickerItemHtml, renderTicker, paintTickerTimes, TICKER_COUNT } from "../assets/render.js";
import { injectTicker, tickerAssets } from "./pages.mjs";

const now = Date.parse("2026-12-02T15:00:00Z");
const item = (id, mins, over = {}) => ({
  id, title: "Headline " + id, date: "2026-12-02", publishedAt: new Date(now - mins * 60000).toISOString(),
  aiLink: "reported", internal: true, url: "/news/" + id + ".html", ...over
});

test("tickerItems returns the newest 12 by default, newest first", () => {
  const items = Array.from({ length: 20 }, (_, i) => item("n" + i, 10 + i));
  const list = tickerItems(items);
  assert.equal(list.length, TICKER_COUNT);
  assert.equal(TICKER_COUNT, 12);
  assert.equal(list[0].id, "n0");
  assert.equal(list[11].id, "n11");
});

test("a story under 2 hours old marks the bar as Breaking", () => {
  const fresh = [item("a", 30, { aiLink: "confirmed" }), item("b", 200)];
  const stale = [item("a", 130), item("b", 400)];
  assert.equal(tickerFresh(fresh, now), true);
  assert.equal(tickerFresh(stale, now), false);
  const html = renderTicker(fresh, now);
  assert.match(html, /is-breaking/);
  assert.match(html, />Breaking</);
  assert.doesNotMatch(renderTicker(stale, now), /is-breaking/);
  assert.match(renderTicker(stale, now), />Latest</);
});

test("each item has a label tag, relative time and a link to the story", () => {
  assert.equal(tickerTag("confirmed"), "CONFIRMED");
  assert.equal(tickerTag("reported"), "REPORTED");
  const n = item("x", 12, { title: 'Agent "X" <b>hit</b>', aiLink: "confirmed" });
  const html = tickerItemHtml(n, now);
  assert.match(html, /href="\/news\/x\.html"/);
  assert.match(html, /tick-tag">CONFIRMED</);
  assert.match(html, /12 min ago/);
  assert.ok(html.includes("Agent &quot;X&quot; &lt;b&gt;hit&lt;/b&gt;"));
  assert.ok(!html.includes("<b>hit</b>"));
});

test("renderTicker loops content, separates items, and leaves the clone out of tab order", () => {
  const items = [item("a", 10), item("b", 20, { internal: false, url: "https://example.com/b" })];
  const html = renderTicker(items, now);
  assert.equal((html.match(/class="tick-seq"/g) || []).length, 2);
  assert.match(html, /tick-sep/);
  assert.match(html, /tabindex="-1"/);
  assert.match(html, /rel="noopener" target="_blank"/);
  assert.equal(renderTicker([], now), "");
});

test("injectTicker places the bar, stylesheet and script once and updates them", () => {
  const inner = renderTicker([item("a", 10)], now);
  const first = injectTicker("<html><head></head><body><p>Hi</p></body></html>", inner, "abc123");
  assert.equal(first.split("/assets/ticker.css").length - 1, 1);
  assert.equal(first.split("/assets/ticker.js").length - 1, 1);
  assert.match(first, /ticker\.css\?v=abc123/);
  assert.match(first, /<!--ticker-->/);
  assert.match(first, /Headline a/);
  const second = injectTicker(first, renderTicker([item("b", 5)], now), "def456");
  assert.equal(second.split("/assets/ticker.css").length - 1, 1);
  assert.equal(second.split("<!--ticker-->").length - 1, 1);
  assert.match(second, /ticker\.css\?v=def456/);
  assert.match(second, /Headline b/);
  assert.doesNotMatch(second, /Headline a/);
  assert.equal(tickerAssets("x", "1").bar.includes("<!--ticker-->"), true);
});

test("static ticker is clock-independent across the breaking cutoff, with readable date/link fallback", () => {
  const items = [
    item("eligible", 15),
    item("context", 5, { aiLink: "none", newsOnly: true }),
    item("research", 2, { aiLink: "experimental" }),
    item("future", -15)
  ];
  const a = renderTicker(items, now, { absolute: true });
  const b = renderTicker(items, now + 3 * 3600000, { absolute: true });
  assert.equal(a, b);
  assert.match(a, />Latest</);
  assert.doesNotMatch(a, /min ago|just now|is-breaking/);
  assert.match(a, /datetime="2026-12-02T14:45:00.000Z"/);
  assert.match(a, /<a class="tick-item" href="\/news\/eligible\.html" data-breaking-eligible>/);
  assert.doesNotMatch(a, /href="\/news\/(context|research)\.html" data-breaking-eligible/);
  assert.match(a, /Headline eligible/);
  assert.match(a, /tabindex="-1"/);
});

test("breaking is strictly elapsed and expires at two hours; context/research never triggers it", () => {
  const eligible = item("fresh", 0);
  assert.equal(tickerFresh([eligible], now - 1), false);
  assert.equal(tickerFresh([eligible], now + 2 * 3600000 - 1), true);
  assert.equal(tickerFresh([eligible], now + 2 * 3600000), false);
  assert.equal(tickerFresh([item("context", 0, { newsOnly: true, aiLink: "none" }), item("research", 0, { aiLink: "experimental" })], now), false);
});

test("client hydrates baked dates and expires Breaking without fresh data", () => {
  const stamp = item("fixture", 15).publishedAt;
  const t = { getAttribute: () => stamp, textContent: "", title: "" };
  const bug = { lastChild: { textContent: "Latest" }, classList: { toggle: (_, yes) => { bug.fresh = yes; } } };
  const root = {
    querySelectorAll: () => [t],
    querySelector: () => bug,
    setAttribute: (_, value) => { root.label = value; },
  };
  paintTickerTimes(root, now);
  assert.equal(t.textContent, "15 min ago");
  assert.equal(bug.fresh, true);
  assert.equal(bug.lastChild.textContent, "Breaking");
  assert.equal(root.label, "Breaking news");
  paintTickerTimes(root, now + 2 * 3600000);
  assert.equal(bug.fresh, false);
  assert.equal(bug.lastChild.textContent, "Latest");
  assert.equal(root.label, "Latest reports");
  paintTickerTimes(root, now + 48 * 3600000);
  assert.match(t.textContent, /Dec 2.*ET/);
  assert.doesNotMatch(t.textContent, /ago/);
  assert.match(t.title, /2026/);
  paintTickerTimes(root, now - 20 * 60000);
  assert.equal(bug.fresh, false);
  assert.doesNotMatch(t.textContent, /ago/);
});
