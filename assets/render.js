// Shared renderers: used in the browser (assets/app.js) and at build time (scripts/build.mjs).
// Pure functions: data in, HTML string out. Keep markup identical in both places.

export const AILINK = {
  confirmed:    { label: "AI role confirmed", short: "Confirmed", tone: "solid", rumor: false },
  claimed:      { label: "Victim says AI was used", short: "Claimed", tone: "half", rumor: false },
  reported:     { label: "Researcher reported", short: "Reported", tone: "half", rumor: false },
  suspected:    { label: "Suspected, unconfirmed", short: "Unconfirmed", tone: "open", rumor: true },
  unverified:   { label: "AI role unverified", short: "Unverified", tone: "open", rumor: true },
  contested:    { label: "Partly contested", short: "Contested", tone: "open", rumor: true },
  experimental: { label: "Experimental, no victim shown", short: "Experimental", tone: "open", rumor: false },
  none:         { label: "No AI link established", short: "Context", tone: "none", rumor: false }
};

export const TYPES = {
  agent: "Agent-run attack",
  assisted: "AI-assisted attack",
  malware: "AI in malware",
  "supply-chain": "AI supply chain",
  advisory: "Advisory",
  experimental: "Experimental",
  unverified: "AI role unverified",
  disruption: "Major disruption"
};

export const SEVERITY = { low: 1, medium: 2, high: 3, critical: 4 };

// Developing lane: a story out with one first-hand source, waiting for an independent second source.
export const DEV_LABEL = "Developing: one first-hand source, awaiting independent confirmation";
export function devBadge(x) {
  return x && x.developing ? '<span class="badge b-dev" title="' + esc(DEV_LABEL) + '"><i aria-hidden="true"></i>Developing</span>' : "";
}
function devNote(x) {
  return x && x.developing ? '<p class="dev-note">' + esc(DEV_LABEL) + ".</p>" : "";
}
export const LEVELS = ["low", "medium", "high", "critical"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return esc(iso);
  return MONTHS[+m[2] - 1] + " " + +m[3] + ", " + m[1];
}

export function fmtShort(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d) + " ET";
}

export function fmtStamp(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  const s = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit"
  }).format(d);
  return s + " ET";
}

// Relative time for "fresh" labels. Returns "" when the time is unknown or in the future.
export function ago(iso, now) {
  const m = Math.round(((now == null ? Date.now() : now) - new Date(iso).getTime()) / 60000);
  if (!isFinite(m) || m < 0) return "";
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  const h = Math.round(m / 60);
  if (h < 48) return h + " h ago";
  return Math.round(h / 24) + " days ago";
}

// A <time> that the page upgrades to "12 min ago" and keeps ticking. The text it ships with is the absolute time.
// `pre` is a label kept in front of the time ("Published "), also when the page re-renders the relative text.
export function relTime(iso, text, pre) {
  return '<time data-rel' + (pre ? ' data-pre="' + esc(pre) + '"' : "") + ' datetime="' + esc(iso) + '" title="' + esc(fmtStamp(iso)) + '">' + (pre || "") + (text || fmtShort(iso)) + "</time>";
}

function host(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
}


export const LEAD_WINDOW_HOURS = 24;
export const LEAD_QUALITY = { confirmed: true, claimed: true };

// Milliseconds for a story's "when it landed" time. publishedAt is preferred; date-only is treated as noon UTC.
export function storyTime(n) {
  if (n && n.publishedAt) {
    const t = Date.parse(n.publishedAt);
    if (isFinite(t)) return t;
  }
  if (n && n.date) {
    const raw = n.date;
    const t = Date.parse(/T/.test(raw) ? raw : raw + "T12:00:00Z");
    if (isFinite(t)) return t;
  }
  return 0;
}

export function sortNews(items) {
  return (items || []).slice().sort((a, b) => storyTime(b) - storyTime(a) || String(b.date || "").localeCompare(String(a.date || "")));
}

export function isHighImportance(n) {
  if (n && LEAD_QUALITY[n.aiLink]) return true;
  return (SEVERITY[n && n.severity] || 0) >= 3;
}

// Newest high-importance story in the last 24 hours (confirmed/claimed or high/critical severity).
// If none qualify, the newest story in the window; if the window is empty, the newest story overall.
export function selectLead(items, now, opts) {
  const windowMs = ((opts && opts.windowHours) || LEAD_WINDOW_HOURS) * 3600000;
  const t = now == null ? Date.now() : (typeof now === "number" ? now : new Date(now).getTime());
  const list = (items || []).filter((x) => storyTime(x));
  if (!list.length) return null;
  const inWindow = list.filter((x) => {
    const age = t - storyTime(x);
    return age >= 0 && age <= windowMs;
  });
  const important = inWindow.filter(isHighImportance);
  const pool = important.length ? important : (inWindow.length ? inWindow : list);
  return pool.slice().sort((a, b) => {
    const dt = storyTime(b) - storyTime(a);
    if (dt) return dt;
    const rank = (x) => (x.aiLink === "confirmed" ? 2 : x.aiLink === "claimed" ? 1 : 0);
    if (rank(b) !== rank(a)) return rank(b) - rank(a);
    return (SEVERITY[b.severity] || 0) - (SEVERITY[a.severity] || 0);
  })[0] || null;
}

