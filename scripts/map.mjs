// AI Attack Map pages and the dotted globe texture. Called from scripts/build.mjs.
// The texture is drawn from our own world-dot path. No photographs, no outside feeds.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import * as R from "../assets/render.js";
import * as G from "./growth.mjs";
import {
  MAP_NAME, MAP_NOTE, RECENT_HOURS, mapSummary, storyListHtml
} from "../assets/map-model.js";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

export function encodePng(width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function dotLonLat(x, y) {
  return [(x / 1000) * 360 - 180, (227.5 - y) / 2.5];
}

function paint(buf, w, h, x, y, rgb) {
  const xi = x | 0, yi = y | 0;
  if (xi < 0 || yi < 0 || xi >= w || yi >= h) return;
  const i = (yi * w + xi) * 3;
  buf[i] = rgb[0];
  buf[i + 1] = rgb[1];
  buf[i + 2] = rgb[2];
}

function disc(buf, w, h, cx, cy, r, rgb) {
  const r2 = r * r;
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dy * dy <= r2) {
        const i = (y * w + x) * 3;
        buf[i] = rgb[0];
        buf[i + 1] = rgb[1];
        buf[i + 2] = rgb[2];
      }
    }
  }
}

// Equirectangular dark globe, continents from the same dots as the flat SVG map.
export function earthTexturePng(width = 2048, height = 1024) {
  const rgb = Buffer.alloc(width * height * 3);
  const ocean = [12, 14, 20];
  const line = [28, 34, 48];
  const land = [118, 126, 140];
  for (let i = 0; i < rgb.length; i += 3) {
    rgb[i] = ocean[0];
    rgb[i + 1] = ocean[1];
    rgb[i + 2] = ocean[2];
  }
  const xOf = (lon) => ((lon + 180) / 360) * width;
  const yOf = (lat) => ((90 - lat) / 180) * height;
  for (let lon = -180; lon < 180; lon += 30) {
    const x = xOf(lon) | 0;
    for (let y = 0; y < height; y++) paint(rgb, width, height, x, y, line);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = yOf(lat) | 0;
    for (let x = 0; x < width; x++) paint(rgb, width, height, x, y, line);
  }
  const re = /M(\d+) (\d+)h0/g;
  let m;
  const radius = Math.max(2, width / 520);
  while ((m = re.exec(R.DOTS))) {
    const [lon, lat] = dotLonLat(+m[1], +m[2]);
    if (lat > 85 || lat < -85) continue;
    disc(rgb, width, height, xOf(lon), yOf(lat), radius, land);
  }
  return encodePng(width, height, rgb);
}

export function mapJson(stories, updated) {
  return {
    name: MAP_NAME,
    updated,
    note: MAP_NOTE,
    recentHours: RECENT_HOURS,
    stories
  };
}

function dataScript(payload) {
  return `<script type="application/json" id="attack-map-data">${JSON.stringify(payload).replace(/</g, "\\u003c")}</script>`;
}

function poster(incidents, opts) {
  return R.renderMap(incidents, Object.assign({ list: false, title: MAP_NAME, desc: MAP_NOTE }, opts));
}

function legend() {
  return `<ul class="amap-key" aria-label="Severity colors">` +
    `<li><i class="k-critical"></i>Critical</li>` +
    `<li><i class="k-high"></i>High</li>` +
    `<li><i class="k-medium"></i>Medium</li>` +
    `<li><i class="k-low"></i>Low</li>` +
    `<li><i class="k-none"></i>Not rated</li>` +
    `<li><i class="k-ring"></i>Ring: last ${RECENT_HOURS} hours</li>` +
    `</ul>`;
}

export function homepageMapHtml({ stories, incidents, earthUrl, updated }) {
  const hero = poster(incidents, { titleId: "amapHeroTitle", descId: "amapHeroDesc" });
  const compact = poster(incidents, { titleId: "amapCardTitle", descId: "amapCardDesc", hidden: true });
  const summary = mapSummary(stories);
  return `<section class="amap-hero" aria-labelledby="amapHeroH">
  <div class="wrap">
    <div class="amap-bar">
      <div>
        <p class="eyebrow">Reported stories</p>
        <h2 id="amapHeroH">${MAP_NAME}</h2>
        <p class="amap-note">${R.esc(MAP_NOTE)} ${R.esc(summary)}.</p>
      </div>
      <a class="amap-open" href="/map.html">Open the AI Attack Map</a>
    </div>
    <div class="amap-stage" data-amap-globe data-amap-mode="desktop" data-earth="${R.esc(earthUrl)}">
      <div class="amap-poster">${hero}</div>
      <div class="amap-view"></div>
      <div class="amap-pop" hidden><button type="button" class="amap-pop-x">Close</button><div class="amap-pop-body"></div></div>
      <p class="amap-hint">Drag to rotate. Scroll to zoom. Click a point for the story.</p>
    </div>
  </div>
</section>
<section class="amap-m wrap" aria-labelledby="amapCompactH">
  <h2 id="amapCompactH" class="sr">${MAP_NAME}</h2>
  <a class="amap-compact" href="/map.html">
    <span class="amap-compact-fig">${compact}</span>
    <span class="amap-compact-copy">
      <span class="eyebrow">AI Attack Map</span>
      <span class="amap-compact-title">Open the AI Attack Map</span>
      <span class="amap-compact-note">${R.esc(MAP_NOTE)}</span>
    </span>
  </a>
</section>
${dataScript(mapJson(stories, updated))}
`;
}

