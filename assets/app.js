import { renderThreat, renderStats, stats, renderLead, renderFeed, filterFeed, renderDb, renderMap, renderScale, renderBriefs, countLabel, fmtStamp, fmtShort, SEVERITY, ago } from "/assets/render.js";

const $ = (s) => document.querySelector(s);
const state = { feed: "all", limit: 12, news: null, inc: null, threat: null, updated: $("#updatedAt")?.getAttribute("datetime"), checked: $("#updatedAt")?.getAttribute("datetime"), liveReviewed: null };
// The collector writes status.json (last successful check, last threat review) to the inbox branch every ~15 minutes
// without redeploying the site. GitHub's CDN caches it for up to 5 minutes. The copy baked into the page is the fallback.
const LIVE_STATUS = "https://raw.githubusercontent.com/danisco/aiattacknews/inbox/status.json";
const okTime = (v) => { const t = Date.parse(v); return isFinite(t) && t <= Date.now() + 10 * 60000 ? t : 0; };

async function getJSON(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(path + " " + r.status);
  return r.json();
}

// Header pill: when the site was last checked. Story times stay on the stories ("Published ...").
function paintUpdated() {
  const t = $("#updatedAt");
  if (t && (state.checked || state.updated)) {
    const iso = state.checked || state.updated;
    t.setAttribute("datetime", iso);
    const rel = ago(iso);
    t.textContent = rel || fmtShort(iso);
    t.title = "Last checked " + fmtStamp(iso) + (state.updated ? ". Newest report: " + fmtStamp(state.updated) + "." : "");
  }
  const r = $(".threat-stamp time");
  if (r && state.liveReviewed && okTime(state.liveReviewed) > Date.parse(r.getAttribute("datetime"))) {
    r.setAttribute("datetime", state.liveReviewed);
    r.title = fmtStamp(state.liveReviewed);
  }
  paintTimes();
}

async function loadStatus() {
  const pick = async (url) => { try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [live, baked] = await Promise.all([pick(LIVE_STATUS), pick("/data/status.json")]);
  for (const s of [baked, live]) {
    if (!s) continue;
    if (okTime(s.checkedAt) > okTime(state.checked)) state.checked = s.checkedAt;
    // A review only counts when it agrees with the level on the page (a level change ships with a deploy).
    if (okTime(s.reviewedAt) > okTime(state.liveReviewed) && (!s.level || !state.threat || s.level === state.threat.level)) state.liveReviewed = s.reviewedAt;
  }
  paintUpdated();
}

// Every <time data-rel> reads "12 min ago" and keeps ticking; older than two days it keeps its absolute time.
function paintTimes() {
  document.querySelectorAll("time[data-rel]").forEach((t) => {
    const iso = t.getAttribute("datetime");
    if (Date.now() - new Date(iso).getTime() < 48 * 3600000) { const r = ago(iso); if (r) t.textContent = (t.dataset.pre || "") + r; }
  });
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

load(true).then(() => { openHash(); loadStatus(); });
paintUpdated();
setInterval(paintUpdated, 60000);
setInterval(() => { if (document.visibilityState === "visible") { load(false); loadStatus(); } }, 300000);