export function formerLeads(items, leadId, limit) {
  // Previous highlights: confirmed or claimed only. High severity alone does not qualify a rumor.
  return sortNews(items).filter((x) => x.id !== leadId && LEAD_QUALITY[x.aiLink] && !x.developing).slice(0, limit || 5);
}

// Copy target and severity from a linked incident when the story itself does not have them. Never invents values.
export function withIncidentFacts(items, incidents) {
  const byId = Object.create(null);
  for (const i of incidents || []) if (i && i.id) byId[i.id] = i;
  return (items || []).map((n) => {
    const inc = n.incident && byId[n.incident];
    if (!inc) return n;
    const extra = {};
    if (!n.target && inc.target) extra.target = inc.target;
    if (!n.severity && inc.severity && SEVERITY[inc.severity]) extra.severity = inc.severity;
    return Object.keys(extra).length ? Object.assign({}, n, extra) : n;
  });
}

// Truncate an existing summary or label to one scannable line. Does not rewrite the wording.
export function oneLine(text, max) {
  const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  const cap = max || 148;
  if (!s) return "";
  if (s.length <= cap) return s;
  const cut = s.slice(0, cap);
  const sp = cut.lastIndexOf(" ");
  return (sp > cap * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:\s]+$/, "") + "\u2026";
}

function sevPill(level) {
  if (!level || !SEVERITY[level]) return "";
  const label = level.charAt(0).toUpperCase() + level.slice(1);
  return '<span class="sev-pill">' + meter(level) + esc(label) + "</span>";
}

// Prefer the clause before a semicolon or colon so "who was hit" stays scannable. Wording is unchanged.
export function shortTarget(text, max) {
  const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!s) return "";
  const cap = max || 48;
  const clause = s.split(/[;:(]/)[0].trim();
  if (clause.length >= 8 && clause.length <= cap) return clause;
  return oneLine(s, cap);
}

function whoHit(n) {
  if (!n || !n.target) return "";
  return '<span class="who" title="' + esc(n.target) + '">' + esc(shortTarget(n.target, 48)) + "</span>";
}

function storyWhen(n) {
  return n.publishedAt
    ? relTime(n.publishedAt, "", "Published ")
    : '<time datetime="' + esc(n.date) + '">' + fmtDate(n.date) + "</time>";
}

export function badge(link) {
  const a = AILINK[link] || AILINK.none;
  return '<span class="badge b-' + a.tone + '" title="' + esc(a.label) + '"><i aria-hidden="true"></i>' + esc(a.short) + "</span>";
}

function ext(url, text, cls) {
  return '<a' + (cls ? ' class="' + cls + '"' : "") + ' href="' + esc(url) + '" rel="noopener" target="_blank">' + esc(text) + "</a>";
}

export function meter(level, big) {
  const n = SEVERITY[level] || 0;
  let out = '<span class="meter' + (big ? " meter-lg" : "") + '" aria-hidden="true">';
  for (let i = 1; i <= 4; i++) out += '<i class="' + (i <= n ? "on l" + n : "") + '"></i>';
  return out + "</span>";
}

export function renderThreat(t) {
  const lvl = LEVELS.includes(t.level) ? t.level : "medium";
  const label = lvl.charAt(0).toUpperCase() + lvl.slice(1);
  const reviewed = t.reviewedAt || t.updated;
  let h = '<div class="threat-strip"><div class="threat-line">';
  h += '<p class="eyebrow">AI threat level</p>';
  h += '<strong class="threat-word l-' + lvl + '" aria-label="Threat level: ' + label + '">' + label + "</strong>";
  h += meter(lvl, false);
  if (reviewed) h += '<p class="threat-stamp">Assessment reviewed ' + relTime(reviewed) + "</p>";
  h += "</div>";
  h += '<details class="threat-why"><summary>Why?</summary>';
  if (t.headline) h += '<p class="threat-head">' + esc(t.headline) + "</p>";
  if (t.summary) h += '<p class="threat-sum">' + esc(t.summary) + "</p>";
  h += '<ol class="reasons">';
  for (const r of t.reasons || []) {
    h += '<li><span class="tag' + (r.label === "Confirmed" ? "" : " tag-open") + '">' + esc(r.label) + "</span> " + esc(r.text) + " " + ext(r.source.url, r.source.name + " ↗", "src") + "</li>";
  }
  h += '</ol><p class="fine"><a href="/methodology.html">How we set the level</a></p></details></div>';
  return h;
}

export function aiLinked(i) {
  return i.aiLink && i.aiLink !== "none" && i.aiLink !== "experimental";
}

