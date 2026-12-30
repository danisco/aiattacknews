// Trust pages, article head/footer upkeep and the news sitemap.
// Called from scripts/build.mjs; no dependencies.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { archiveHtml, readNext } from "./archive.mjs";
import { BASIS, AIKIND } from "./cases.mjs";
import * as G from "./growth.mjs";
import { articleDates, syncPublicationByline } from "./publication-dates.mjs";

export const TRUST = [
  { slug:"archive", title:"AI cyberattack news archive by topic", nav:"Archive", description:"Browse dated reports on AI agents, government responses, cyber defense, software supply chains and data breaches, with evidence labels for each story." },
  { slug: "about", title: "About AI Attack News", nav: "About", description: "Who publishes AI Attack News, what we cover and how to reach us." },
  { slug: "methodology", title: "How we work", nav: "How we work", description: "Our sourcing rules, AI-link labels, threat level scale and how we use automation and AI." },
  { slug: "corrections", title: "Corrections", nav: "Corrections", description: "Our corrections policy and a log of every correction we have published." },
  { slug: "privacy", title: "Privacy", nav: "Privacy", description: "What data AI Attack News collects when you visit or contact us, and what it does not." }
];
const SIZES = { "16x9": [1200, 675], "4x3": [1200, 900], "1x1": [1200, 1200] };
export const NAV = G.NAV;

export function tickerAssets(tickerHtml = "", assetVersion = "") {
  const v = assetVersion ? `?v=${assetVersion}` : "";
  return {
    css: `<link rel="stylesheet" href="/assets/ticker.css${v}">`,
    js: `<script type="module" src="/assets/ticker.js${v}"></script>`,
    bar: `<!--ticker--><div class="ticker" id="ticker" role="region" aria-label="Latest reports"><div class="tick-in" id="tickerBody">${tickerHtml || ""}</div></div><!--/ticker-->`
  };
}

export function injectTicker(h, tickerHtml, assetVersion) {
  const t = tickerAssets(tickerHtml, assetVersion);
  if (h.includes("/assets/ticker.css")) h = h.replace(/<link rel="stylesheet" href="\/assets\/ticker\.css[^"]*">/, t.css);
  else h = h.replace(/<\/head>/, t.css + "</head>");
  if (h.includes("/assets/ticker.js")) h = h.replace(/<script type="module" src="\/assets\/ticker\.js[^"]*"><\/script>/, t.js);
  else h = h.replace(/<\/body>/, t.js + "</body>");
  if (h.includes("<!--ticker-->")) h = h.replace(/<!--ticker-->[\s\S]*?<!--\/ticker-->/, t.bar);
  else h = h.replace(/<body([^>]*)>/, "<body$1>" + t.bar);
  return h;
}

const ROBOTS = '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">';

export const footerHtml = () =>
  '<!--foot--><footer class="site-foot"><nav aria-label="About AI Attack News">' +
  '<a href="/cases.html">Confirmed cases</a>' + TRUST.map((p) => `<a href="/${p.slug}.html">${p.nav}</a>`).join("") +
  '<a href="/#newsletter">Newsletter</a><a href="mailto:contact@aiattacknews.com">Contact</a><a href="/feed.xml">RSS</a>' + `<a href="${G.X_PROFILE}" rel="noopener">@${G.X_HANDLE} on X</a></nav>` +
  "<p>AI Attack News · Independent reporting on AI-enabled cyberattacks. Every item links to its original source.</p></footer><!--/foot-->";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtLong = (iso) => new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function storyImages(SITE, slug) {
  return Object.keys(SIZES).map((k) => ({ k, url: `${SITE}/og/news/${slug}-${k}.jpg`, file: `og/news/${slug}-${k}.jpg`, w: SIZES[k][0], h: SIZES[k][1] }));
}

