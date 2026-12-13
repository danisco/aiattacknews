// Pure data for the AI Attack Map. Shared by the build (scripts/map.mjs) and the browser (assets/map.js).
// No DOM, no network. Coordinates and optional labels come only from our own story records.
import { esc, fmtDate, storyTime, SEVERITY } from "./render.js";

export const MAP_NAME = "AI Attack Map";
export const MAP_NOTE = "The AI Attack Map shows AI-related attacks reported in AI Attack News stories, not live telemetry.";
export const RECENT_HOURS = 72;

export const CONTAINMENT = ["contained", "ongoing", "unknown"];
export const LOCATION_PRECISION = ["exact", "city", "country", "region"];

export const CONTAINMENT_LABEL = { contained: "Contained", ongoing: "Ongoing", unknown: "Unknown" };
export const PRECISION_LABEL = { exact: "Exact", city: "City", country: "Country", region: "Region" };

export const SEVERITY_STYLE = {
  low: { color: "#9ca3af", radius: 0.34 },
  medium: { color: "#e5c15b", radius: 0.48 },
  high: { color: "#ff8a3d", radius: 0.66 },
  critical: { color: "#ff3b30", radius: 0.84 }
};
export const UNRATED_STYLE = { color: "#8d8d8d", radius: 0.28 };

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

export function severityStyle(level) {
  return (level && SEVERITY_STYLE[level]) || UNRATED_STYLE;
}

export function severityLabel(level) {
  return level && SEVERITY[level] ? cap(level) : "Not rated";
}

// Optional per-story fields. Absence is valid. Any other value is not.
export function validateMapFields(obj, label = "story") {
  const errs = [];
  if (!obj || typeof obj !== "object") return errs;
  if (obj.containment !== undefined && !CONTAINMENT.includes(obj.containment)) {
    errs.push(label + ": containment must be contained, ongoing or unknown");
  }
  if (obj.location_precision !== undefined && !LOCATION_PRECISION.includes(obj.location_precision)) {
    errs.push(label + ": location_precision must be exact, city, country or region");
  }
  return errs;
}

export function isRecent(story, now = Date.now(), hours = RECENT_HOURS) {
  const t = storyTime(story);
  if (!t) return false;
  const n = typeof now === "number" ? now : new Date(now).getTime();
  if (!isFinite(n)) return false;
  const age = n - t;
  return age >= 0 && age <= hours * 3600000;
}

function pickEnum(value, allowed) {
  return allowed.includes(value) ? value : null;
}