export function stats(incidents, now = Date.now()) {
  // Record dates are calendar dates. Count today and the previous six days in New York.
  const today = new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"}).format(new Date(now));
  const start = new Date(Date.parse(today + "T00:00:00Z") - 6 * 864e5).toISOString().slice(0, 10);
  const week = incidents.filter((i) => i.date >= start && i.date <= today && aiLinked(i));
  const urls = new Set();
  incidents.forEach((i) => (i.sources || []).forEach((s) => urls.add(s.url)));
  const countries = new Set(incidents.filter((i) => i.location).map((i) => i.location.label));
  return {
    week: week.length,
    weekConfirmed: week.filter((i) => i.aiLink === "confirmed" && !i.developing).length,
    total: incidents.length,
    sources: urls.size,
    countries: countries.size
  };
}

export function renderStats(s) {
  const cell = (v, l) => '<div class="stat"><span class="stat-v">' + v + '</span><span class="stat-l">' + l + "</span></div>";
  return cell(s.week, "reports of possible or confirmed AI use, last 7 days") +
    cell(s.weekConfirmed, "with AI role confirmed") +
    cell(s.total, "records in the database") +
    cell(s.sources, "distinct source URLs");
}

function storyLink(n) {
  return n.internal ? '<a href="' + esc(n.url) + '">' + esc(n.title) + "</a>" : ext(n.url, n.title);
}

function sourceChips(list, max) {
  return (list || []).slice(0, max || 3).map((s) => ext(s.url, (s.name || s.label) + " ↗", "chip")).join("");
}

export function renderLead(n) {
  if (!n) return "";
  const dek = oneLine(n.summary);
  return '<p class="lead-kicker"><span class="eyebrow">' + (n.newsOnly ? esc(n.section) : "Lead story") + '</span>' + devBadge(n) + (n.newsOnly ? "" : badge(n.aiLink) + sevPill(n.severity) + whoHit(n)) + storyWhen(n) + "</p>" +
    '<h1 class="lead-title">' + storyLink(n) + "</h1>" +
    (dek ? '<p class="lead-dek">' + esc(dek) + "</p>" : "") + devNote(n);
}

export function feedItem(n) {
  const dek = oneLine(n.summary);
  return '<li class="story' + (n.developing ? " is-dev" : "") + '" data-ai="' + esc(n.aiLink || "none") + '">' +
    '<div class="story-meta">' + storyWhen(n) + devBadge(n) + (n.newsOnly ? "" : badge(n.aiLink) + sevPill(n.severity) + whoHit(n)) +
    (n.section ? '<span class="story-sec">' + esc(n.section) + "</span>" : "") + "</div>" +
    '<h3 class="story-title">' + storyLink(n) + "</h3>" +
    (dek ? '<p class="story-sum">' + esc(dek) + "</p>" : "") + devNote(n) +
    "</li>";
}

// Broadcast ticker: newest headlines in a scrolling bar, used on every page.
export const TICKER_COUNT = 12;
export const TICKER_BREAKING_MS = 2 * 3600000;

export function tickerItems(items, n) {
  return (items || []).filter((x) => x.publishedAt || x.date).slice().sort((a, b) => {
    const ta = Date.parse(a.publishedAt || a.date) || 0;
    const tb = Date.parse(b.publishedAt || b.date) || 0;
    return tb - ta;
  }).slice(0, n || TICKER_COUNT);
}

function tickerEligible(n) {
  return !!n.publishedAt && !n.newsOnly && !["none", "experimental"].includes(n.aiLink);
}

export function tickerTimestampFresh(iso, now = Date.now()) {
  const ms = now - Date.parse(iso);
  return isFinite(ms) && ms >= 0 && ms < TICKER_BREAKING_MS;
}

export function tickerFresh(items, now) {
  const t = now == null ? Date.now() : now;
  return tickerItems(items, TICKER_COUNT).some((x) => {
    return tickerEligible(x) && tickerTimestampFresh(x.publishedAt, t);
  });
}

export function tickerTag(link) {
  return (AILINK[link] || AILINK.none).short.toUpperCase();
}

export function tickerItemHtml(n, now, { absolute = false } = {}) {
  const label = n.publishedAt ? ((!absolute && ago(n.publishedAt, now)) || fmtShort(n.publishedAt)) : fmtDate(n.date);
  const when = n.publishedAt
    ? relTime(n.publishedAt, label)
    : '<time datetime="' + esc(n.date) + '">' + fmtDate(n.date) + "</time>";
  const inner = (n.developing ? '<span class="tick-tag tick-dev" title="' + esc(DEV_LABEL) + '">DEVELOPING</span>' : "") +
    '<span class="tick-tag">' + esc(n.newsOnly ? (n.section || "News").toUpperCase() : tickerTag(n.aiLink)) + "</span>" +
    '<span class="tick-when">' + when + "</span>" +
    '<span class="tick-hl">' + esc(n.title) + "</span>";
  const extra = n.internal ? "" : ' rel="noopener" target="_blank"';
  return '<a class="tick-item" href="' + esc(n.url || "#") + '"' + (tickerEligible(n) ? ' data-breaking-eligible' : "") + extra + ">" + inner + "</a>";
}

