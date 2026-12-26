// Auto-publish gate and publisher.
//   node scripts/autopublish.mjs check [--offline] proposals/a.json ...
//   node scripts/autopublish.mjs apply proposals/a.json ...
// A proposal is data only (JSON). It is checked against hard rules; if it passes, `apply`
// adds it to data/*.json, renders the article page from a fixed template, and the build
// regenerates the site. Nothing here can edit an existing story or the threat level, with one
// narrow exception: a story published in the Developing lane (one first-hand source) can be
// upgraded once to a full story by an upgrade proposal that adds an independent second source.
//   node scripts/autopublish.mjs developing [--warn]   lists open Developing stories and flags overdue ones
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateCases, caseText } from "./cases.mjs";
import * as G from "./growth.mjs";
import { articleDates, publicationTime } from "./publication-dates.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..") + "/";
const SITE = "https://aiattacknews.com";
const J = (p) => JSON.parse(readFileSync(root + p, "utf8"));
const SAVE = (p, d) => writeFileSync(root + p, JSON.stringify(d, null, 1) + "\n");

export const AILINK = ["confirmed", "claimed", "reported", "suspected", "unverified", "contested", "experimental", "none"];
const RUMOR = ["suspected", "unverified", "contested"];
const TYPES = ["assisted", "agent", "malware", "supply-chain", "advisory", "experimental", "unverified", "disruption"];
const CONTEXT = ["Government and policy", "AI company security", "AI defense", "Security research"];
const SECTIONS = ["AI-assisted attacks", "Agent-run attacks", "AI supply chain", "Advisories", "Threat intelligence", "Malware report", "Infrastructure watch", "Public services", "Financial systems", "Cloud security", "AI provider security", "Incident report", "AI role unverified", "AI involvement suspected", "AI role under investigation", "AI use confirmed", "Warnings and policy"];
const GOV = /(^|\.)(gov|mil|gov\.uk|gc\.ca|canada\.ca|europa\.eu|admin\.ch|gov\.au|go\.jp|gouv\.fr|bund\.de|gov\.sg|govt\.nz)$/;
const trusted = new Set(J("scripts/autopublish/trusted.json").domains);
const SECOND_LEVEL = new Set(["co.uk", "com.au", "co.jp", "co.nz", "gov.uk", "org.uk", "ac.uk", "com.br", "gc.ca"]);

export function regDomain(url) {
  const h = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  const p = h.split(".");
  const last2 = p.slice(-2).join(".");
  return SECOND_LEVEL.has(last2) && p.length >= 3 ? p.slice(-3).join(".") : last2;
}
const PRIMARY = /(gov|ncsc|cisa|fbi|ic3|microsoft|google|mandiant|crowdstrike|paloalto|cisco|wiz|jfrog|kaspersky|cloudsek|threatbook|anthropic|openai|amazon|checkpoint|sophos|eset|trendmicro|fortinet|sentinelone|proofpoint|rapid7|greynoise|zimperium|cleafy)/;
const isPrimary = (s) => isTrusted(s.url) && PRIMARY.test(regDomain(s.url));
export const isTrusted = (url) => { const d = regDomain(url); return trusted.has(d) || GOV.test(d) || GOV.test(new URL(url).hostname.replace(/^www\./, "")); };
const isGov = (url) => GOV.test(regDomain(url)) || GOV.test(new URL(url).hostname.replace(/^www\./, ""));
const isSocial = (u) => /(^|\.)(x\.com|twitter\.com|facebook\.com|reddit\.com|t\.me|youtube\.com|linkedin\.com|medium\.com|substack\.com)$/.test(new URL(u).hostname);
const ATTRIB = /\b(say|says|said|claim|claims|claimed|alleg\w*|according to|assess\w*|report|reports|reported|warn|warns|warned|wrote|writes|disclosed|announced)\b/i;

// ---- Developing lane: one first-hand source, clearly labeled, upgraded when a second source appears ----
const FIRSTHAND = J("scripts/autopublish/firsthand.json");
export const DEV_LABEL = "Developing: one first-hand source, awaiting independent confirmation";
export const DEV_DEFAULTS = { enabled: true, expiryHours: 48, maxOpen: 6 };
export const FIRSTHAND_KINDS = ["vendor-research", "government", "victim-statement", "ai-lab"];
// AI-link labels each kind of single first-hand source can support. "contested" needs several sources by
// definition, and only a government body can confirm on its own.
export const DEV_LINKS = {
  "government": ["confirmed", "claimed", "reported", "suspected", "unverified", "experimental", "none"],
  "vendor-research": ["reported", "suspected", "unverified", "experimental", "none"],
  "ai-lab": ["reported", "suspected", "unverified", "experimental", "none"],
  "victim-statement": ["claimed", "none"]
};
const LISTED = new Set([...FIRSTHAND["vendor-research"], ...FIRSTHAND["ai-lab"]]);

