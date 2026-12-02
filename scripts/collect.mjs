// Lead collector: no AI, no dependencies (Node 20+).
// Reads public feeds listed in scripts/sources.json, keeps items that mention AI,
// removes duplicates and writes them to <out>/candidates.json for editors to review.
// It never writes to main and never publishes anything.
// Usage: node scripts/collect.mjs <out-dir>
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
const out = (process.argv[2] || root + "inbox").replace(/\/$/, "");
mkdirSync(out, { recursive: true });
const cfg = JSON.parse(readFileSync(root + "scripts/sources.json", "utf8"));
const load = (f, d) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : d);
const state = load(out + "/state.json", { feeds: {} });
const inbox = load(out + "/candidates.json", { items: [] });
const KEEP_DAYS = 14, MAX_ITEMS = 600, MAX_PER_FEED = 60;

// AI terms. Word boundaries keep "AI" from matching inside other words.
const AI = /\b(AI|A\.I\.|GenAI|gen-?AI|artificial intelligence|machine learning|LLMs?|large language models?|AI agents?|agentic|autonomous agents?|chatbots?|deepfakes?|voice clon\w*|prompt injection|jailbreak\w*|model context protocol|MCP servers?|ChatGPT|OpenAI|GPT-?\d\w*|Claude|Anthropic|Gemini|Copilot|Llama|Mistral|DeepSeek|Grok|xAI|Hugging ?Face|Ollama|Langflow|LangChain|LangSmith|vibe[- ]coding|AI[- ](?:powered|enabled|assisted|driven|generated))\b/i;
const SEC = /\b(attack\w*|breach\w*|hack\w*|intrusion|malware|ransomware|phishing|exploit\w*|vulnerab\w*|CVE-\d{4}-\d+|zero-day|backdoor|botnet|stolen|leak\w*|compromis\w*|espionage|threat actor|APT\d*|cyber\w*|fraud|scam\w*|outage|incident|advisory|wiper|infostealer|stealer|supply[- ]chain|credential\w*)\b/i;

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
  .replace(/\s+/g, " ").trim();
const tag = (block, name) => { const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block); return m ? decode(m[1]) : ""; };
const canon = (u) => {
  try {
    const x = new URL(u.trim());
    x.hash = "";
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|source$)/i.test(k)) x.searchParams.delete(k);
    x.hostname = x.hostname.replace(/^www\./, "");
    return x.toString().replace(/\/$/, "");
  } catch { return null; }
};
const titleKey = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3).sort().join(" ");
const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);

function parseFeed(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const b = m[0];
    let link = tag(b, "link") || tag(b, "guid");
    items.push({ title: tag(b, "title"), link, date: tag(b, "pubDate") || tag(b, "dc:date"), text: tag(b, "description").slice(0, 600), cats: [...b.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)].map((c) => decode(c[1])).join(" ") });
  }
  for (const m of xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)) {
    const b = m[0];
    const l = /<link[^>]*rel="alternate"[^>]*href="([^"]+)"/i.exec(b) || /<link[^>]*href="([^"]+)"/i.exec(b);
    items.push({ title: tag(b, "title"), link: l ? l[1] : "", date: tag(b, "published") || tag(b, "updated"), text: (tag(b, "summary") || tag(b, "content")).slice(0, 600), cats: "" });
  }
  return items;
}

function parseKev(json) {
  const d = JSON.parse(json);
  return (d.vulnerabilities || []).filter((v) => Date.now() - new Date(v.dateAdded) < KEEP_DAYS * 86400000).map((v) => ({
    title: `CISA adds ${v.cveID} (${v.vendorProject} ${v.product}) to Known Exploited Vulnerabilities`,
    link: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
    date: v.dateAdded,
    text: `${v.vulnerabilityName}. ${v.shortDescription || ""}`.slice(0, 600),
    cats: `${v.vendorProject} ${v.product}`
  }));
}