export function tickerLine(n, now) {
  return tickerItemHtml(n, now);
}

export function countRecent(items, hours, now) {
  const t = (now == null ? Date.now() : now) - hours * 3600000;
  return items.filter((x) => x.publishedAt && new Date(x.publishedAt).getTime() >= t).length;
}

// The static fallback deliberately says Latest and uses publication dates, never the build clock.
export function renderTicker(items, now, { absolute = false } = {}) {
  const list = tickerItems(items, TICKER_COUNT);
  if (!list.length) return "";
  const fresh = !absolute && tickerFresh(list, now);
  const bug = fresh
    ? '<span class="tick-bug is-breaking"><span class="tick-dot-live" aria-hidden="true"></span>Breaking</span>'
    : '<span class="tick-bug"><span class="tick-dot-live" aria-hidden="true"></span>Latest</span>';
  const sep = '<span class="tick-sep" aria-hidden="true">•</span>';
  const seq = list.map((n) => tickerItemHtml(n, now, { absolute })).join(sep);
  const clone = seq.replace(/<a /g, '<a tabindex="-1" ');
  return bug +
    '<div class="tick-view">' +
      '<div class="tick-track" id="tickTrack">' +
        '<div class="tick-seq">' + seq + "</div>" +
        '<div class="tick-seq" aria-hidden="true">' + clone + "</div>" +
      "</div>" +
    "</div>";
}

export function paintTickerTimes(root, now = Date.now()) {
  root.querySelectorAll("time[data-rel]").forEach((t) => {
    const iso = t.getAttribute("datetime");
    if (!iso) return;
    const age = now - Date.parse(iso);
    t.textContent = (age >= 0 && age < 48 * 3600000 && ago(iso, now)) || fmtShort(iso);
    t.title = fmtStamp(iso) || t.title;
  });
  // Also works from baked links if the data fetch fails; clock-only changes
  // must expire Breaking even when the story IDs have not changed.
  const fresh = Array.from(root.querySelectorAll(".tick-item[data-breaking-eligible] time[data-rel]"))
    .some((t) => tickerTimestampFresh(t.getAttribute("datetime"), now));
  const bug = root.querySelector(".tick-bug");
  if (bug) {
    bug.classList.toggle("is-breaking", fresh);
    bug.lastChild.textContent = fresh ? "Breaking" : "Latest";
  }
  root.setAttribute("aria-label", fresh ? "Breaking news" : "Latest reports");
}

export function filterFeed(items, f) {
  if (f === "confirmed") return items.filter((n) => n.aiLink === "confirmed" && !n.developing);
  if (f === "unconfirmed") return items.filter((n) => (AILINK[n.aiLink] || {}).rumor || n.aiLink === "claimed" || n.aiLink === "reported");
  if (f === "context") return items.filter((n) => !n.aiLink || n.aiLink === "none");
  return items;
}

export function renderFeed(items, f, limit, excludeId) {
  const list = sortNews(filterFeed(items, f)).filter((n) => !excludeId || n.id !== excludeId);
  return list.slice(0, limit || 12).map(feedItem).join("");
}

export function renderPrevious(items, leadId) {
  const list = formerLeads(items, leadId, 5);
  if (!list.length) return "";
  return '<div class="sec-head"><h2 id="prevH">Previous top stories</h2></div><ol class="prev-list">' +
    list.map((n) =>
      '<li class="prev-item">' + (n.newsOnly ? '<span class="badge b-none">' + esc(n.section) + '</span>' : badge(n.aiLink)) + '<div><h3 class="prev-title">' + storyLink(n) + "</h3>" +
      '<p class="prev-meta">' + (n.publishedAt ? relTime(n.publishedAt) : '<time datetime="' + esc(n.date) + '">' + fmtDate(n.date) + "</time>") +
      (n.target ? '<span class="who" title="' + esc(n.target) + '">' + esc(shortTarget(n.target, 48)) + "</span>" : "") + "</p></div></li>"
    ).join("") + "</ol>";
}

export function dbRow(i) {
  const a = AILINK[i.aiLink] || AILINK.none;
  const sev = i.severity ? '<span class="sev">' + meter(i.severity) + '<span>' + esc(i.severity.charAt(0).toUpperCase() + i.severity.slice(1)) + "</span></span>" : '<span class="sev sev-na">Not rated</span>';
  let h = '<details class="rec" id="rec-' + esc(i.id) + '" data-id="' + esc(i.id) + '" data-type="' + esc(i.type) + '" data-ai="' + esc(i.aiLink) + '" data-sev="' + (SEVERITY[i.severity] || 0) + '" data-date="' + esc(i.date) + '">';
  h += '<summary><span class="rec-date">' + esc(i.dateLabel || fmtDate(i.date)) + '</span><span class="rec-title">' + esc(i.title) + '</span><span class="rec-type">' + esc(TYPES[i.type] || i.type) + "</span>" + devBadge(i) + badge(i.aiLink) + sev + "</summary>";
  h += '<div class="rec-body"><p>' + esc(i.summary) + "</p>";
  for (const n of i.notes || []) h += '<p class="note">' + esc(n) + "</p>";
  h += "<dl>";
  const row = (k, v) => (v ? "<div><dt>" + k + "</dt><dd>" + esc(v) + "</dd></div>" : "");
  h += row("Target", i.target) + row("Location", i.location ? i.location.label : "Not established") + row("Activity", i.activity) + row("Status", i.status) + row("AI role", i.aiRole + " · " + a.label) + row("Disclosure delay", i.disclosureDelay);
  h += "</dl>";
  h += '<div class="meta-row">' + (i.story ? '<a class="chip chip-int" href="' + esc(i.story) + '">Our report</a>' : "") + sourceChips(i.sources, 6) + "</div></div></details>";
  return h;
}