// Returns null when the source is an acceptable first-hand source for a Developing story, else the reason.
export function firstHandProblem(s, aiLink) {
  const kind = s && s.firstHand;
  if (!FIRSTHAND_KINDS.includes(kind)) return `source needs "firstHand": one of ${FIRSTHAND_KINDS.join(", ")}`;
  if (!/^https:\/\/[^\s]+$/.test(s.url || "")) return "the first-hand source must be an https URL";
  if (isSocial(s.url)) return "social media posts cannot be the first-hand source";
  const d = regDomain(s.url);
  if (kind === "government" && !isGov(s.url)) return `${d} is not a government domain`;
  if ((kind === "vendor-research" || kind === "ai-lab") && !FIRSTHAND[kind].includes(d)) return `${d} is not on the ${kind} allow-list (scripts/autopublish/firsthand.json)`;
  if (kind === "victim-statement" && trusted.has(d) && !LISTED.has(d) && !isGov(s.url)) return `${d} is a news outlet, not the victim's own statement`;
  if (!DEV_LINKS[kind].includes(aiLink)) return `AI link "${aiLink}" is not allowed with a single ${kind} source (allowed: ${DEV_LINKS[kind].join(", ")})`;
  return null;
}

// Open Developing stories, oldest first, with age and whether they passed the review window.
export function developingReport(items, { now = new Date(), expiryHours = DEV_DEFAULTS.expiryHours } = {}) {
  return items.filter((x) => x.developing).map((x) => {
    const age = (now - Date.parse(x.publishedAt || x.date + "T12:00:00Z")) / 36e5;
    return { id: x.id, title: x.title, publishedAt: x.publishedAt || null, source: (x.sources || [])[0]?.url || null, ageHours: Math.round(age * 10) / 10, overdue: age >= expiryHours };
  }).sort((a, b) => b.ageHours - a.ageHours);
}

const words = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
const stripQuotes = (s) => String(s).replace(/“[^”]*”/g, " ").replace(/"[^"]*"/g, " ");
const tokens = (s) => new Set(words(s).filter((w) => w.length > 3));
const jaccard = (a, b) => { const A = tokens(a), B = tokens(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / (A.size + B.size - n || 1); };
const canon = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "")).toLowerCase(); } catch { return u; } };