export function buildMapDocument({ SITE, stories, incidents, updated, earthUrl, tickerHtml, assetVersion, levelLabel }) {
  const url = SITE + "/map.html";
  const description = "A globe of AI-related attacks reported in AI Attack News stories. Each point is a sourced story, colored by severity when we have one. Not live telemetry.";
  const summary = mapSummary(stories);
  const abs = (u) => (u.startsWith("/") ? SITE + u : u);
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url + "#page",
        name: MAP_NAME,
        url,
        description,
        dateModified: updated,
        isPartOf: { "@type": "WebSite", name: "AI Attack News", url: SITE + "/" },
        publisher: { "@type": "NewsMediaOrganization", name: "AI Attack News", url: SITE + "/", email: "contact@aiattacknews.com" }
      },
      {
        "@type": "ItemList",
        name: "Stories on the AI Attack Map",
        numberOfItems: stories.length,
        itemListElement: stories.map((s, i) => ({ "@type": "ListItem", position: i + 1, url: abs(s.url), name: s.title }))
      }
    ]
  };
  const v = assetVersion ? `?v=${assetVersion}` : "";
  const svg = poster(incidents, { titleId: "amapPageTitle", descId: "amapPageDesc" });
  const share = G.shareBlock({ url, title: MAP_NAME, label: "Share the AI Attack Map" });
  const tickCss = `<link rel="stylesheet" href="/assets/ticker.css${v}">`;
  const tickJs = `<script type="module" src="/assets/ticker.js${v}"></script>`;
  const bar = `<!--ticker--><div class="ticker" id="ticker" role="region" aria-label="Latest reports"><div class="tick-in" id="tickerBody">${tickerHtml || ""}</div></div><!--/ticker-->`;
  const foot = `<!--foot--><footer class="site-foot"><nav aria-label="About AI Attack News">` +
    `<a href="/map.html">AI Attack Map</a><a href="/cases.html">Confirmed cases</a><a href="/about.html">About</a><a href="/methodology.html">How we work</a><a href="/corrections.html">Corrections</a><a href="/privacy.html">Privacy</a>` +
    `<a href="mailto:contact@aiattacknews.com">Contact</a><a href="/feed.xml">RSS</a><a href="${G.X_PROFILE}" rel="noopener">@${G.X_HANDLE} on X</a></nav>` +
    `<p>AI Attack News · Independent reporting on AI-enabled cyberattacks. Every item links to its original source.</p></footer><!--/foot-->`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${MAP_NAME} | AI Attack News</title>
<meta name="description" content="${R.esc(description)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
<meta name="theme-color" content="#000000">
<meta name="color-scheme" content="dark">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="AI Attack News">
<meta property="og:title" content="${MAP_NAME}">
<meta property="og:description" content="${R.esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og/map.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${MAP_NAME}. ${R.esc(summary)}. Not live telemetry.">
<meta name="twitter:card" content="summary_large_image">
${G.twitterSite}
<meta name="twitter:title" content="${MAP_NAME}">
<meta name="twitter:description" content="${R.esc(description)}">
<meta name="twitter:image" content="${SITE}/og/map.png">
<meta name="twitter:image:alt" content="${MAP_NAME}. AI threat level: ${R.esc(levelLabel || "")}.">
<link rel="stylesheet" href="/news/article.css">
<link rel="stylesheet" href="/assets/map.css${v}">
${tickCss}
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
<script defer src="/_vercel/insights/script.js"></script>
</head>
<body class="page-map">
<a class="skip" href="#amap-page">Skip to the AI Attack Map</a>
${bar}
${G.headerHtml()}
<main class="amap-main" id="main">
  <div class="amap-page" id="amap-page">
    <div class="amap-stage" data-amap-globe data-amap-mode="always" data-earth="${R.esc(earthUrl)}">
      <div class="amap-poster">${svg}</div>
      <div class="amap-view"></div>
      <div class="amap-pop" hidden><button type="button" class="amap-pop-x">Close</button><div class="amap-pop-body"></div></div>
      <p class="amap-hint">Drag to rotate. Scroll to zoom. Click a point for the story.</p>
      <p class="sr" id="amap-live" aria-live="polite"></p>
    </div>
    <aside class="amap-side" aria-labelledby="amapSideH">
      <div class="amap-side-h">
        <p class="eyebrow">Reported stories</p>
        <h1 id="amapSideH">${MAP_NAME}</h1>
        <p class="amap-note">${R.esc(MAP_NOTE)}</p>
        <p class="amap-count">${R.esc(summary)}.</p>
        ${legend()}
      </div>
      <div class="amap-share">
        ${share}
        <p class="amap-data"><a href="/data/map.json">Map data (JSON)</a> · <a href="/data/news.json">News JSON</a></p>
      </div>
      <h2 class="amap-list-h">Stories on this map</h2>
      ${storyListHtml(stories)}
    </aside>
  </div>
</main>
${foot}
${dataScript(mapJson(stories, updated))}
${G.SHARE_JS}
<script type="module" src="/assets/map.js${v}"></script>
${tickJs}
</body>
</html>
`;
}

export function writeMapData(root, stories, updated) {
  const json = mapJson(stories, updated);
  writeFileSync(root + "data/map.json", JSON.stringify(json, null, 1) + "\n");
  writeFileSync(root + "assets/map-earth.png", earthTexturePng());
  return json;
}