export function renderDb(list) {
  return list.map(dbRow).join("");
}

export const DOTS = "M375 25h0M385 25h0M395 25h0M405 25h0M415 25h0M365 35h0M375 35h0M385 35h0M395 35h0M405 35h0M415 35h0M425 35h0M435 35h0M775 35h0M785 35h0M355 45h0M365 45h0M375 45h0M385 45h0M395 45h0M405 45h0M415 45h0M425 45h0M435 45h0M755 45h0M765 45h0M775 45h0M785 45h0M795 45h0M805 45h0M815 45h0M825 45h0M835 45h0M55 55h0M65 55h0M75 55h0M85 55h0M95 55h0M105 55h0M115 55h0M125 55h0M135 55h0M145 55h0M155 55h0M165 55h0M195 55h0M205 55h0M215 55h0M225 55h0M235 55h0M355 55h0M365 55h0M375 55h0M385 55h0M395 55h0M405 55h0M415 55h0M545 55h0M555 55h0M565 55h0M575 55h0M585 55h0M595 55h0M605 55h0M715 55h0M725 55h0M735 55h0M745 55h0M755 55h0M765 55h0M775 55h0M785 55h0M795 55h0M805 55h0M815 55h0M825 55h0M835 55h0M845 55h0M855 55h0M865 55h0M875 55h0M885 55h0M895 55h0M905 55h0M915 55h0M925 55h0M935 55h0M945 55h0M35 65h0M45 65h0M55 65h0M65 65h0M75 65h0M85 65h0M95 65h0M105 65h0M115 65h0M125 65h0M135 65h0M145 65h0M155 65h0M165 65h0M175 65h0M185 65h0M195 65h0M205 65h0M215 65h0M225 65h0M235 65h0M285 65h0M355 65h0M365 65h0M375 65h0M385 65h0M395 65h0M535 65h0M545 65h0M555 65h0M565 65h0M575 65h0M585 65h0M595 65h0M605 65h0M615 65h0M625 65h0M635 65h0M645 65h0M655 65h0M665 65h0M675 65h0M685 65h0M695 65h0M705 65h0M715 65h0M725 65h0M735 65h0M745 65h0M755 65h0M765 65h0M775 65h0M785 65h0M795 65h0M805 65h0M815 65h0M825 65h0M835 65h0M845 65h0M855 65h0M865 65h0M875 65h0M885 65h0M895 65h0M905 65h0M915 65h0M925 65h0M935 65h0M945 65h0M955 65h0M965 65h0M975 65h0M985 65h0M45 75h0M75 75h0M85 75h0M95 75h0M105 75h0M115 75h0M125 75h0M135 75h0M145 75h0M155 75h0M165 75h0M175 75h0M185 75h0M195 75h0M205 75h0M215 75h0M225 75h0M235 75h0M285 75h0M295 75h0M305 75h0M375 75h0M525 75h0M535 75h0M545 75h0M555 75h0M565 75h0M575 75h0M585 75h0M595 75h0M605 75h0M615 75h0M625 75h0M635 75h0M645 75h0M655 75h0M665 75h0M675 75h0M685 75h0M695 75h0M705 75h0M715 75h0M725 75h0M735 75h0M745 75h0M755 75h0M765 75h0M775 75h0M785 75h0M795 75h0M805 75h0M815 75h0M825 75h0M835 75h0M845 75h0M855 75h0M865 75h0M875 75h0M885 75h0M895 75h0M905 75h0M915 75h0M925 75h0M935 75h0M945 75h0M955 75h0M965 75h0M975 75h0M125 85h0M135 85h0M145 85h0M155 85h0M165 85h0M175 85h0M185 85h0M195 85h0M205 85h0M215 85h0M225 85h0M235 85h0M245 85h0M275 85h0M285 85h0M295 85h0M305 85h0M315 85h0M325 85h0M485 85h0M525 85h0M535 85h0M545 85h0M555 85h0M565 85h0M575 85h0M585 85h0M595 85h0M605 85h0M615 85h0M625 85h0M635 85h0M645 85h0M655 85h0M665 85h0M675 85h0M685 85h0M695 85h0M705 85h0M715 85h0M725 85h0M735 85h0M745 85h0M755 85h0M765 85h0M775 85h0M785 85h0M795 85h0M805 85h0M815 85h0M825 85h0M835 85h0M845 85h0M855 85h0M865 85h0M875 85h0M885 85h0M895 85h0M905 85h0M915 85h0M925 85h0M935 85h0M945 85h0M145 95h0M155 95h0M165 95h0M175 95h0M185 95h0M195 95h0M205 95h0M215 95h0M225 95h0M235 95h0M245 95h0M255 95h0M265 95h0M275 95h0M285 95h0M295 95h0M305 95h0M315 95h0M325 95h0M475 95h0M485 95h0M515 95h0M525 95h0M535 95h0M545 95h0M555 95h0M565 95h0M575 95h0M585 95h0M595 95h0M605 95h0M615 95h0M625 95h0M635 95h0M645 95h0M655 95h0M665 95h0M675 95h0M685 95h0M695 95h0M705 95h0M715 95h0M725 95h0M735 95h0M745 95h0M755 95h0M765 95h0M775 95h0M785 95h0M795 95h0M805 95h0M815 95h0M825 95h0M835 95h0M845 95h0M855 95h0M865 95h0M875 95h0M885 95h0M895 95h0M905 95h0M915 95h0M925 95h0M935 95h0M155 105h0M165 105h0M175 105h0M185 105h0M195 105h0M205 105h0M215 105h0M225 105h0M235 105h0M245 105h0M255 105h0M265 105h0M275 105h0M285 105h0M295 105h0M305 105h0M505 105h0M515 105h0M525 105h0M535 105h0M545 105h0M555 105h0M565 105h0M575 105h0M585 105h0M595 105h0M605 105h0M615 105h0M625 105h0M635 105h0M645 105h0M655 105h0M665 105h0M675 105h0M685 105h0M695 105h0M705 105h0M715 105h0M725 105h0M735 105h0M745 105h0M755 105h0M765 105h0M775 105h0M785 105h0M795 105h0M805 105h0M815 105h0M825 105h0M835 105h0M845 105h0M855 105h0M865 105h0M875 105h0M885 105h0M165 115h0M175 115h0M185 115h0M195 115h0M205 115h0M215 115h0M225 115h0M235 115h0M245 115h0M255 115h0M265 115h0M275 115h0M285 115h0M295 115h0M305 115h0M485 115h0M495 115h0M505 115h0M515 115h0M525 115h0M535 115h0M545 115h0M555 115h0M565 115h0M575 115h0M585 115h0M595 115h0M605 115h0M615 115h0M625 115h0M635 115h0M645 115h0M655 115h0M665 115h0M675 115h0M685 115h0M695 115h0M705 115h0M715 115h0M725 115h0M735 115h0M745 115h0M755 115h0M765 115h0M775 115h0M785 115h0M795 115h0M805 115h0M815 115h0M825 115h0M835 115h0M845 115h0M855 115h0M865 115h0M875 115h0M885 115h0M165 125h0M175 125h0M185 125h0M195 125h0M205 125h0M215 125h0M225 125h0M235 125h0M245 125h0M255 125h0M265 125h0M275 125h0M285 125h0M295 125h0M475 125h0M485 125h0M495 125h0M505 125h0M545 125h0M555 125h0M565 125h0M575 125h0M585 125h0M595 125h0M605 125h0M615 125h0M625 125h0M635 125h0M645 125h0M655 125h0M665 125h0M675 125h0M685 125h0M695 125h0M705 125h0M715 125h0M725 125h0M735 125h0M745 125h0M755 125h0M765 125h0M775 125h0M785 125h0M795 125h0M805 125h0M815 125h0M825 125h0M835 125h0M845 125h0M855 125h0M165 135h0M175 135h0M185 135h0M195 135h0M205 135h0M215 135h0M225 135h0M235 135h0M245 135h0M255 135h0M265 135h0M275 135h0M285 135h0M475 135h0M485 135h0M495 135h0M565 135h0M575 135h0M585 135h0M595 135h0M605 135h0M615 135h0M625 135h0M635 135h0M645 135h0M655 135h0M665 135h0M675 135h0M685 135h0M695 135h0M705 135h0M715 135h0M725 135h0M735 135h0M745 135h0M755 135h0M765 135h0M775 135h0M785 135h0M795 135h0M805 135h0M815 135h0M825 135h0M835 135h0M845 135h0M885 135h0M175 145h0M185 145h0M195 145h0M205 145h0M215 145h0M225 145h0M235 145h0M245 145h0M255 145h0M265 145h0M275 145h0M485 145h0M495 145h0M505 145h0M515 145h0M525 145h0M535 145h0M605 145h0M615 145h0M625 145h0M635 145h0M645 145h0M655 145h0M665 145h0M675 145h0M685 145h0M695 145h0M705 145h0M715 145h0M725 145h0M735 145h0M745 145h0M755 145h0M765 145h0M775 145h0M785 145h0M795 145h0M805 145h0M815 145h0M825 145h0M835 145h0M185 155h0M195 155h0M205 155h0M215 155h0M225 155h0M235 155h0M245 155h0M275 155h0M475 155h0M485 155h0M495 155h0M505 155h0M515 155h0M525 155h0M535 155h0M545 155h0M555 155h0M565 155h0M575 155h0M585 155h0M595 155h0M605 155h0M615 155h0M625 155h0M635 155h0M645 155h0M655 155h0M665 155h0M675 155h0M685 155h0M695 155h0M705 155h0M715 155h0M725 155h0M735 155h0M745 155h0M755 155h0M765 155h0M775 155h0M785 155h0M795 155h0M805 155h0M815 155h0M825 155h0M195 165h0M205 165h0M215 165h0M225 165h0M275 165h0M465 165h0M475 165h0M485 165h0M495 165h0M505 165h0M515 165h0M525 165h0M535 165h0M545 165h0M555 165h0M565 165h0M575 165h0M585 165h0M595 165h0M605 165h0M615 165h0M625 165h0M635 165h0M645 165h0M655 165h0M665 165h0M675 165h0M685 165h0M695 165h0M705 165h0M715 165h0M725 165h0M735 165h0M745 165h0M755 165h0M765 165h0M775 165h0M785 165h0M795 165h0M805 165h0M815 165h0M825 165h0M205 175h0M215 175h0M225 175h0M455 175h0M465 175h0M475 175h0M485 175h0M495 175h0M505 175h0M515 175h0M525 175h0M535 175h0M545 175h0M555 175h0M565 175h0M575 175h0M585 175h0M595 175h0M605 175h0M615 175h0M625 175h0M635 175h0M645 175h0M655 175h0M695 175h0M705 175h0M715 175h0M725 175h0M735 175h0M745 175h0M755 175h0M765 175h0M775 175h0M785 175h0M795 175h0M805 175h0M225 185h0M235 185h0M245 185h0M255 185h0M455 185h0M465 185h0M475 185h0M485 185h0M495 185h0M505 185h0M515 185h0M525 185h0M535 185h0M545 185h0M555 185h0M565 185h0M575 185h0M585 185h0M595 185h0M605 185h0M615 185h0M625 185h0M635 185h0M645 185h0M705 185h0M715 185h0M725 185h0M765 185h0M775 185h0M785 185h0M795 185h0M805 185h0M255 195h0M265 195h0M455 195h0M465 195h0M475 195h0M485 195h0M495 195h0M505 195h0M515 195h0M525 195h0M535 195h0M545 195h0M555 195h0M565 195h0M575 195h0M585 195h0M595 195h0M605 195h0M625 195h0M715 195h0M775 195h0M785 195h0M795 195h0M265 205h0M275 205h0M295 205h0M305 205h0M315 205h0M465 205h0M475 205h0M485 205h0M495 205h0M505 205h0M515 205h0M525 205h0M535 205h0M545 205h0M555 205h0M565 205h0M575 205h0M585 205h0M595 205h0M605 205h0M615 205h0M625 205h0M635 205h0M715 205h0M775 205h0M785 205h0M795 205h0M295 215h0M305 215h0M315 215h0M325 215h0M335 215h0M345 215h0M475 215h0M485 215h0M495 215h0M505 215h0M515 215h0M525 215h0M535 215h0M545 215h0M555 215h0M565 215h0M575 215h0M585 215h0M595 215h0M605 215h0M615 215h0M625 215h0M835 215h0M285 225h0M295 225h0M305 225h0M315 225h0M325 225h0M335 225h0M345 225h0M355 225h0M525 225h0M535 225h0M545 225h0M555 225h0M565 225h0M575 225h0M585 225h0M595 225h0M605 225h0M615 225h0M815 225h0M825 225h0M285 235h0M295 235h0M305 235h0M315 235h0M325 235h0M335 235h0M345 235h0M355 235h0M365 235h0M535 235h0M545 235h0M555 235h0M565 235h0M575 235h0M585 235h0M595 235h0M605 235h0M805 235h0M815 235h0M825 235h0M835 235h0M865 235h0M875 235h0M285 245h0M295 245h0M305 245h0M315 245h0M325 245h0M335 245h0M345 245h0M355 245h0M365 245h0M375 245h0M385 245h0M545 245h0M555 245h0M565 245h0M575 245h0M585 245h0M595 245h0M605 245h0M885 245h0M895 245h0M905 245h0M285 255h0M295 255h0M305 255h0M315 255h0M325 255h0M335 255h0M345 255h0M355 255h0M365 255h0M375 255h0M385 255h0M395 255h0M535 255h0M545 255h0M555 255h0M565 255h0M575 255h0M585 255h0M595 255h0M605 255h0M295 265h0M305 265h0M315 265h0M325 265h0M335 265h0M345 265h0M355 265h0M365 265h0M375 265h0M385 265h0M535 265h0M545 265h0M555 265h0M565 265h0M575 265h0M585 265h0M595 265h0M605 265h0M625 265h0M855 265h0M865 265h0M875 265h0M895 265h0M305 275h0M315 275h0M325 275h0M335 275h0M345 275h0M355 275h0M365 275h0M375 275h0M385 275h0M545 275h0M555 275h0M565 275h0M575 275h0M585 275h0M595 275h0M605 275h0M625 275h0M635 275h0M845 275h0M855 275h0M865 275h0M875 275h0M885 275h0M895 275h0M315 285h0M325 285h0M335 285h0M345 285h0M355 285h0M365 285h0M375 285h0M385 285h0M545 285h0M555 285h0M565 285h0M575 285h0M585 285h0M595 285h0M625 285h0M825 285h0M835 285h0M845 285h0M855 285h0M865 285h0M875 285h0M885 285h0M895 285h0M905 285h0M915 285h0M925 285h0M305 295h0M315 295h0M325 295h0M335 295h0M345 295h0M355 295h0M365 295h0M545 295h0M555 295h0M565 295h0M575 295h0M585 295h0M815 295h0M825 295h0M835 295h0M845 295h0M855 295h0M865 295h0M875 295h0M885 295h0M895 295h0M905 295h0M915 295h0M925 295h0M305 305h0M315 305h0M325 305h0M335 305h0M345 305h0M355 305h0M545 305h0M555 305h0M565 305h0M575 305h0M585 305h0M825 305h0M835 305h0M845 305h0M855 305h0M865 305h0M875 305h0M885 305h0M895 305h0M905 305h0M915 305h0M305 315h0M315 315h0M325 315h0M335 315h0M345 315h0M355 315h0M555 315h0M565 315h0M575 315h0M825 315h0M835 315h0M845 315h0M855 315h0M865 315h0M875 315h0M885 315h0M895 315h0M905 315h0M915 315h0M305 325h0M315 325h0M325 325h0M335 325h0M895 325h0M905 325h0M915 325h0M985 325h0M305 335h0M315 335h0M325 335h0M975 335h0M295 345h0M305 345h0M315 345h0M965 345h0M295 355h0M305 355h0M315 355h0M305 365h0";

