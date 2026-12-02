// Trust pages, article head/footer upkeep and the news sitemap.
// Called from scripts/build.mjs; no dependencies.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";

export const TRUST = [
  { slug: "about", title: "About AI Attack News", nav: "About", description: "Who publishes AI Attack News, what we cover and how to reach us." },
  { slug: "methodology", title: "How we work", nav: "How we work", description: "Our sourcing rules, AI-link labels, threat level scale and how we use automation and AI." },
  { slug: "corrections", title: "Corrections", nav: "Corrections", description: "Our corrections policy and a log of every correction we have published." },
  { slug: "privacy", title: "Privacy", nav: "Privacy", description: "What data AI Attack News collects when you visit or contact us, and what it does not." }
];
const SIZES = { "16x9": [1200, 675], "4x3": [1200, 900], "1x1": [1200, 1200] };
const ROBOTS = '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">';

export const footerHtml = () =>
  '<!--foot--><footer class="site-foot"><nav aria-label="About AI Attack News">' +
  TRUST.map((p) => `<a href="/${p.slug}.html">${p.nav}</a>`).join("") +
  '<a href="mailto:contact@aiattacknews.com">Contact</a><a href="/feed.xml">RSS</a></nav>' +
  "<p>AI Attack News · Independent reporting on AI-enabled cyberattacks. Every item links to its original source.</p></footer><!--/foot-->";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fmtLong = (iso) => new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

export function storyImages(SITE, slug) {
  return Object.keys(SIZES).map((k) => ({ k, url: `${SITE}/og/news/${slug}-${k}.jpg`, file: `og/news/${slug}-${k}.jpg`, w: SIZES[k][0], h: SIZES[k][1] }));
}

// ---------- articles: robots, per-story images, JSON-LD image, shared footer ----------
export function upkeepArticles({ root, SITE, R, news, inc, errors }) {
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
    const alt = `World map${loc ? " marking " + loc : ""}. ${n.section || ""}. ${R.AILINK[n.aiLink || "none"].label}.`.replace(/\s+/g, " ");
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
    // JSON-LD
    h = h.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (m, body) => {
      const d = JSON.parse(body);
      d.image = imgs.map((i) => i.url);
      d.isAccessibleForFree = true;
      d.publisher = { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png", width: 512, height: 512 } };
      if (!d.dateModified && n.updated && n.updated !== n.date) d.dateModified = n.updated;
      return '<script type="application/ld+json">' + JSON.stringify(d).replace(/</g, "\\u003c") + "</script>";
    });
    // visible story image under the byline (same file as og:image; fixed size, no layout shift)
    h = h.replace(/<!--hero-->[\s\S]*?<!--\/hero-->/, "");
    const hero = `<!--hero--><figure class="hero"><img src="/og/news/${slug}-16x9.jpg" width="1200" height="675" alt="${esc(alt)}" decoding="async" fetchpriority="high"></figure><!--/hero-->`;
    h = h.replace(/(<p class="meta">[\s\S]*?<\/p>)/, `$1${hero}`);
    if (!h.includes("<!--hero-->")) errors.push("could not place story image in " + n.url);
    // footer
    h = h.replace(/<!--foot-->[\s\S]*?<!--\/foot-->/, "");
    h = h.replace(/<\/main><\/body>/, "</main>" + footerHtml() + "</body>");
    if (!h.includes("<!--foot-->")) errors.push("could not place footer in " + n.url);
    if (!h.includes('property="og:image"')) errors.push("could not place og:image in " + n.url);
    if (h !== before) { writeFileSync(file, h); changed++; }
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
export function buildTrustPages({ root, SITE, R, threat, news, inc, updated }) {
  const corrections = collectCorrections({ root, news, inc });
  const labels = Object.entries(R.AILINK).map(([k, a]) => `<tr><th scope="row">${esc(a.short)}</th><td>${esc(a.label)}</td><td>${esc(LABEL_HELP[k] || "")}</td></tr>`).join("");
  const scale = (threat.scale || []).map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(s.text)}</td></tr>`).join("");
  const corrList = corrections.length
    ? "<ul class=\"log\">" + corrections.map((c) => `<li><p><strong>${esc(c.kind)}, ${esc(c.when)}.</strong> ${esc(c.text)}</p><p class="meta">In: <a href="${esc(c.url)}">${esc(c.title)}</a></p></li>`).join("") + "</ul>"
    : "";
  const vars = { labels, scale, corrList, correctionCount: String(corrections.length) };
  const urls = [];
  for (const p of TRUST) {
    let body = readFileSync(root + `src/pages/${p.slug}.html`, "utf8").replace(/<!--@(\w+)-->/g, (m, k) => {
      if (!(k in vars)) throw new Error("No value for " + k + " in " + p.slug);
      return vars[k];
    });
    const lastmod = (/<!--updated:(\d{4}-\d{2}-\d{2})-->/.exec(body) || [])[1] || updated.slice(0, 10);
    const url = `${SITE}/${p.slug}.html`;
    const ld = { "@context": "https://schema.org", "@type": p.slug === "about" ? "AboutPage" : "WebPage", name: p.title, url, description: p.description, dateModified: p.slug === "corrections" ? updated : lastmod, isPartOf: { "@type": "WebSite", name: "AI Attack News", url: SITE + "/" }, publisher: { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", email: "contact@aiattacknews.com" } };
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)} | AI Attack News</title><meta name="description" content="${esc(p.description)}"><link rel="canonical" href="${url}">${ROBOTS}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.description)}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="AI Attack News"><meta property="og:image" content="${SITE}/og/home.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${SITE}/og/home.png">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/news/article.css"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script><script defer src="/_vercel/insights/script.js"></script>
</head>
<body><header><a href="/"><strong>AI Attack News</strong></a><nav aria-label="Sections"><a href="/">News</a><a href="/#tracker">Tracker</a><a href="/#ai-attack-map">Map</a></nav></header><main><article class="page">${body}</article></main>${footerHtml()}</body></html>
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
  // Google: only articles created in the last two days. Dates are day-precision,
  // so an article counts until 48 hours after the end of its publication day (UTC).
  const recent = news.items.filter((n) => {
    if (!n.internal) return false;
    const start = new Date(n.date + "T00:00:00Z"), end = new Date(n.date + "T23:59:59Z");
    return now >= start && now - end <= 2 * 86400000;
  });
  const body = recent.map((n) => `  <url>
    <loc>${SITE}${n.url}</loc>
    <news:news>
      <news:publication><news:name>AI Attack News</news:name><news:language>en</news:language></news:publication>
      <news:publication_date>${n.date}</news:publication_date>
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