async function fetchSource(src) {
  const st = state.feeds[src.id] || {};
  const headers = { "User-Agent": cfg.userAgent, Accept: "application/rss+xml, application/atom+xml, application/xml, application/json;q=0.9, */*;q=0.5" };
  if (st.etag) headers["If-None-Match"] = st.etag;
  if (st.lastModified) headers["If-Modified-Since"] = st.lastModified;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(src.url, { headers, signal: ctl.signal, redirect: "follow" });
    st.lastStatus = r.status;
    if (r.status === 304) { state.feeds[src.id] = st; return []; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const body = await r.text();
    st.etag = r.headers.get("etag") || undefined;
    st.lastModified = r.headers.get("last-modified") || undefined;
    st.lastError = undefined;
    state.feeds[src.id] = st;
    return (src.kind === "kev" ? parseKev(body) : parseFeed(body)).slice(0, src.kind === "kev" ? 500 : MAX_PER_FEED);
  } catch (e) {
    st.lastError = String(e.message || e).slice(0, 200);
    state.feeds[src.id] = st;
    return null;
  } finally { clearTimeout(timer); }
}

// Already covered on the site? Compare against every source URL we have published.
const covered = new Set();
for (const f of ["data/news.json", "data/incidents.json"]) {
  const d = JSON.parse(readFileSync(root + f, "utf8"));
  for (const it of d.items || d.incidents || []) for (const s of it.sources || []) { const c = canon(s.url); if (c) covered.add(c); }
}

const beforeItems = JSON.stringify(inbox.items);
const byUrl = new Map(inbox.items.map((i) => [i.url, i]));
const byTitle = new Map(inbox.items.map((i) => [i.titleKey, i]));
let added = 0, failed = 0;
const now = new Date().toISOString();
for (const src of cfg.sources) {
  const items = await fetchSource(src);
  if (items === null) { failed++; continue; }
  for (const it of items) {
    const url = canon(it.link || "");
    if (!url || !it.title) continue;
    const hay = `${it.title} ${it.text} ${it.cats}`;
    const ai = hay.match(new RegExp(AI.source, "gi"));
    if (!ai) continue;
    if (!SEC.test(hay) && !src.official) continue;
    const published = isNaN(new Date(it.date)) ? null : new Date(it.date).toISOString();
    if (published && Date.now() - new Date(published) > KEEP_DAYS * 86400000) continue;
    const tk = titleKey(it.title);
    const dup = byUrl.get(url) || (tk && byTitle.get(tk));
    if (dup) {
      if (!dup.alsoIn.includes(src.name) && dup.source !== src.name) dup.alsoIn.push(src.name);
      continue;
    }
    const rec = {
      id: sha(url), url, title: it.title.slice(0, 300), source: src.name, sourceId: src.id,
      official: !!src.official, vendor: !!src.vendor, published, firstSeen: now,
      aiTerms: [...new Set(ai.map((t) => t.toLowerCase()))].slice(0, 8),
      priority: src.official ? "high" : "normal", alreadyCovered: covered.has(url), alsoIn: [], status: "new", titleKey: tk
    };
    inbox.items.push(rec); byUrl.set(url, rec); if (tk) byTitle.set(tk, rec); added++;
  }
}

const cutoff = Date.now() - KEEP_DAYS * 86400000;
inbox.items = inbox.items
  .filter((i) => new Date(i.published || i.firstSeen) >= cutoff || i.status === "picked")
  .sort((a, b) => (b.published || b.firstSeen).localeCompare(a.published || a.firstSeen))
  .slice(0, MAX_ITEMS);
inbox.note = "Leads only: headlines and links from public feeds, not verified and not published. Editors must open and verify the original source before anything goes on aiattacknews.com.";
inbox.count = inbox.items.length;
if (JSON.stringify(inbox.items) !== beforeItems || !inbox.updated) inbox.updated = now;
writeFileSync(out + "/candidates.json", JSON.stringify(inbox, null, 1) + "\n");
writeFileSync(out + "/state.json", JSON.stringify(state, null, 1) + "\n");
// Heartbeat for the site header ("Checked 12 min ago"): written on every run that reached at least one feed.
// The workflow adds the last threat review to it. Nothing here is an article time.
if (failed < cfg.sources.length) {
  const prev = load(out + "/status.json", {});
  const status = { ...prev, checkedAt: now, sources: { ok: cfg.sources.length - failed, total: cfg.sources.length }, newLeads: added };
  writeFileSync(out + "/status.json", JSON.stringify(status, null, 1) + "\n");
}
console.log(`collector: ${added} new, ${inbox.items.length} in inbox, ${failed}/${cfg.sources.length} sources failed`);
if (failed === cfg.sources.length) process.exit(1);