// ---------- articles: robots, per-story images, JSON-LD image, shared footer ----------
// Developing lane banner (or the "upgraded" line once a second source confirmed the story). Rebuilt from data on every build.
export function devBlock(n, { R, now = new Date(), expiryHours = 48 } = {}) {
  if (n.developing) {
    const since = n.publishedAt;
    const overdue = since && (now - Date.parse(since)) >= expiryHours * 3600000;
    return '<!--dev--><div class="dev-banner" role="note" aria-label="Developing story"><p class="dev-tag"><span class="dev-dot" aria-hidden="true"></span>Developing</p>' +
      `<p>${esc(R.DEV_LABEL)}. This report rests on a single first-hand source${since ? `, published ${esc(R.fmtStamp(since))}` : ""}. We will update it when a second, independent source confirms it.</p>` +
      (overdue ? `<p class="dev-flag">Still unconfirmed after ${expiryHours} hours. Flagged for editor review.</p>` : "") + "</div><!--/dev-->";
  }
  if (n.upgradedAt) {
    return `<!--dev--><p class="dev-upgraded"><strong>Update, ${esc(R.fmtStamp(n.upgradedAt))}: no longer Developing.</strong> ${esc(n.upgradeNote || "A second, independent source has confirmed this report.")}</p><!--/dev-->`;
  }
  return "";
}

