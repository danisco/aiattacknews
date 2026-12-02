import { renderThreat, renderStats, stats, renderLead, renderFeed, filterFeed, renderDb, renderMap, renderScale, renderBriefs, countLabel, fmtStamp, fmtShort, SEVERITY, ago, tickerItems, tickerLine, countRecent } from "/assets/render.js";

const $ = (s) => document.querySelector(s);
const state = { feed: "all", limit: 12, news: null, inc: null, threat: null, updated: $("#updatedAt")?.getAttribute("datetime") };

async function getJSON(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(path + " " + r.status);
  return r.json();
}

function paintUpdated() {
  const t = $("#updatedAt");
  if (!t || !state.updated) return;
  t.setAttribute("datetime", state.updated);
  const rel = ago(state.updated);
  t.textContent = rel || fmtShort(state.updated);
  t.title = fmtStamp(state.updated);
  paintTimes();
}

// Every <time data-rel> reads "12 min ago" and keeps ticking; older than two days it keeps its absolute time.
function paintTimes() {
  document.querySelectorAll("time[data-rel]").forEach((t) => {
    const iso = t.getAttribute("datetime");
    if (Date.now() - new Date(iso).getTime() < 48 * 3600000) { const r = ago(iso); if (r) t.textContent = r; }
  });
}

// Ticker: newest reports, one at a time. Pauses on hover and focus; stays still for reduced-motion users.
const tick = { i: 0, timer: null, paused: false };
function paintTicker() {
  const line = $("#tickLine");
  if (!line || !state.news) return;
  const list = tickerItems(state.news.items, 5);
  if (!list.length) return;
  tick.i = tick.i % list.length;
  line.innerHTML = tickerLine(list[tick.i]);
  const n = countRecent(state.news.items, 24);
  $("#tickCount").textContent = n ? n + (n === 1 ? " new report" : " new reports") + " in 24 h" : "";
  paintTimes();
}
function stepTicker() {
  if (tick.paused || document.visibilityState !== "visible" || !state.news) return;
  const line = $("#tickLine");
  const list = tickerItems(state.news.items, 5);
  if (!line || list.length < 2) return;
  line.classList.add("out");
  setTimeout(() => { tick.i = (tick.i + 1) % list.length; paintTicker(); line.classList.remove("out"); }, 220);
}

function paintFeed() {
  if (!state.news) return;
  const items = state.news.items;
  $("#feed").innerHTML = renderFeed(items, state.feed, state.limit);
  $("#feedMore").hidden = filterFeed(items, state.feed).length <= state.limit;
}

function paintDb() {
  if (!state.inc) return;
  const q = $("#q").value.trim().toLowerCase();
  const type = $("#fType").value, ai = $("#fAi").value, sort = $("#fSort").value;
  const words = q.split(/\s+/).filter(Boolean);
  let list = state.inc.incidents.filter((i) => {
    if (type && i.type !== type) return false;
    if (ai && i.aiLink !== ai) return false;
    if (!words.length) return true;
    const text = [i.title, i.summary, i.target, i.location && i.location.label, i.aiRole, (i.notes || []).join(" "), (i.sources || []).map((s) => s.label).join(" ")].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
  list = list.slice().sort((a, b) =>
    sort === "old" ? a.date.localeCompare(b.date) :
    sort === "sev" ? (SEVERITY[b.severity] || 0) - (SEVERITY[a.severity] || 0) || b.date.localeCompare(a.date) :
    b.date.localeCompare(a.date));
  $("#db").innerHTML = renderDb(list);
  $("#dbCount").textContent = countLabel(list.length, state.inc.incidents.length);
  $("#dbEmpty").hidden = list.length > 0;
}

function paintAll() {
  if (state.threat) {
    $("#threatBody").innerHTML = renderThreat(state.threat);
    $("#scale").innerHTML = renderScale(state.threat);
  }
  if (state.news && state.threat) {
    const lead = state.news.items.find((n) => n.id === state.threat.lead) || state.news.items[0];
    $("#lead").innerHTML = renderLead(lead);
    $("#briefs").innerHTML = renderBriefs(state.news.items, lead.id, 4);
  }
  if (state.inc) {
    $("#stats").innerHTML = renderStats(stats(state.inc.incidents, state.inc.updated));
    $("#mapBody").innerHTML = renderMap(state.inc.incidents);
  }
  paintFeed();
  paintDb();
  paintTicker();
  paintUpdated();
}

async function load(initial) {
  try {
    const [threat, news, inc] = await Promise.all([getJSON("/data/threat.json"), getJSON("/data/news.json"), getJSON("/data/incidents.json")]);
    const newest = [threat.updated, news.updated, inc.updated].sort((a, b) => new Date(b) - new Date(a))[0];
    const changed = !initial && newest !== state.updated;
    Object.assign(state, { threat, news, inc });
    if (initial || changed) { state.updated = newest; paintAll(); }
  } catch (e) {
    // The prerendered page stays as is if the data cannot be fetched.
  }
}

document.querySelectorAll("[data-feed]").forEach((b) => b.addEventListener("click", () => {
  state.feed = b.dataset.feed; state.limit = 12;
  document.querySelectorAll("[data-feed]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  paintFeed();
}));
$("#feedMore").addEventListener("click", () => { state.limit += 12; paintFeed(); });
let t;
$("#q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(paintDb, 120); });
["#fType", "#fAi", "#fSort"].forEach((s) => $(s).addEventListener("change", paintDb));

// Deep links to a record (#rec-<id>) open it.
function openHash() {
  const id = location.hash.slice(1);
  if (id.startsWith("rec-")) { const el = document.getElementById(id); if (el) el.open = true; }
}
window.addEventListener("hashchange", openHash);

const tickEl = $("#ticker");
if (tickEl) {
  ["mouseenter", "focusin"].forEach((e) => tickEl.addEventListener(e, () => { tick.paused = true; }));
  ["mouseleave", "focusout"].forEach((e) => tickEl.addEventListener(e, () => { tick.paused = false; }));
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) tick.timer = setInterval(stepTicker, 7000);
}
load(true).then(openHash);
paintUpdated();
setInterval(paintUpdated, 60000);
setInterval(() => { if (document.visibilityState === "visible") load(false); }, 300000);