export function etDate(d = new Date()) { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d); }
export function etIso(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "longOffset" }).formatToParts(d).map((x) => [x.type, x.value]));
  const off = (p.timeZoneName.replace("GMT", "") || "+00:00");
  return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}${off}`;
}

export function proposalText(p) {
  const out = [p.news?.title, p.news?.summary, p.incident?.title, p.incident?.summary, ...(p.incident?.notes || []), ...(p.case ? caseText(p.case) : [])];
  for (const s of p.page?.sections || []) out.push(s.h2, ...(s.paragraphs || []), ...(s.bullets || []));
  if (Array.isArray(p.page?.whatToDo)) out.push(...p.page.whatToDo.filter((x) => typeof x === "string"));
  return out.filter(Boolean);
}

async function fetchText(url, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": "AIAttackNewsBot/1.0 (+https://aiattacknews.com/methodology.html; contact@aiattacknews.com)", accept: "text/html,*/*" } });
    const body = r.ok ? (await r.text()).slice(0, 2_000_000) : "";
    const text = body.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
    return { status: r.status, text };
  } catch (e) { return { status: 0, text: "", error: String(e.name || e) }; } finally { clearTimeout(t); }
}

// Returns { ok, hold, reasons[], checks[] }. `hold` = needs a human (never auto-published).
export async function checkProposal(p, { offline = false, now = new Date(), cfg } = {}) {
  const reasons = [], checks = [];
  const bad = (m) => reasons.push(m);
  const site = existsSync(root + "data/site.json") ? J("data/site.json") : {};
  const ap = { enabled: true, maxPerRun: 3, maxPerDay: 24, ...(site.autoPublish || {}), ...(cfg || {}) };
  if (ap.enabled === false || process.env.AUTOPUBLISH_PAUSED === "true") return { ok: false, paused: true, reasons: ["paused by kill switch"], checks };
  if (p && p.upgrade !== undefined) return checkUpgrade(p, { offline, now, cfg });
  const dv = { ...DEV_DEFAULTS, ...(site.developing || {}), ...((cfg && cfg.developing) || {}) };

  const context = p.newsOnly === true;
  const n = p.news, i = context ? {} : p.incident, slug = p.slug;
  const dev = p.developing === true;
  if (!n || !i || !slug) return { ok: false, reasons: ["proposal needs slug, news and incident"], checks };
  if (!/^[a-z0-9]+(-[a-z0-9]+){1,9}$/.test(slug) || slug.length > 80) bad("slug must be lowercase words joined by hyphens");
  const news = J("data/news.json"), inc = J("data/incidents.json");
  if (p.developing !== undefined && typeof p.developing !== "boolean") bad("developing must be true or false");
  for (const k of ["developing", "upgradedAt", "developingSince", "upgradeNote"]) if (n[k] !== undefined || i[k] !== undefined) bad(`news and incident cannot set ${k}; use the top-level "developing" flag`);

  // shape
  if (context) {
    if (p.incident !== undefined || p.case !== undefined || dev || !p.page) bad("newsOnly requires a full page without incident, case or developing status");
    if (Object.keys(n).some(k => !["id", "date", "title", "summary", "section", "aiLink", "sources"].includes(k))) bad("unexpected newsOnly field");
    if (!CONTEXT.includes(n.section) || n.aiLink !== "none") bad("newsOnly needs a context section and aiLink none");
    if (!ATTRIB.test(n.summary || "")) bad("newsOnly must attribute the report in the summary");
    if (!Array.isArray(n.sources) || !n.sources.some(s => {
      try { return isGov(s.url) || LISTED.has(regDomain(s.url)); } catch { return false; }
    })) bad("newsOnly requires a government, AI lab or security research source");
  } else if (!SECTIONS.includes(n.section)) bad("unknown section " + n.section);
  if (!AILINK.includes(n.aiLink) || (!context && n.aiLink !== i.aiLink)) bad("aiLink missing, unknown, or different between news and incident");
  if (!context && !TYPES.includes(i.type)) bad("unknown incident type " + i.type);
  if (!n.title || n.title.length < 20 || n.title.length > 120) bad("title must be 20-120 characters");
  if (!n.summary || n.summary.length < 80 || n.summary.length > 420) bad("summary must be 80-420 characters");
  if (!context && (!i.aiRole || !i.status || !i.target)) bad("incident needs aiRole, status and target");
  if (i.severity === "critical") return { ok: false, hold: true, reasons: ["severity critical needs a human editor"], checks };
  if (i.severity && !["low", "medium", "high"].includes(i.severity)) bad("bad severity");
  if (i.location && (typeof i.location.lon !== "number" || typeof i.location.lat !== "number" || !i.location.label)) bad("bad location");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date || "")) bad("bad date");
  else {
    const today = etDate(now), age = (Date.parse(today) - Date.parse(n.date)) / 864e5;
    if (age < 0) bad("date is in the future");
    if (age > 3) bad("date is older than 3 days; auto-publish is for fresh news only");
  }
  if (n.id !== slug) bad("news id must equal slug");
  if (news.items.some((x) => x.id === n.id) || inc.incidents.some((x) => x.id === i.id)) bad("id already exists (auto-publish cannot edit existing stories)");

  // text hygiene
  const texts = proposalText(p);
  const all = texts.join("\n") + JSON.stringify([n.sources, i.sources, i.notes]);
  if (/[<>]/.test(texts.join(""))) bad("HTML characters are not allowed in text");
  const emails = all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
  if (emails.some((x) => x.toLowerCase() !== "contact@aiattacknews.com")) bad("email address found; only contact@aiattacknews.com may appear");
  if (/davicarleial|carleial|\bdavi\b/i.test(all)) bad("owner's personal name or address must never appear");

  // attribution and labels
  if (RUMOR.includes(n.aiLink) && !(i.notes || []).some((x) => /^(Unconfirmed|Rumor|Alleged):/.test(x))) bad(`aiLink ${n.aiLink} needs a note starting "Unconfirmed:", "Alleged:" or "Rumor:"`);
  if (n.aiLink === "claimed" && !/\b(say|says|said|claim|claims|claimed|alleg\w*|according to|assess\w*)\b/i.test(n.summary)) bad("claimed items must attribute the claim in the summary");
  if (n.aiLink === "confirmed" && !(i.sources || []).some(isPrimary)) bad("confirmed needs a primary source (government, affected company or the researching vendor)");

  // sources
  for (const [label, list] of (context ? [["news", n.sources]] : [["news", n.sources], ["incident", i.sources]])) {
    if (dev) {
      if (!Array.isArray(list) || list.length !== 1) bad(`${label}: a Developing story cites exactly 1 source, the first-hand one`);
      else if (!/^https:\/\/[^\s]+$/.test(list[0].url || "")) bad(`${label}: every source must be an https URL`);
      continue;
    }
    if (!Array.isArray(list) || list.length < 2) { bad(`${label}: at least 2 sources required`); continue; }
    const urls = list.map((s) => s.url);
    if (urls.some((u) => !/^https:\/\/[^\s]+$/.test(u || ""))) { bad(`${label}: every source must be an https URL`); continue; }
    const doms = new Set(urls.filter(isTrusted).map(regDomain));
    if (doms.size < 2) bad(`${label}: need 2 independent reputable domains (found ${doms.size}: ${[...doms].join(", ") || "none"})`);
  }
  const srcUrls = [...new Set([...(n.sources || []), ...(i.sources || [])].map((s) => s.url).filter(Boolean))];
  // Developing lane: one first-hand source from the allow-list, attributed, never a case, capped
  if (dev) {
    if (dv.enabled === false) bad("the Developing lane is switched off in data/site.json");
    const s0 = (n.sources || [])[0] || {}, i0 = (i.sources || [])[0] || {};
    if (s0.url && i0.url && canon(s0.url) !== canon(i0.url)) bad("developing: news and incident must cite the same first-hand source");
    const why = firstHandProblem(s0, n.aiLink); if (why) bad("developing: " + why);
    if (!ATTRIB.test(n.summary || "")) bad("developing: the summary must say who the claim comes from (says, said, according to, reported)");
    if (p.case) bad("developing stories never go on the confirmed-cases list");
    const open = news.items.filter((x) => x.developing).length;
    if (open >= dv.maxOpen) bad(`developing: ${open} stories are already waiting for confirmation (limit ${dv.maxOpen}); upgrade or review those first`);
  } else if ((n.sources || []).some((s) => s && s.firstHand !== undefined && !FIRSTHAND_KINDS.includes(s.firstHand))) bad("unknown firstHand kind on a source");
  if (srcUrls.some((u) => /^https:/.test(u) && isSocial(u))) bad("social media posts and blogs-for-hire cannot be sources");

  // duplicates
  const existing = [...news.items, ...inc.incidents];
  const seenUrl = new Map(); for (const e of existing) for (const s of e.sources || []) seenUrl.set(canon(s.url), e.id);
  for (const u of srcUrls) if (seenUrl.has(canon(u))) bad(`source already used by existing story ${seenUrl.get(canon(u))}: ${u}`);
  for (const e of existing) if (jaccard(n.title + " " + n.summary, e.title + " " + e.summary) >= 0.5) bad(`too similar to existing story ${e.id}`);

  // page
  if (p.page) {
    const secs = p.page.sections || [];
    const wc = words(secs.map((s) => [s.h2, ...(s.paragraphs || []), ...(s.bullets || [])].join(" ")).join(" ")).length;
    if (secs.length < 3 || secs.length > 8) bad("page needs 3-8 sections");
    if (wc < 180 || wc > 900) bad(`page length ${wc} words; need 180-900`);
    if (!secs.some((s) => /not (yet )?known|unknown|unconfirmed|we (do not|don.t) know|limits|what is (still )?unclear/i.test(s.h2))) bad('page needs a section like "What is not known"');
    if (secs.some((s) => !s.h2 || (!(s.paragraphs || []).length && !(s.bullets || []).length))) bad("every section needs a heading and text");
    // optional "What to do" box: defensive guidance written only from the cited sources
    if (p.page.whatToDo !== undefined) {
      const w = p.page.whatToDo, from = p.page.whatToDoFrom;
      if (!Array.isArray(w) || w.length < 1 || w.length > 5 || w.some((t) => typeof t !== "string" || t.length < 25 || t.length > 400)) bad("page.whatToDo must be 1-5 strings of 25-400 characters, or left out");
      const cited = new Set((n.sources || []).map((x) => canon(x.url)));
      if (!Array.isArray(from) || !from.length || from.some((u) => typeof u !== "string" || !cited.has(canon(u)))) bad("page.whatToDoFrom must list the cited source URLs the guidance comes from");
    } else if (p.page.whatToDoFrom !== undefined) bad("page.whatToDoFrom needs page.whatToDo");
    for (const r of p.page.related || []) if (!/^\/news\/[a-z0-9-]+\.html$/.test(r.url) || !existsSync(root + r.url.slice(1))) bad("related link must point to an existing /news/ page: " + r.url);
  } else if (i.story) bad("incident.story must be empty when there is no page");

  // confirmed-cases list (optional): same bar as the stories, plus a stricter label and primary source
  if (p.case) {
    const c = p.case, cases = existsSync(root + "data/cases.json") ? J("data/cases.json") : { cases: [] };
    if (!["confirmed", "reported"].includes(n.aiLink)) bad("a case needs AI link confirmed or reported; rumors, claims and tests never go on the cases list");
    if (!["assisted", "agent", "malware", "advisory"].includes(i.type)) bad("a case needs incident type assisted, agent, malware or advisory");
    if (c.id !== slug) bad("case id must equal slug");
    if (c.incident !== i.id) bad("case.incident must equal incident.id");
    if (cases.cases.some((x) => x.id === c.id)) bad("case id already exists (auto-publish cannot edit existing cases)");
    if (!c.confirmedOn || c.confirmedOn < n.date || (Date.parse(etDate(now)) - Date.parse(c.confirmedOn)) / 864e5 > 3) bad("case.confirmedOn must be within the last 3 days and not before the story date");
    const allowed = new Set([...(n.sources || []), ...(i.sources || [])].map((s) => canon(s.url)));
    if ((c.sources || []).some((s) => !allowed.has(canon(s.url)))) bad("case sources must be sources already listed on the story and incident");
    const cs = (c.sources || []).filter((s) => /^https:/.test(s.url || ""));
    if (new Set(cs.filter((s) => isTrusted(s.url)).map((s) => regDomain(s.url))).size < 2) bad("case needs 2 sources from different reputable domains");
    if (!cs.some(isPrimary)) bad("case needs a primary source (government, the affected company or the vendor that saw it first-hand)");
    if (c.basis === "government" && !cs.some((s) => GOV.test(new URL(s.url).hostname.replace(/^www\./, "")))) bad("basis government needs a government source");
    if (c.dateKind === "activity" && !c.date) bad("case date missing");
    for (const m of validateCases([c], { incidentIds: new Set([i.id]) })) bad(m);
  }

  // rate limits
  const today = etDate(now);
  const todayAuto = news.items.filter((x) => x.auto && (x.publishedAt || "").startsWith(today)).length;
  if (todayAuto >= ap.maxPerDay) bad(`daily limit reached (${ap.maxPerDay})`);

  // live source check and copy check
  if (!offline && !reasons.length) {
    const grams = new Set(); const mine = stripQuotes(texts.join(" ")); const w = words(mine);
    for (let k = 0; k + 10 <= w.length; k++) grams.add(w.slice(k, k + 10).join(" "));
    let okSources = 0;
    for (const u of srcUrls) {
      const r = await fetchText(u); const trustedHost = isTrusted(u);
      const reachable = (r.status >= 200 && r.status < 400) || ([401, 403, 429].includes(r.status) && trustedHost);
      checks.push({ url: u, status: r.status });
      if (!reachable) { bad(`source not reachable (${r.status || r.error}): ${u}`); continue; }
      okSources++;
      if (r.text) { const sw = words(r.text); for (let k = 0; k + 10 <= sw.length; k++) if (grams.has(sw.slice(k, k + 10).join(" "))) { bad(`10+ words copied from ${u}: "${sw.slice(k, k + 10).join(" ")}"; rewrite in our own words or put the passage in quotation marks`); break; } }
    }
    if (okSources < (dev ? 1 : 2)) bad(dev ? "the first-hand source is not reachable" : "fewer than 2 reachable sources");
  }
  return { ok: reasons.length === 0, reasons, checks };
}

// ---- Upgrade a Developing story to a full story ----
// Proposal: { "upgrade": "<slug>", "sources": [{ "name", "url" }], "note": "...", "aiLink"?: "...", "notes"?: ["Unconfirmed: ..."] }
// Only adds sources (and optionally re-labels); never rewrites the story text.
const UPGRADE_KEYS = new Set(["upgrade", "sources", "note", "aiLink", "notes"]);
export async function checkUpgrade(p, { offline = false, now = new Date(), cfg, data } = {}) {
  const reasons = [], checks = [];
  const bad = (m) => reasons.push(m);
  const site = existsSync(root + "data/site.json") ? J("data/site.json") : {};
  const ap = { enabled: true, ...(site.autoPublish || {}), ...(cfg || {}) };
  if (ap.enabled === false || process.env.AUTOPUBLISH_PAUSED === "true") return { ok: false, paused: true, reasons: ["paused by kill switch"], checks };
  const news = (data && data.news) || J("data/news.json"), inc = (data && data.inc) || J("data/incidents.json");
  const n = news.items.find((x) => x.id === p.upgrade);
  if (!n) return { ok: false, reasons: [`upgrade target not found: ${p.upgrade}`], checks, upgrade: true };
  const i = inc.incidents.find((x) => x.id === n.incident);
  if (!n.developing) bad("only a Developing story can be upgraded; this one is already a full story");
  if (!i) bad("the story's incident record is missing");
  for (const k of Object.keys(p)) if (!UPGRADE_KEYS.has(k)) bad(`upgrade proposals may only set ${[...UPGRADE_KEYS].join(", ")} (found ${k})`);
  const add = Array.isArray(p.sources) ? p.sources : [];
  if (add.length < 1 || add.length > 4) bad("upgrade needs 1 to 4 new sources");
  for (const s of add) {
    if (!s || !s.name || !/^https:\/\/[^\s]+$/.test(s.url || "")) { bad("every new source needs a name and an https URL"); continue; }
    if (isSocial(s.url)) bad("social media posts cannot be sources");
    else if (!isTrusted(s.url)) bad(`${regDomain(s.url)} is not on the reputable list; the confirming source must be (scripts/autopublish/trusted.json)`);
  }
  const good = add.filter((s) => s && /^https:\/\/[^\s]+$/.test(s.url || "") && !isSocial(s.url));
  const orig = new Set((n.sources || []).map((s) => regDomain(s.url)));
  if (!good.some((s) => isTrusted(s.url) && !orig.has(regDomain(s.url)))) bad("upgrade needs a second source from a different reputable domain than the first-hand source");
  const seen = new Map(); for (const e of [...news.items, ...inc.incidents]) for (const s of e.sources || []) seen.set(canon(s.url), e.id);
  for (const s of good) if (seen.has(canon(s.url))) bad(`source already used by story ${seen.get(canon(s.url))}: ${s.url}`);
  const link = p.aiLink === undefined ? n.aiLink : p.aiLink;
  if (!AILINK.includes(link)) bad("unknown aiLink " + link);
  const notes = [...((i && i.notes) || []), ...(Array.isArray(p.notes) ? p.notes : [])];
  if (p.notes !== undefined && (!Array.isArray(p.notes) || p.notes.some((x) => typeof x !== "string"))) bad("notes must be a list of strings");
  if (RUMOR.includes(link) && !notes.some((x) => /^(Unconfirmed|Rumor|Alleged):/.test(x))) bad(`aiLink ${link} needs a note starting "Unconfirmed:", "Alleged:" or "Rumor:"`);
  if (link === "claimed" && !ATTRIB.test(n.summary || "")) bad("claimed items must attribute the claim in the summary");
  const allInc = [...((i && i.sources) || []), ...good.map((s) => ({ label: s.name, url: s.url }))];
  if (link === "confirmed" && !allInc.some(isPrimary)) bad("confirmed needs a primary source (government, affected company or the researching vendor)");
  if (typeof p.note !== "string" || p.note.length < 20 || p.note.length > 400) bad("note (the dated update line shown on the story) must be 20-400 characters");
  const texts = [p.note, ...(p.notes || []), ...add.map((s) => s && s.name)].filter((x) => typeof x === "string");
  const all = texts.join("\n") + JSON.stringify(add);
  if (/[<>]/.test(texts.join(""))) bad("HTML characters are not allowed in text");
  const emails = all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
  if (emails.some((x) => x.toLowerCase() !== "contact@aiattacknews.com")) bad("email address found; only contact@aiattacknews.com may appear");
  if (/davicarleial|carleial|\bdavi\b/i.test(all)) bad("owner's personal name or address must never appear");
  if (!offline && !reasons.length) {
    const grams = new Set(); const w = words(stripQuotes(texts.join(" ")));
    for (let k = 0; k + 10 <= w.length; k++) grams.add(w.slice(k, k + 10).join(" "));
    for (const s of good) {
      const r = await fetchText(s.url); checks.push({ url: s.url, status: r.status });
      const reachable = (r.status >= 200 && r.status < 400) || ([401, 403, 429].includes(r.status) && isTrusted(s.url));
      if (!reachable) { bad(`source not reachable (${r.status || r.error}): ${s.url}`); continue; }
      if (r.text) { const sw = words(r.text); for (let k = 0; k + 10 <= sw.length; k++) if (grams.has(sw.slice(k, k + 10).join(" "))) { bad(`10+ words copied from ${s.url}; rewrite in our own words or quote it`); break; } }
    }
  }
  return { ok: reasons.length === 0, reasons, checks, upgrade: true };
}

export function applyUpgrade(p, now = new Date()) {
  const news = J("data/news.json"), inc = J("data/incidents.json");
  const stamp = etIso(now);
  const n = news.items.find((x) => x.id === p.upgrade), i = inc.incidents.find((x) => x.id === n.incident);
  const add = p.sources.map((s) => ({ name: s.name, url: s.url }));
  n.sources = [...n.sources, ...add];
  i.sources = [...i.sources, ...add.map((s) => ({ label: s.name, url: s.url }))];
  if (p.aiLink !== undefined) { n.aiLink = p.aiLink; i.aiLink = p.aiLink; }
  if (Array.isArray(p.notes) && p.notes.length) i.notes = [...(i.notes || []), ...p.notes];
  n.developingSince = n.publishedAt || null; n.upgradedAt = stamp; n.upgradeNote = p.note; n.updated = etDate(now);
  delete n.developing; delete i.developing;
  news.updated = stamp; inc.updated = stamp;
  SAVE("data/news.json", news); SAVE("data/incidents.json", inc);
  // the share image carries the Developing label; drop it so `og.py stories` redraws it
  if (n.internal) { const slug = n.url.split("/").pop().replace(/\.html$/, ""); for (const k of ["16x9", "4x3", "1x1"]) rmSync(root + `og/news/${slug}-${k}.jpg`, { force: true }); }
  const logPath = "data/autopublish-log.json"; const log = existsSync(root + logPath) ? J(logPath) : { entries: [] };
  log.entries.unshift({ id: n.id, at: stamp, upgrade: true, aiLink: n.aiLink, sources: add.map((s) => s.url) }); log.entries = log.entries.slice(0, 300); SAVE(logPath, log);
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const longDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }); };

export function renderPage(p) {
  const n = p.news, url = `${SITE}/news/${p.slug}.html`;
  const dates = articleDates(n);
  const ld = { "@context": "https://schema.org", "@type": "NewsArticle", headline: n.title, description: n.summary, url, mainEntityOfPage: url, datePublished: dates?.published || n.date, dateModified: dates?.modified || n.updated || n.date, author: { "@type": "Organization", name: "AI Attack News", url: SITE + "/" }, citation: n.sources.map((s) => s.url), articleSection: n.section };
  const body = p.page.sections.map((s) => `<h2>${esc(s.h2)}</h2>` + (s.paragraphs || []).map((t) => `<p>${esc(t)}</p>`).join("") + ((s.bullets || []).length ? "<ul>" + s.bullets.map((t) => `<li>${esc(t)}</li>`).join("") + "</ul>" : "")).join("\n");
  const aside = n.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.name)}</a>`).join(" · ");
  const bySrc = new Map(n.sources.map((x) => [canon(x.url), x]));
  const wtd = (p.page.whatToDo || []).length ? G.wtdBlock(p.page.whatToDo, "editor", (p.page.whatToDoFrom || []).map((u) => bySrc.get(canon(u))).filter(Boolean)) : "";
  const rel = (p.page.related || []).length ? `<h2>Related coverage</h2><ul>${p.page.related.map((r) => `<li><a href="${r.url}">${esc(r.label)}</a></li>`).join("")}</ul>` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(n.title)} | AI Attack News</title><meta name="description" content="${esc(n.summary)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(n.title)}"><meta property="og:description" content="${esc(n.summary)}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="AI Attack News"><meta name="twitter:card" content="summary_large_image">${G.twitterSite}<meta name="twitter:title" content="${esc(n.title)}"><meta name="twitter:description" content="${esc(n.summary)}"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/news/article.css"><link rel="stylesheet" href="/assets/ticker.css"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script><script defer src="/_vercel/insights/script.js"></script>