export function project(lon, lat) {
  return [Math.round((lon + 180) / 360 * 1000), Math.round(227.5 - 2.5 * lat)];
}

export function renderMap(incidents) {
  const by = {};
  for (const i of incidents) {
    if (!i.location) continue;
    const k = i.location.label;
    by[k] = by[k] || { label: k, lon: i.location.lon, lat: i.location.lat, n: 0, ai: 0 };
    by[k].n++;
    if (aiLinked(i)) by[k].ai++;
  }
  const places = Object.values(by).sort((a, b) => b.n - a.n);
  let svg = '<svg class="map" viewBox="0 30 1000 330" role="img" aria-labelledby="mapTitle mapDesc"><title id="mapTitle">Incident locations</title><desc id="mapDesc">' +
    esc(places.map((p) => p.label + ": " + p.n + " records, " + p.ai + " AI-linked").join("; ")) + '</desc><path class="dots" d="' + DOTS + '"/>';
  for (const p of places) {
    const [x, y] = project(p.lon, p.lat);
    const r = 5 + Math.sqrt(p.n) * 3;
    svg += '<g class="pin' + (p.ai ? " pin-ai" : "") + '" transform="translate(' + x + "," + y + ')"><circle class="halo" r="' + (r + 7).toFixed(1) + '"/><circle r="' + r.toFixed(1) + '"/></g>';
  }
  svg += "</svg>";
  let list = '<ul class="places">';
  for (const p of places) list += '<li><span class="pl-dot' + (p.ai ? " pl-ai" : "") + '" aria-hidden="true"></span>' + esc(p.label) + '<span class="pl-n">' + p.n + (p.ai ? " · " + p.ai + " AI-linked" : "") + "</span></li>";
  list += "</ul>";
  return svg + list;
}

export function renderScale(t) {
  return (t.scale || []).map((s) =>
    '<div class="scale-cell' + (s.level === t.level ? " cur" : "") + '"><b>' + meter(s.level) + esc(s.label) +
    (s.level === t.level ? '<span class="now">Now</span>' : "") + "</b>" + esc(s.text) + "</div>").join("");
}

export function countLabel(shown, total) {
  return shown === total ? total + " records" : "Showing " + shown + " of " + total + " records";
}

export function renderBriefs(items, leadId, n) {
  const lead = items.find((x) => x.id === leadId) || {};
  const list = items.filter((x) => x.id !== leadId && !(lead.incident && x.incident === lead.incident)).slice(0, n || 4);
  return '<p class="eyebrow">Also developing</p><ul class="briefs-list">' + list.map((x) =>
    '<li><time datetime="' + esc(x.date) + '">' + fmtDate(x.date).replace(/, \d{4}$/, "") + '</time><span class="brief-t">' + storyLink(x) + "</span>" + devBadge(x) + badge(x.aiLink) + "</li>").join("") + "</ul>";
}