export function upkeepArticles({ root, SITE, R, news, inc, errors, tickerHtml = "", assetVersion = "", now = new Date(), expiryHours = 48, articleLastmods = new Map() }) {
  const incById = Object.fromEntries(inc.incidents.map((i) => [i.id, i]));
  let changed = 0;
  for (const n of news.items.filter((x) => x.internal)) {
    const file = root + n.url.slice(1);
    const slug = n.url.split("/").pop().replace(/\.html$/, "");
    const imgs = storyImages(SITE, slug);
    for (const im of imgs) if (!existsSync(root + im.file)) errors.push(`story image missing ${im.file} (run: python3 scripts/og.py stories)`);
    let h = readFileSync(file, "utf8");
    const before = h;
    const main = imgs[0];
    const loc = incById[n.incident]?.location?.label;
    const alt = `World map${loc ? " marking " + loc : ""}. ${n.section || ""}. ${n.newsOnly ? "Context" : R.AILINK[n.aiLink || "none"].label}.`.replace(/\s+/g, " ");
    // icon (stops the /favicon.ico guess) and robots
    if (!h.includes('rel="icon"')) h = h.replace(/(<link rel="stylesheet" href="\/news\/article.css">)/, '<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">$1');
    h = h.replace(/<meta name="robots"[^>]*>/, "");
    h = h.replace(/(<link rel="canonical"[^>]*>)/, `$1${ROBOTS}`);
    // og / twitter image
    h = h.replace(/<meta property="og:image(?::[a-z]+)?" content="[^"]*">/g, "");
    h = h.replace(/<meta name="twitter:image(?::alt)?" content="[^"]*">/g, "");
    const og = `<meta property="og:image" content="${main.url}"><meta property="og:image:width" content="${main.w}"><meta property="og:image:height" content="${main.h}"><meta property="og:image:alt" content="${esc(alt)}">`;
    h = h.replace(/(<meta property="og:site_name"[^>]*>)/, `$1${og}`);
    h = h.replace(/(<meta name="twitter:description"[^>]*>)/, `$1<meta name="twitter:image" content="${main.url}"><meta name="twitter:image:alt" content="${esc(alt)}">`);
    // JSON-LD and visible byline use identical real publication times.
    let dates = null;
    const visibleModified = [...h.matchAll(/Updated <time datetime="([^"]+)">/g)].map((m) => m[1]);
    h = h.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (m, body) => {
      const d = JSON.parse(body);
      d.image = imgs.map((i) => i.url);
      d.isAccessibleForFree = true;
      dates = articleDates(n, [d.dateModified], visibleModified);
      if (dates) {
        d.datePublished = dates.published;
        d.dateModified = dates.modified;
        articleLastmods.set(n.url, dates.modified);
      }
      d.publisher = { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png", width: 512, height: 512 } };
      if (!d.dateModified && n.updated && n.updated !== n.date) d.dateModified = n.updated;
      if (n.developing) d.creativeWorkStatus = "Developing"; else delete d.creativeWorkStatus;
      if (n.developing || n.upgradedAt) d.citation = n.sources.map((s) => s.url);
      if (!dates && n.upgradedAt) d.dateModified = n.upgradedAt;
      return '<script type="application/ld+json">' + JSON.stringify(d).replace(/</g, "\\u003c") + "</script>";
    });
    // visible story image under the byline (same file as og:image; fixed size, no layout shift)
    h = h.replace(/<!--hero-->[\s\S]*?<!--\/hero-->/, "");
    const hero = `<!--hero--><figure class="hero"><img src="/og/news/${slug}-16x9.jpg" width="1200" height="675" alt="${esc(alt)}" decoding="async" fetchpriority="high"></figure><!--/hero-->`;
    h = h.replace(/(<p class="meta">[\s\S]*?<\/p>)/, `$1${hero}`);
    if (!h.includes("<!--hero-->")) errors.push("could not place story image in " + n.url);
    // Developing banner / upgrade line, and the source list for stories that went through the lane
    h = h.replace(/<!--dev-->[\s\S]*?<!--\/dev-->/, "");
    const dev = devBlock(n, { R, now, expiryHours });
    if (dev) h = h.replace("<!--hero-->", dev + "<!--hero-->");
    if (n.developing || n.upgradedAt) {
      h = h.replace(/<aside>Sources · [\s\S]*?<\/aside>/, "<aside>Sources · " + n.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(" · ") + "</aside>");
      if (!dates) h = h.replace(/Updated <time datetime="[^"]*">[^<]*<\/time>/, `Updated <time datetime="${esc(n.upgradedAt || n.updated || n.date)}">${esc(fmtLong(n.updated || n.date))}</time>`);
    }
    h = syncPublicationByline(h, dates);
    // growth: header with Follow, share row, "What to do", end-of-story follow call to action
    const pageUrl = `${SITE}/news/${slug}.html`;
    h = h.replace(/<header[\s\S]*?<\/header>/, G.headerHtml());
    h = h.replace(/<meta name="twitter:site"[^>]*>/g, "");
    h = h.replace(/(<meta name="twitter:card"[^>]*>)/, `$1${G.twitterSite}`);
    h = h.replace(/<!--share-top-->[\s\S]*?<!--\/share-top-->/, "");
    h = h.replace(/<!--(dev|hero)-->/, (m) => G.topShare({ url: pageUrl, title: n.title }) + m);
    if (!/data-wtd="editor"/.test(h)) {
      h = h.replace(/<!--wtd-->[\s\S]*?<!--\/wtd-->/, "");
      const wtd = G.wtdBlock(G.deriveWhatToDo(h), "derived");
      if (wtd) h = /<p class="meta">Prepared by/.test(h) ? h.replace(/(<p class="meta">Prepared by)/, wtd + "$1") : h.replace(/(<aside>Sources)/, wtd + "$1");
    }
    h = h.replace(/<!--cta-->[\s\S]*?<!--\/cta-->/, "");
    h = h.replace(/<\/article>/, G.ctaBlock({ url: pageUrl, title: n.title }) + "</article>");
    for (const miss of G.socialMetaMissing(h)) errors.push(`social card tag missing in ${n.url}: ${miss}`);
    if (!h.includes("<!--share-top-->") || !h.includes("<!--cta-->")) errors.push("could not place share buttons in " + n.url);
    h = h.replace(/<!--topic-links-->[\s\S]*?<!--\/topic-links-->/g, "");
    const mainBody = h.split("</header>").pop().split("</main>")[0];
    h = h.replace("</main>", () => readNext(n, news.items, mainBody) + "</main>");
    // footer
    h = h.replace(/<!--foot-->[\s\S]*?<!--\/foot-->/, "");
    h = h.replace(/<\/main>/, "</main>" + footerHtml());
    if (!h.includes("<!--foot-->")) errors.push("could not place footer in " + n.url);
    if (!h.includes('property="og:image"')) errors.push("could not place og:image in " + n.url);
    h = injectTicker(h, tickerHtml, assetVersion);
    if (!h.includes("<!--ticker-->") || !h.includes("/assets/ticker.css") || !h.includes("/assets/ticker.js")) errors.push("could not place ticker in " + n.url);
    if (h.includes("<!--foot-->") && h.includes("<!--ticker-->") && h !== before) { writeFileSync(file, h); changed++; }
  }
  return changed;
}