</head>
<body><!--ticker--><div class="ticker" id="ticker" role="region" aria-label="Latest reports"><div class="tick-in" id="tickerBody"></div></div><!--/ticker-->${G.headerHtml()}<main><article><div class="topic">${esc(n.section)}</div><h1>${esc(n.title)}</h1><p class="deck">${esc(n.summary)}</p><p class="meta">AI Attack News · Published ${dates ? publicationTime(dates.published) : `<time datetime="${n.date}">${longDate(n.date)}</time>`} · Updated ${dates ? publicationTime(dates.modified) : `<time datetime="${n.updated || n.date}">${longDate(n.updated || n.date)}</time>`}</p>
${body}
${wtd}<p class="meta">Prepared by our AI editorial assistant and published after automated checks for sources, duplicates and wording. ${p.newsOnly ? "This is background coverage. It adds no attack to the incident database." : "The AI-involvement label above is our assessment of what the sources establish."} <a href="/methodology.html">How we work</a> · <a href="/corrections.html">Corrections</a></p>
<aside>Sources · ${aside}</aside></article>${rel}</main><script type="module" src="/assets/ticker.js"></script></body></html>
`;
}

export function applyProposal(p, now = new Date()) {
  if (p.upgrade !== undefined) return applyUpgrade(p, now);
  const news = J("data/news.json"), inc = J("data/incidents.json");
  const stamp = etIso(now), n = { ...p.news }, i = { ...p.incident };
  if (p.developing === true) { n.developing = true; i.developing = true; }
  n.updated = n.updated || n.date;
  n.internal = !!p.page; n.url = p.page ? `/news/${p.slug}.html` : n.sources[0].url;
  n.auto = true; n.publishedAt = stamp;
  if (p.newsOnly === true) {
    n.newsOnly = true;
  } else {
    n.incident = i.id;
    i.dateLabel = i.dateLabel || longDate(i.date).replace(/^(\w{3})\w*/, "$1");
    i.notes = i.notes || []; i.story = p.page ? n.url : null; i.disclosureDelay = i.disclosureDelay ?? null; i.location = i.location ?? null;
    i.severity = i.severity ?? null; i.activity = i.activity || "Dates not stated";
    inc.incidents.unshift(i); inc.incidents.sort((a, b) => b.date.localeCompare(a.date)); inc.count = inc.incidents.length; inc.updated = stamp;
    SAVE("data/incidents.json", inc);
  }
  news.items.unshift(n); news.items.sort((a, b) => b.date.localeCompare(a.date)); news.updated = stamp;
  SAVE("data/news.json", news);
  if (p.case) {
    const cf = J("data/cases.json"), c = { ...p.case, incident: i.id, story: p.page ? n.url : null };
    cf.cases.unshift(c); cf.cases.sort((a, b) => b.date.localeCompare(a.date) || b.confirmedOn.localeCompare(a.confirmedOn)); cf.updated = stamp; SAVE("data/cases.json", cf);
  }
  if (p.page) writeFileSync(root + `news/${p.slug}.html`, renderPage({ ...p, news: n }));
  const logPath = "data/autopublish-log.json"; const log = existsSync(root + logPath) ? J(logPath) : { entries: [] };
  log.entries.unshift({ id: n.id, at: stamp, aiLink: n.aiLink, sources: n.sources.map((s) => s.url) }); log.entries = log.entries.slice(0, 300); SAVE(logPath, log);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2); const offline = rest.includes("--offline");
  if (cmd === "developing") {
    const site = existsSync(root + "data/site.json") ? J("data/site.json") : {};
    const dv = { ...DEV_DEFAULTS, ...(site.developing || {}) };
    const list = developingReport(J("data/news.json").items, { expiryHours: dv.expiryHours });
    console.log(JSON.stringify({ expiryHours: dv.expiryHours, open: list.length, overdue: list.filter((x) => x.overdue).length, items: list }, null, 1));
    if (rest.includes("--warn")) for (const x of list.filter((y) => y.overdue)) console.log(`::warning::Developing story ${x.id} is ${x.ageHours} h old with one source; upgrade it or flag it for the owner`);
    process.exit(0);
  }
  const files = rest.filter((x) => !x.startsWith("--"));
  const run = async () => {
    let published = 0, failed = 0, held = 0; const site = existsSync(root + "data/site.json") ? J("data/site.json") : {};
    const max = (site.autoPublish && site.autoPublish.maxPerRun) || 3;
    for (const f of files) {
      let p; try { p = JSON.parse(readFileSync(f, "utf8")); } catch (e) { console.log(`REJECT ${f}: not valid JSON`); failed++; continue; }
      const r = await checkProposal(p, { offline });
      if (r.paused) { console.log("PAUSED: kill switch is on; nothing published"); process.exit(0); }
      if (r.hold) { console.log(`HOLD ${f}: ${r.reasons.join("; ")}`); held++; continue; }
      if (!r.ok) { console.log(`REJECT ${f}:\n  - ${r.reasons.join("\n  - ")}`); failed++; continue; }
      if (cmd === "check") { console.log(`PASS ${f}${r.upgrade ? " (upgrade)" : p.developing ? " (developing)" : ""}`); continue; }
      if (published >= max) { console.log(`SKIP ${f}: per-run limit ${max}`); continue; }
      applyProposal(p); published++; console.log(`APPLIED ${f}`);
    }
    console.log(`summary: published=${published} rejected=${failed} held=${held}`);
    process.exit(failed || held ? 1 : 0);
  };
  run();
}
