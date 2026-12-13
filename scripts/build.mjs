// Build: validates data/*.json and regenerates index.html, feed.xml and sitemap.xml.
// Usage: node scripts/build.mjs   (no dependencies; Node 18+)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import * as R from "../assets/render.js";
import { validateMapFields, mapStories } from "../assets/map-model.js";
import * as P from "./pages.mjs";
import { validateCases } from "./cases.mjs";
import * as G from "./growth.mjs";
import { homepageMapHtml, buildMapDocument, writeMapData } from "./map.mjs";

const SITE = "https://aiattacknews.com";
const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(root + p, "utf8");
const json = (p) => JSON.parse(read(p));

const threat = json("data/threat.json");
const news = json("data/news.json");
const status = existsSync(root + "data/status.json") ? json("data/status.json") : {};
const inc = json("data/incidents.json");
const casesData = json("data/cases.json");

// ---------- validation ----------
const errors = [];
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
const isUrl = (u) => /^https:\/\/[^\s]+$/.test(u || "") || /^\/news\/[a-z0-9-]+\.html$/.test(u || "");
if (!R.LEVELS.includes(threat.level)) errors.push("threat.level invalid");
if (isNaN(new Date(threat.updated))) errors.push("threat.updated invalid");
if (threat.reviewedAt && isNaN(new Date(threat.reviewedAt))) errors.push("threat.reviewedAt invalid");
for (const k of ["checkedAt", "reviewedAt"]) if (status[k] && isNaN(new Date(status[k]))) errors.push("status." + k + " invalid");
for (const r of threat.reasons || []) if (!isUrl(r.source?.url)) errors.push("threat reason without source: " + r.text);
const ids = new Set();
for (const i of inc.incidents) {
  const w = (m) => errors.push("incident " + i.id + ": " + m);
  if (ids.has(i.id)) w("duplicate id"); ids.add(i.id);
  if (!isDate(i.date)) w("bad date");
  if (!i.title || !i.summary) w("missing title/summary");
  if (!R.TYPES[i.type]) w("unknown type " + i.type);
  if (!R.AILINK[i.aiLink]) w("unknown aiLink " + i.aiLink);
  if (i.severity && !R.SEVERITY[i.severity]) w("bad severity");
  if (!i.sources?.length) w("no sources");
  for (const s of i.sources || []) if (!isUrl(s.url)) w("bad source url " + s.url);
  if (i.story && !existsSync(root + i.story.slice(1))) w("story page missing " + i.story);
  if (i.location && (typeof i.location.lon !== "number" || typeof i.location.lat !== "number")) w("bad location");
  for (const msg of validateMapFields(i, "incident")) w(msg);
}
const nids = new Set();
for (const n of news.items) {
  const w = (m) => errors.push("news " + n.id + ": " + m);
  if (nids.has(n.id)) w("duplicate id"); nids.add(n.id);
  if (!isDate(n.date)) w("bad date");
  if (!isUrl(n.url)) w("bad url");
  if (n.internal && !existsSync(root + n.url.slice(1))) w("page missing");
  if (!n.sources?.length) w("no sources");
  for (const s of n.sources || []) if (!/^https:\/\//.test(s.url)) w("bad source url " + s.url);
  if (n.aiLink && !R.AILINK[n.aiLink]) w("unknown aiLink");
  if (n.incident && !ids.has(n.incident)) w("unknown incident " + n.incident);
  if (n.developing !== undefined && n.developing !== true) w("developing must be true when present");
  if (n.developing && n.sources?.length !== 1) w("a Developing story must cite exactly one source");
  if (n.developing && n.upgradedAt) w("a story cannot be Developing and upgraded at once");
  if (n.upgradedAt && isNaN(new Date(n.upgradedAt))) w("bad upgradedAt");
  for (const msg of validateMapFields(n, "news")) w(msg);
}
for (const m of validateCases(casesData.cases, { incidentIds: ids, exists: (p) => existsSync(root + p) })) errors.push(m);
if (!news.items.some((n) => n.id === threat.lead)) errors.push("threat.lead not in news");
if (errors.length) { console.error("Data errors:\n- " + errors.join("\n- ")); process.exit(1); }

// ---------- homepage ----------
const updated = [threat.updated, news.updated, inc.updated].sort((a, b) => new Date(b) - new Date(a))[0];
// Header pill: the last check (collector or publish run), never earlier than the newest story.
const checked = [status.checkedAt, updated].filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0];
const mapItems = mapStories(news.items, inc.incidents);
writeMapData(root, mapItems, updated);
const assetVersion = createHash("sha1").update(read("assets/app.css") + read("assets/app.js") + read("assets/render.js") + read("assets/ticker.css") + read("assets/ticker.js") + read("assets/map.css") + read("assets/map.js") + read("assets/map-model.js")).update(readFileSync(root + "assets/map-earth.png")).digest("hex").slice(0, 8);
const earthUrl = "/assets/map-earth.png?v=" + assetVersion;
const tickerHtml = R.renderTicker(news.items);
// ---------- articles, trust pages, news sitemap ----------
const site = existsSync(root + "data/site.json") ? json("data/site.json") : {};
const pageErrors = [];
const devCfg = { expiryHours: 48, ...(site.developing || {}) };
const touched = P.upkeepArticles({ root, SITE, R, news, inc, errors: pageErrors, tickerHtml, assetVersion, expiryHours: devCfg.expiryHours });
if (pageErrors.length) { console.error("Page errors:\n- " + pageErrors.join("\n- ")); process.exit(1); }
const trust = P.buildTrustPages({ root, SITE, R, threat, news, inc, updated, tickerHtml, assetVersion });
const casesPage = P.buildCasesPage({ root, SITE, cases: casesData.cases, updated: casesData.updated, tickerHtml, assetVersion });
const newsCount = P.newsSitemap({ root, SITE, news });