// ---------- corrections log (from article text and incident notes) ----------
export function collectCorrections({ root, news, inc }) {
  const out = [];
  for (const n of news.items.filter((x) => x.internal)) {
    const h = readFileSync(root + n.url.slice(1), "utf8");
    for (const m of h.matchAll(/<p><strong>((?:Source )?Correction,[^<]*?)\.?<\/strong>\s*([\s\S]*?)<\/p>/g)) {
      out.push({ when: m[1].replace(/^(Source )?Correction,\s*/, ""), kind: m[1].startsWith("Source") ? "Source correction" : "Correction", text: m[2].replace(/<[^>]+>/g, "").trim(), title: n.title, url: n.url });
    }
  }
  for (const i of inc.incidents) for (const note of i.notes || []) {
    const m = /^((?:Source )?correction),\s*([^:.]+)[:.]\s*(.*)$/i.exec(note);
    if (m) out.push({ when: m[2], kind: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(), text: m[3].charAt(0).toUpperCase() + m[3].slice(1), title: i.title, url: i.story || "/#tracker" });
  }
  return out;
}

// ---------- trust pages ----------
export function buildTrustPages({ root, SITE, R, threat, news, inc, updated, tickerHtml = "", assetVersion = "" }) {
  const corrections = collectCorrections({ root, news, inc });
  const labels = Object.entries(R.AILINK).map(([k, a]) => `<tr><th scope="row">${esc(a.short)}</th><td>${esc(a.label)}</td><td>${esc(LABEL_HELP[k] || "")}</td></tr>`).join("");
  const scale = (threat.scale || []).map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(s.text)}</td></tr>`).join("");
  const corrList = corrections.length
    ? "<ul class=\"log\">" + corrections.map((c) => `<li><p><strong>${esc(c.kind)}, ${esc(c.when)}.</strong> ${esc(c.text)}</p><p class="meta">In: <a href="${esc(c.url)}">${esc(c.title)}</a></p></li>`).join("") + "</ul>"
    : "";
  const vars = { archive: archiveHtml(news.items), labels, scale, corrList, correctionCount: String(corrections.length) };
  const urls = [];
  for (const p of TRUST) {
    let body = readFileSync(root + `src/pages/${p.slug}.html`, "utf8").replace(/<!--@(\w+)-->/g, (m, k) => {
      if (!(k in vars)) throw new Error("No value for " + k + " in " + p.slug);
      return vars[k];
    });
    const lastmod = p.slug === "archive" ? news.updated : (/<!--updated:(\d{4}-\d{2}-\d{2})-->/.exec(body) || [])[1] || updated.slice(0, 10);
    const url = `${SITE}/${p.slug}.html`;
    const ld = { "@context": "https://schema.org", "@type": p.slug === "about" ? "AboutPage" : p.slug === "archive" ? "CollectionPage" : "WebPage", name: p.title, url, description: p.description, dateModified: p.slug === "corrections" ? updated : lastmod, isPartOf: { "@type": "WebSite", name: "AI Attack News", url: SITE + "/" }, publisher: { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", email: "contact@aiattacknews.com" } };
    const tick = tickerAssets(tickerHtml, assetVersion);
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)} | AI Attack News</title><meta name="description" content="${esc(p.description)}"><link rel="canonical" href="${url}">${ROBOTS}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="AI Attack News"><meta property="og:image" content="${SITE}/og/home.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@${G.X_HANDLE}"><meta name="twitter:title" content="${esc(p.title)}"><meta name="twitter:description" content="${esc(p.description)}"><meta name="twitter:image" content="${SITE}/og/home.png">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/news/article.css">${tick.css}<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script><script defer src="/_vercel/insights/script.js"></script>
</head>
<body>${tick.bar}${G.headerHtml()}<main><article class="page">${body}</article></main>${footerHtml()}${tick.js}</body></html>
`;
    writeFileSync(root + p.slug + ".html", html);
    urls.push([url, p.slug === "corrections" ? updated : lastmod]);
  }
  return { urls, corrections: corrections.length };
}

