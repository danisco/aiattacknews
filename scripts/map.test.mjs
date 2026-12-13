import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderMap } from "../assets/render.js";
import {
  MAP_NOTE, RECENT_HOURS, validateMapFields, mapStories, mapSummary, spreadPoints,
  isRecent, shouldLoadGlobe, storyCardHtml, severityStyle, CONTAINMENT, LOCATION_PRECISION
} from "../assets/map-model.js";
import { homepageMapHtml, buildMapDocument, earthTexturePng, encodePng } from "./map.mjs";

const root = new URL("..", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const json = (p) => JSON.parse(read(p));

const story = (id, over = {}) => ({
  id, title: "Title " + id, date: "2026-12-11", url: "/news/" + id + ".html", ...over
});
const inc = (id, loc, over = {}) => ({ id, location: loc, ...over });

test("optional map fields are optional and only the documented values are valid", () => {
  assert.deepEqual(validateMapFields({}), []);
  assert.deepEqual(validateMapFields({ title: "No map fields" }), []);
  for (const c of CONTAINMENT) assert.deepEqual(validateMapFields({ containment: c }), []);
  for (const p of LOCATION_PRECISION) assert.deepEqual(validateMapFields({ location_precision: p }), []);
  assert.match(validateMapFields({ containment: "maybe" }, "news")[0], /containment/);
  assert.match(validateMapFields({ location_precision: "street" }, "incident")[0], /location_precision/);
  assert.match(validateMapFields({ containment: "" })[0], /containment/);
});

test("mapStories plots only records with coordinates and does not invent containment or precision", () => {
  const items = [
    story("placed", { incident: "i-placed", severity: "high" }),
    story("own-place", { incident: "i-other", location: { label: "Osaka", lon: 135.5, lat: 34.7 }, containment: "contained", location_precision: "city" }),
    story("nowhere", { incident: "i-none" }),
    story("bad", { incident: "i-bad" }),
    story("nolink")
  ];
  const incidents = [
    inc("i-placed", { label: "Maryland, US", lon: -76.5, lat: 39 }, { severity: "low" }),
    inc("i-other", { label: "Japan", lon: 138, lat: 36 }, { location_precision: "country" }),
    inc("i-none", null),
    inc("i-bad", { label: "Nope", lon: "east", lat: 10 })
  ];
  const out = mapStories(items, incidents);
  assert.deepEqual(out.map((s) => s.id).sort(), ["own-place", "placed"]);
  const placed = out.find((s) => s.id === "placed");
  assert.equal(placed.location, "Maryland, US");
  assert.equal(placed.lat, 39);
  assert.equal(placed.lng, -76.5);
  assert.equal(placed.severity, "high");
  assert.equal(placed.containment, undefined);
  assert.equal(placed.location_precision, undefined);
  const own = out.find((s) => s.id === "own-place");
  assert.equal(own.location, "Osaka");
  assert.equal(own.containment, "contained");
  assert.equal(own.location_precision, "city");
  assert.equal(mapSummary(out), "2 stories across 2 places");
});

test("a story location is used only when its coordinates are numbers", () => {
  const items = [story("a", { incident: "i", location: { label: "Somewhere", lon: null, lat: null } })];
  const incidents = [inc("i", { label: "Canada", lon: -75.7, lat: 45.4 }, { severity: "medium" })];
  const out = mapStories(items, incidents);
  assert.equal(out.length, 1);
  assert.equal(out[0].location, "Canada");
  assert.equal(out[0].severity, "medium");
});

test("coincident stories stay on the reported place and are drawn apart", () => {
  const items = [story("a", { incident: "i" }), story("b", { incident: "j" })];
  const loc = { label: "United States", lon: -98.6, lat: 39.8 };
  const out = spreadPoints(mapStories(items, [inc("i", loc), inc("j", loc)]));
  assert.equal(out[0].location, "United States");
  assert.equal(out[1].location, "United States");
  assert.ok(out[0].plotLat !== out[1].plotLat || out[0].plotLng !== out[1].plotLng);
  const alone = mapStories([story("solo", { incident: "s" })], [inc("s", loc)]);
  assert.equal(alone[0].plotLat, loc.lat);
  assert.equal(alone[0].plotLng, loc.lon);
});

test("recent means the last 72 hours, not the future and not older", () => {
  const t = Date.parse("2026-12-11T12:00:00Z");
  const s = { date: "2026-12-11" };
  assert.equal(RECENT_HOURS, 72);
  assert.equal(isRecent(s, t), true);
  assert.equal(isRecent(s, t + 72 * 3600000), true);
  assert.equal(isRecent(s, t + 72 * 3600000 + 1), false);
  assert.equal(isRecent(s, t - 60000), false);
  assert.equal(isRecent({ publishedAt: "2026-12-13T00:00:00Z" }, Date.parse("2026-12-13T01:00:00Z")), true);
});

test("the globe is not loaded without WebGL or on a phone homepage", () => {
  assert.equal(shouldLoadGlobe({ mode: "desktop", desktop: true, webgl: true }), true);
  assert.equal(shouldLoadGlobe({ mode: "desktop", desktop: false, webgl: true }), false);
  assert.equal(shouldLoadGlobe({ mode: "always", desktop: false, webgl: true }), true);
  assert.equal(shouldLoadGlobe({ mode: "always", desktop: true, webgl: false }), false);
});

test("severity sets color and size, and an unrated story still has a style", () => {
  assert.ok(severityStyle("critical").radius > severityStyle("high").radius);
  assert.ok(severityStyle("high").radius > severityStyle("low").radius);
  assert.equal(severityStyle("nope").color, severityStyle(undefined).color);
});

test("the story card shows the required fields, escapes text, and omits optional fields that were not set", () => {
  const html = storyCardHtml({
    id: "x", title: 'A <b>title</b> & "quote"', date: "2026-12-11", url: "/news/x.html",
    severity: "high", location: "Maryland, US", containment: "ongoing", location_precision: "region"
  });
  assert.match(html, /A &lt;b&gt;title&lt;\/b&gt; &amp; &quot;quote&quot;/);
  assert.match(html, /href="\/news\/x\.html"/);
  assert.match(html, /Dec 11, 2026/);
  assert.match(html, />High</);
  assert.match(html, /Maryland, US/);
  assert.match(html, /Ongoing/);
  assert.match(html, /Region/);
  assert.match(html, /Read the story/);
  const plain = storyCardHtml({ id: "y", title: "Plain", date: "2026-12-01", url: "https://example.com/a", severity: null, location: "Japan" });
  assert.match(plain, /Not rated/);
  assert.match(plain, /target="_blank" rel="noopener"/);
  assert.doesNotMatch(plain, /Containment|Location precision/);
});

test("the flat SVG map remains available and can be drawn without the place list", () => {
  const incidents = [{ location: { label: "Canada", lon: -75.7, lat: 45.4 }, aiLink: "confirmed" }];
  const full = renderMap(incidents);
  assert.match(full, /<svg class="map"/);
  assert.match(full, /Incident locations/);
  assert.match(full, /<ul class="places">/);
  assert.match(full, /Canada/);
  const poster = renderMap(incidents, { list: false, title: "AI Attack Map", titleId: "t1", descId: "d1", desc: MAP_NOTE });
  assert.match(poster, /AI Attack Map/);
  assert.match(poster, /id="t1"/);
  assert.match(poster, /not live telemetry/);
  assert.doesNotMatch(poster, /<ul class="places">/);
});

test("homepage keeps a desktop globe stage and a mobile card that does not load WebGL", () => {
  const incidents = [{ location: { label: "Canada", lon: -75.7, lat: 45.4 }, aiLink: "confirmed" }];
  const stories = mapStories([story("a", { incident: "i" })], [inc("i", incidents[0].location)]);
  const html = homepageMapHtml({ stories, incidents, earthUrl: "/assets/map-earth.png?v=abc", updated: "2026-12-13" });
  assert.match(html, /AI Attack Map/);
  assert.match(html, /Open the AI Attack Map/);
  assert.match(html, /data-amap-globe/);
  assert.match(html, /data-amap-mode="desktop"/);
  assert.match(html, /class="amap-compact"/);
  assert.match(html, /id="attack-map-data"/);
  assert.match(html, /not live telemetry/);
  assert.doesNotMatch(html, /globe\.gl/);
  const compact = html.slice(html.indexOf('class="amap-m'));
  assert.doesNotMatch(compact, /data-amap-globe/);
});

test("the map page is crawlable, named, and labeled as reporting rather than telemetry", () => {
  const incidents = [
    inc("i", { label: "Canada", lon: -75.7, lat: 45.4 }, { severity: "high", aiLink: "confirmed" }),
    inc("j", { label: "Japan", lon: 138, lat: 36 })
  ];
  const stories = mapStories([
    story("a", { incident: "i", title: 'Canada <script> says AI' }),
    story("b", { incident: "j", url: "https://example.com/ext" })
  ], incidents);
  const html = buildMapDocument({
    SITE: "https://aiattacknews.com", stories, incidents, updated: "2026-12-13T00:00:00Z",
    earthUrl: "/assets/map-earth.png?v=abc", tickerHtml: "<span>Latest headline</span>", assetVersion: "abc", levelLabel: "High"
  });
  assert.match(html, /<title>AI Attack Map \| AI Attack News<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/aiattacknews\.com\/map\.html">/);
  assert.match(html, /<meta name="description" content="[^"]+Not live telemetry\./);
  assert.match(html, /property="og:title" content="AI Attack Map"/);
  assert.match(html, /property="og:image" content="https:\/\/aiattacknews\.com\/og\/map\.png"/);
  assert.match(html, /twitter:card" content="summary_large_image"/);
  assert.match(html, /twitter:site" content="@AIAttackNews"/);
  assert.match(html, /"@type":"WebPage"/);
  assert.match(html, /"@type":"ItemList"/);
  assert.match(html, /via=AIAttackNews/);
  assert.match(html, /screen_name=AIAttackNews/);
  assert.match(html, /href="\/news\/a\.html"/);
  assert.match(html, /href="https:\/\/example\.com\/ext" target="_blank" rel="noopener"/);
  assert.match(html, /Canada &lt;script&gt; says AI/);
  assert.match(html, /<svg class="map"/);
  assert.ok(html.includes(MAP_NOTE));
  assert.match(html, /Stories on this map/);
  assert.match(html, /src="\/assets\/map\.js\?v=abc"/);
  assert.doesNotMatch(html, /globe\.gl\.min\.js/);
  assert.doesNotMatch(html, /davicarleial|\bdavi\b/i);
  const emails = html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
  assert.deepEqual([...new Set(emails.map((e) => e.toLowerCase()))], ["contact@aiattacknews.com"]);
});

test("real stories with coordinates are plotted and stories without coordinates are not", () => {
  const news = json("data/news.json");
  const incidents = json("data/incidents.json");
  const byId = Object.fromEntries(incidents.incidents.map((i) => [i.id, i]));
  const out = mapStories(news.items, incidents.incidents);
  const expected = news.items.filter((n) => {
    const loc = byId[n.incident] && byId[n.incident].location;
    return loc && typeof loc.lat === "number" && typeof loc.lon === "number";
  });
  assert.equal(out.length, expected.length);
  assert.ok(out.length > 10);
  assert.ok(out.some((s) => s.id === "maryland-state-of-emergency-ai-driven-cyber-incidents"));
  assert.ok(!out.some((s) => s.id === "posthog-attack-329-ai-provider-keys-mcp-server"));
  const places = new Set(out.map((s) => s.location));
  assert.ok(places.size >= 10);
  for (const s of out) {
    assert.equal(typeof s.plotLat, "number");
    assert.equal(typeof s.plotLng, "number");
    assert.equal(s.containment, undefined);
    assert.equal(s.location_precision, undefined);
    assert.ok(s.title && s.url);
  }
});

test("the globe texture is a PNG drawn locally and is deterministic", () => {
  const tiny = encodePng(2, 2, Buffer.from([0, 0, 0, 255, 0, 0, 0, 255, 0, 255, 255, 255]));
  assert.equal(tiny[0], 137);
  assert.equal(tiny.subarray(1, 4).toString(), "PNG");
  const a = earthTexturePng(240, 120);
  const b = earthTexturePng(240, 120);
  assert.ok(a.equals(b));
  assert.ok(a.length > 200 && a.length < 200000);
});

test("map.js lazy-loads globe.gl and keeps a WebGL and reduced-motion check", () => {
  const src = read("assets/map.js");
  assert.match(src, /shouldLoadGlobe/);
  assert.match(src, /globe\.gl\.min\.js/);
  assert.match(src, /prefers-reduced-motion/);
  assert.match(src, /webgl/);
  assert.doesNotMatch(src, /from ["']globe\.gl["']/);
  assert.doesNotMatch(src, /unpkg|earth-dark|earth-night|blue-marble/);
});