const levelLabel = threat.level[0].toUpperCase() + threat.level.slice(1);
const items = R.withIncidentFacts(news.items, inc.incidents);
const lead = R.selectLead(items) || items[0];
const s = R.stats(inc.incidents, inc.updated);
const typeCounts = {}, aiCounts = {};
inc.incidents.forEach((i) => { typeCounts[i.type] = (typeCounts[i.type] || 0) + 1; aiCounts[i.aiLink] = (aiCounts[i.aiLink] || 0) + 1; });
const opt = (v, l, n) => '<option value="' + v + '">' + R.esc(l) + " (" + n + ")</option>";
const typeOptions = Object.keys(R.TYPES).filter((k) => typeCounts[k]).map((k) => opt(k, R.TYPES[k], typeCounts[k])).join("");
const aiOptions = Object.keys(R.AILINK).filter((k) => aiCounts[k]).map((k) => opt(k, R.AILINK[k].label, aiCounts[k])).join("");
const absUrl = (u) => (u.startsWith("/") ? SITE + u : u);
const jsonld = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": SITE + "/#site", name: "AI Attack News", url: SITE + "/", inLanguage: "en" },
    { "@type": "NewsMediaOrganization", "@id": SITE + "/#org", name: "AI Attack News", url: SITE + "/", email: "contact@aiattacknews.com", logo: SITE + "/icons/icon-512.png", publishingPrinciples: SITE + "/methodology.html", verificationFactCheckingPolicy: SITE + "/methodology.html", correctionsPolicy: SITE + "/corrections.html", actionableFeedbackPolicy: SITE + "/corrections.html", ethicsPolicy: SITE + "/about.html" },
    { "@type": "ItemList", name: "Latest AI attack reports", itemListElement: R.sortNews(news.items).slice(0, 10).map((n, k) => ({ "@type": "ListItem", position: k + 1, url: absUrl(n.url), name: n.title })) },
    { "@type": "Dataset", name: "AI Attack News incident database", description: "Sourced records of cyberattacks involving AI agents or AI tools, plus major disruptions listed for context.", url: SITE + "/#tracker", distribution: { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: SITE + "/data/incidents.json" }, dateModified: updated, creator: { "@id": SITE + "/#org" } },
    { "@type": "WebPage", name: "AI Attack Map", url: SITE + "/map.html", description: "AI-related attacks reported in AI Attack News stories, plotted on a globe. Not live telemetry.", isPartOf: { "@id": SITE + "/#site" } }
  ]
};
const ogDesc = threat.headline + ". " + s.week + " AI-linked incidents in the last 7 days. Every item sourced.";
const ogVersion = createHash("sha1").update(threat.level + threat.headline + threat.updated).digest("hex").slice(0, 8);
const scale = R.renderScale(threat);
const gsv = (site.googleSiteVerification || "").trim();
if (gsv && !/^[A-Za-z0-9_-]{20,100}$/.test(gsv)) { console.error("data/site.json googleSiteVerification looks wrong"); process.exit(1); }
const vals = {
  robots: '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">',
  verification: gsv ? `<meta name="google-site-verification" content="${gsv}">` : "",
  followBtn: G.followButton(), followLg: G.followButton("follow-lg"),
  trustLinks: P.TRUST.map((p) => `<a href="/${p.slug}.html">${p.nav}</a>`).join(""),
  levelLabel, ogDesc: R.esc(ogDesc), headline: R.esc(threat.headline), ogVersion, assetVersion,
  jsonld: JSON.stringify(jsonld).replace(/</g, "\\u003c"),
  checkedIso: checked, checkedShort: R.fmtShort(checked), checkedTitle: R.esc("Last checked " + R.fmtStamp(checked) + ". Newest report: " + R.fmtStamp(updated) + "."),
  ticker: tickerHtml, attackMap: homepageMapHtml({ stories: mapItems, incidents: inc.incidents, earthUrl, updated }), lead: R.renderLead(lead), previous: R.renderPrevious(items, lead && lead.id), threat: R.renderThreat(threat), stats: R.renderStats(s),
  feed: R.renderFeed(items, "all", 12, lead && lead.id),
  count: R.countLabel(inc.incidents.length, inc.incidents.length), typeOptions, aiOptions,
  db: R.renderDb(inc.incidents.slice().sort((a, b) => b.date.localeCompare(a.date))), scale
};
let html = read("src/index.html").replace(/<!--@(\w+)-->/g, (m, k) => {
  if (!(k in vals)) throw new Error("No value for " + k);
  return vals[k];
});
// The "Show more" button starts hidden when everything already fits.
if (items.filter((n) => !lead || n.id !== lead.id).length <= 12) html = html.replace('id="feedMore"', 'id="feedMore" hidden');
writeFileSync(root + "index.html", html);