const LABEL_HELP = {
  confirmed: "An official body, the victim or the attacker's own records confirm that AI agents or AI tools were used.",
  claimed: "The affected organization says AI was used, without independent confirmation yet.",
  reported: "A credible security researcher or vendor reports AI use, with evidence we can cite.",
  suspected: "Authorities or experts suspect an AI role, but it has not been confirmed. Treat as unconfirmed.",
  unverified: "AI involvement has been mentioned but we could not verify it. Treat as unconfirmed.",
  contested: "Parts of the account, including the AI role, are disputed by credible sources.",
  experimental: "A demonstration or research result with no confirmed real-world victim.",
  none: "Listed for context, such as a major outage or breach, with no AI link established."
};

// ---------- news sitemap (articles first published in the last 48 hours) ----------
export function newsSitemap({ root, SITE, news, now = new Date() }) {
  const x = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // Keep a strict rolling 48-hour window when a publication timestamp exists.
  const recent = news.items.filter((n) => {
    if (!n.internal) return false;
    const published = Date.parse(n.publishedAt || n.date + "T00:00:00Z");
    return now >= published && now - published < 2 * 86400000;
  });
  const body = recent.map((n) => `  <url>
    <loc>${SITE}${n.url}</loc>
    <news:news>
      <news:publication><news:name>AI Attack News</news:name><news:language>en</news:language></news:publication>
      <news:publication_date>${x(n.publishedAt || n.date)}</news:publication_date>
      <news:title>${x(n.title)}</news:title>
    </news:news>
  </url>`).join("\n");
  writeFileSync(root + "news-sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${body}
</urlset>
`);
  return recent.length;
}

// ---------- /cases.html: confirmed AI-assisted cyberattacks, rendered from data/cases.json ----------
const CASES_CSS = `#statistics{scroll-margin-top:56px}.cases ul.case-types{list-style:none;margin:16px 0;padding:0}
.cases .case-types li{display:grid;grid-template-columns:minmax(130px,35%) 1fr 32px;align-items:center;gap:12px;margin:10px 0;font-size:.92rem;line-height:1.3}
.case-types .bar,.case-types .bar span{display:block;background:var(--line2);height:9px;border-radius:6px}.case-types .bar span{background:var(--acc)}
.case-types strong{text-align:right;font-family:var(--mono)}
main.cases{max-width:960px}.cases .stats{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:.9rem;color:var(--tx2);margin:6px 0 18px}.cases .stats strong{color:var(--tx)}
.std{background:var(--bg2);border:1px solid var(--line2);border-radius:10px;padding:4px 18px 8px;margin:18px 0}.std h2{margin-top:14px}.std ul{padding-left:20px;margin:6px 0 10px}
.tools{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:26px 0 10px;flex-wrap:wrap}.tools h2{margin:0}.tools button{font:inherit;font-size:.87rem;border:1px solid var(--line2);background:var(--bg3);color:var(--tx);border-radius:999px;padding:8px 14px;cursor:pointer}.tools button:hover{border-color:var(--acc)}
#caseList{display:flex;flex-direction:column;gap:14px}#caseList.rev{flex-direction:column-reverse}
.case{background:var(--bg2);border:1px solid var(--line2);border-radius:10px;padding:14px 18px 12px;scroll-margin-top:54px}.case:target{border-color:var(--acc);box-shadow:0 0 0 2px rgba(255,91,31,.25)}
.case-top{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;font-size:.8rem}.case-top time{font-weight:650;color:var(--tx);margin-right:4px}
.tag{border-radius:999px;padding:2px 10px;background:var(--bg3);border:1px solid var(--line2);color:var(--tx2);white-space:nowrap}.tag.b{background:rgba(255,91,31,.12);border-color:rgba(255,91,31,.35);color:var(--acc2)}
.case h3{font-size:1.14rem;line-height:1.3;margin:8px 0 6px}.case h3 a{color:var(--tx);text-decoration:none}.case h3 a:hover{text-decoration:underline}.case p{margin:6px 0 10px}
.case dl{margin:8px 0;display:grid;grid-template-columns:1fr;gap:0}.case dt{font-size:.75rem;text-transform:uppercase;letter-spacing:.04em;color:var(--tx3);margin-top:8px}.case dd{margin:1px 0 0;font-size:.95rem}
.case .src{font-size:.88rem;margin:10px 0 2px;color:var(--tx2)}.case .src a{margin-right:2px}
@media(min-width:720px){.case dl{grid-template-columns:150px 1fr;column-gap:16px}.case dt{margin-top:6px;padding-top:2px}.case dd{margin-top:5px}}`;

export function buildCasesPage({ root, SITE, cases, updated, tickerHtml = "", assetVersion = "" }) {
  const list = cases.slice().sort((a, b) => b.date.localeCompare(a.date) || b.confirmedOn.localeCompare(a.confirmedOn));
  const url = `${SITE}/cases.html`;
  const pageDate = [updated.slice(0,10), "2026-12-24"].sort().at(-1); // added role breakdown
  const title = "Confirmed AI cyberattacks";
  const kinds = {agent:"AI agents", assisted:"AI assistance", impersonation:"Voice or video impersonation", malware:"AI in malware"};
  const roleCounts = Object.entries(kinds).map(([key,label]) => {
    const matches = list.filter(c => c.aiKind===key);
    return matches.length ? `<li><a href="#${esc(matches[0].id)}">${label}</a><span class="bar"><span style="width:${100*matches.length/list.length}%"></span></span><strong>${matches.length}</strong></li>` : "";
  }).join("");
  const description = `${list.length} real cyberattacks where a government, the victim or a vendor with first-hand evidence says AI was used. Dated, sourced and updated as new cases are confirmed.`;
  const timeOf = (c) => { const iso = c.date; return `<time datetime="${esc(iso)}">${esc(c.dateLabel)}</time>`; };
  const card = (c) => {
    const srcs = c.sources.map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.label)}</a>`).join(" · ");
    const rep = c.story ? ` · <a href="${esc(c.story)}">Our report</a>` : "";
    return `<article class="case" id="${esc(c.id)}">
<div class="case-top">${timeOf(c)}<span class="tag">${esc(AIKIND[c.aiKind])}</span><span class="tag b">${esc(BASIS[c.basis])}</span></div>
<h3><a href="#${esc(c.id)}">${esc(c.title)}</a></h3>
<p>${esc(c.summary)}</p>
<dl><dt>Attacker</dt><dd>${esc(c.attacker)}</dd><dt>Target</dt><dd>${esc(c.victim)}</dd><dt>How AI was used</dt><dd>${esc(c.aiUse)}</dd><dt>Confirmed by</dt><dd>${esc(c.basisText)} <span class="meta">(${esc(fmtLong(c.confirmedOn))})</span></dd><dt>Not established</dt><dd>${esc(c.caveat)}</dd></dl>
<p class="src">Sources: ${srcs}${rep}</p>
</article>`;
  };
  const counts = Object.keys(BASIS).map((k) => [k, list.filter((c) => c.basis === k).length]).filter(([, n]) => n);
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "CollectionPage", name: title, url, description, dateModified: pageDate, isPartOf: { "@type": "WebSite", name: "AI Attack News", url: SITE + "/" }, publisher: { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", email: "contact@aiattacknews.com" } },
      { "@type": "ItemList", name: title, numberOfItems: list.length, itemListElement: list.map((c, k) => ({ "@type": "ListItem", position: k + 1, url: `${url}#${c.id}`, name: c.title })) },
      { "@type": "Dataset", name: "Confirmed AI-assisted cyberattacks", description, url, license: "https://creativecommons.org/licenses/by/4.0/", creator: { "@type": "Organization", name: "AI Attack News", url: SITE + "/" }, distribution: { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: SITE + "/data/cases.json" } }
    ]
  };
  const tick = tickerAssets(tickerHtml, assetVersion);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}: statistics and case timeline | AI Attack News</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${url}">${ROBOTS}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="AI Attack News"><meta property="og:image" content="${SITE}/og/home.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@${G.X_HANDLE}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${SITE}/og/home.png">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/news/article.css">${tick.css}<style>${CASES_CSS}</style><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script><script defer src="/_vercel/insights/script.js"></script>