function finiteCoord(n, min, max) {
  return typeof n === "number" && isFinite(n) && n >= min && n <= max;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

// Stories that share a reported coordinate are drawn a fraction of a degree apart so each one can be hovered.
// The location label stays the place the source named. The offset is display-only.
export function spreadPoints(stories) {
  const groups = new Map();
  stories.forEach((s, idx) => {
    const key = Number(s.lat).toFixed(2) + "," + Number(s.lng).toFixed(2);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(idx);
  });
  const plot = stories.map((s) => ({ plotLat: round4(s.lat), plotLng: round4(s.lng) }));
  for (const idxs of groups.values()) {
    const ordered = idxs.slice().sort((a, b) => String(stories[a].id).localeCompare(String(stories[b].id)));
    const n = ordered.length;
    if (n < 2) continue;
    const radius = Math.min(1.8, 0.36 + n * 0.05);
    ordered.forEach((idx, i) => {
      const s = stories[idx];
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      const lat = Math.max(-85, Math.min(85, s.lat + Math.sin(angle) * radius));
      const cos = Math.max(0.25, Math.cos((s.lat * Math.PI) / 180));
      let lng = s.lng + (Math.cos(angle) * radius) / cos;
      if (lng > 180) lng -= 360;
      if (lng < -180) lng += 360;
      plot[idx] = { plotLat: round4(lat), plotLng: round4(lng) };
    });
  }
  return stories.map((s, i) => Object.assign({}, s, plot[i]));
}

// Our own stories only: a news.json record whose story or linked incident has coordinates.
// Nothing is plotted from an outside feed. Optional fields are copied only when they are already valid.
export function mapStories(items, incidents) {
  const byId = Object.create(null);
  for (const i of incidents || []) if (i && i.id) byId[i.id] = i;
  const out = [];
  for (const n of items || []) {
    if (!n || !n.id || !n.title || !n.url) continue;
    const inc = n.incident && byId[n.incident];
    const own = n.location && typeof n.location === "object" ? n.location : null;
    const fromInc = inc && inc.location && typeof inc.location === "object" ? inc.location : null;
    const loc = own && finiteCoord(own.lat, -90, 90) && finiteCoord(own.lon, -180, 180) ? own : fromInc;
    if (!loc || !finiteCoord(loc.lat, -90, 90) || !finiteCoord(loc.lon, -180, 180)) continue;
    const severity = n.severity && SEVERITY[n.severity] ? n.severity : inc && inc.severity && SEVERITY[inc.severity] ? inc.severity : null;
    const containment = pickEnum(n.containment, CONTAINMENT) || pickEnum(inc && inc.containment, CONTAINMENT);
    const location_precision = pickEnum(n.location_precision, LOCATION_PRECISION) || pickEnum(inc && inc.location_precision, LOCATION_PRECISION);
    const row = {
      id: n.id,
      title: n.title,
      date: n.date || "",
      url: n.url,
      location: loc.label || "",
      lat: loc.lat,
      lng: loc.lon
    };
    if (n.publishedAt) row.publishedAt = n.publishedAt;
    if (severity) row.severity = severity;
    if (containment) row.containment = containment;
    if (location_precision) row.location_precision = location_precision;
    if (n.aiLink) row.aiLink = n.aiLink;
    out.push(row);
  }
  out.sort((a, b) => storyTime(b) - storyTime(a) || String(a.id).localeCompare(String(b.id)));
  return spreadPoints(out);
}

export function mapSummary(stories) {
  const list = stories || [];
  const places = new Set(list.map((s) => s.location).filter(Boolean));
  const noun = list.length === 1 ? "story" : "stories";
  const pn = places.size === 1 ? "place" : "places";
  return list.length + " " + noun + " across " + places.size + " " + pn;
}

export function shouldLoadGlobe({ mode, desktop, webgl }) {
  if (!webgl) return false;
  if (mode === "desktop" && !desktop) return false;
  return true;
}

function storyAnchor(s, cls, text) {
  const ext = /^https?:\/\//.test(s.url || "");
  const rel = ext ? ' target="_blank" rel="noopener"' : "";
  return `<a class="${cls}" href="${esc(s.url)}"${rel}>${text}</a>`;
}

export function storyCardHtml(s) {
  if (!s) return "";
  const rows = [
    ["Date", s.date ? fmtDate(s.date) : ""],
    ["Severity", severityLabel(s.severity)],
    ["Location", s.location || "Not stated"]
  ];
  if (s.containment && CONTAINMENT_LABEL[s.containment]) rows.push(["Containment", CONTAINMENT_LABEL[s.containment]]);
  if (s.location_precision && PRECISION_LABEL[s.location_precision]) rows.push(["Location precision", PRECISION_LABEL[s.location_precision]]);
  const dl = rows.filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  return `<p class="amap-pop-kicker">${esc(MAP_NAME)}</p>` +
    storyAnchor(s, "amap-pop-title", esc(s.title)) +
    `<dl>${dl}</dl>` +
    storyAnchor(s, "amap-pop-more", "Read the story");
}

export function storyListHtml(stories) {
  return `<ol class="amap-list">` + (stories || []).map((s) => {
    const bits = [s.date ? fmtDate(s.date) : "", s.location, severityLabel(s.severity)].filter(Boolean);
    const inner = `<span class="amap-li-title">${esc(s.title)}</span><span class="amap-li-meta">${esc(bits.join(" · "))}</span>`;
    return `<li>${storyAnchor(s, "amap-li", inner).replace("<a ", `<a data-map-id="${esc(s.id)}" `)}</li>`;
  }).join("") + `</ol>`;
}