// ---------- RSS ----------
const rfc822 = (iso) => new Date(iso + "T12:00:00Z").toUTCString();
const x = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const rssItems = news.items.slice(0, 40).map((n) => {
  const label = (n.developing ? R.DEV_LABEL + "; " : "") + R.AILINK[n.aiLink || "none"].label;
  const srcs = n.sources.map((s) => s.name).join(", ");
  return `  <item>
    <title>${x(n.title)}</title>
    <link>${x(absUrl(n.url))}</link>
    <guid isPermaLink="false">aiattacknews:${x(n.id)}:${x(n.updated || n.date)}</guid>
    <pubDate>${rfc822(n.date)}</pubDate>
    <category>${x(n.section || "")}</category>
    <description>${x(n.summary + " [" + label + "] Sources: " + srcs + ".")}</description>
  </item>`;
}).join("\n");
writeFileSync(root + "feed.xml", `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>AI Attack News</title>
  <link>${SITE}/</link>
  <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
  <description>Sourced reporting on cyberattacks that use AI agents and AI tools.</description>
  <language>en</language>
  <lastBuildDate>${new Date(updated).toUTCString()}</lastBuildDate>
${rssItems}
</channel>
</rss>
`);

// ---------- sitemap ----------
const mapPage = buildMapDocument({ SITE, stories: mapItems, incidents: inc.incidents, updated, earthUrl, tickerHtml, assetVersion, levelLabel });
writeFileSync(root + "map.html", mapPage);
const pages = news.items.filter((n) => n.internal).map((n) => [SITE + n.url, n.updated || n.date]);
const sm = [[SITE + "/", updated], [SITE + "/map.html", updated], [casesPage.url, casesPage.lastmod], ...pages, ...trust.urls].map(([u, d]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod></url>`).join("\n");
writeFileSync(root + "sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sm}
</urlset>
`);
writeFileSync(root + "robots.txt", `User-agent: *
Allow: /
Disallow: /src/
Disallow: /scripts/

Sitemap: ${SITE}/sitemap.xml
Sitemap: ${SITE}/news-sitemap.xml
`);
console.log(`Pages: ${touched} articles updated, ${P.TRUST.length} trust pages, ${trust.corrections} corrections logged, ${casesPage.count} confirmed cases, ${newsCount} in news sitemap`);
console.log(`Built: ${inc.incidents.length} incidents, ${news.items.length} news items, ${mapItems.length} on the AI Attack Map, level ${levelLabel}, updated ${R.fmtStamp(updated)}`);
