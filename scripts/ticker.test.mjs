import test from "node:test";
import assert from "node:assert/strict";
import { tickerItems, tickerFresh, tickerTag, tickerItemHtml, renderTicker, TICKER_COUNT } from "../assets/render.js";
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