</head>
<body>${tick.bar}${G.headerHtml()}<main class="cases"><article class="page">
<div class="topic">Case database</div>
<h1>${esc(title)}</h1>
<p class="deck">Every real attack on this list has been stated, on the record, to involve AI. Rumors, lab tests and guesses are left out. The list grows as new cases are confirmed.</p>
<p class="stats"><span><strong>${list.length}</strong> cases</span>${counts.map(([k, n]) => `<span><strong>${n}</strong> ${esc(BASIS[k].toLowerCase())}${n > 1 ? "s" : ""}`.replace(/ vendor first-hand evidences?/, " from vendors with first-hand evidence").replace(/ government statements?/, " confirmed by governments").replace(/ victim statements?/, " confirmed by victims") + "</span>").join("")}<span>Data updated ${esc(fmtLong(updated.slice(0, 10)))}</span></p>
<section id="statistics" aria-labelledby="roleH">
<h2 id="roleH">How attackers used AI</h2>
<ul class="case-types">${roleCounts}</ul>
<p class="meta">Each of the ${list.length} cases appears once under its main AI role. Select a role to jump to an example. A case may cover a campaign with many victims. These counts describe our published collection and cannot measure the worldwide attack rate.</p>
</section>
<section class="std" aria-labelledby="stdH"><h2 id="stdH">What counts as confirmed</h2>
<p>A case is listed only when all of these hold:</p>
<ul>
<li>It is a real attack or fraud with a real target, not a lab test, demo or proof of concept.</li>
<li>A government body, the victim, or the AI company or security vendor that saw it first-hand has said AI was used. An expert's guess does not count.</li>
<li>At least two reliable sources from different outlets report it, and we link to the original statement.</li>
<li>AI is the tool of the attack: it did work for the attacker, as an agent, a helper, part of the malware, or a fake voice or video. An AI service that was only the place malware was hosted does not qualify.</li>
</ul>
<p>Each entry also says what is <em>not</em> established, so you can see how firm it is. Hedged official wording stays hedged here. Leads that do not meet the bar remain in the <a href="/#tracker">main tracker</a> with their own labels. See <a href="/methodology.html">how we work</a>. Spotted a mistake? Write to <a href="mailto:contact@aiattacknews.com">contact@aiattacknews.com</a>.</p></section>
<div class="tools"><h2>Cases, <span id="orderLabel">newest first</span></h2><button type="button" id="flip" aria-controls="caseList">Show oldest first</button></div>
<div id="caseList">
${list.map(card).join("\n")}
</div>
<p class="meta">Data: <a href="/data/cases.json">cases.json</a> (free to reuse with credit). Dates show when the activity happened where known, otherwise when it was first reported. Last updated ${esc(fmtLong(updated.slice(0, 10)))}.</p>
</article></main>${footerHtml()}
<script>(function(){var b=document.getElementById("flip"),l=document.getElementById("caseList"),t=document.getElementById("orderLabel");if(!b)return;b.addEventListener("click",function(){var r=l.classList.toggle("rev");t.textContent=r?"oldest first":"newest first";b.textContent=r?"Show newest first":"Show oldest first"})})();</script>
${tick.js}</body></html>
`;
  writeFileSync(root + "cases.html", html);
  return { url, lastmod: pageDate, count: list.length };
}
