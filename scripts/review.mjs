// Automatic threat-level review. Deterministic, no AI, no network.
//   node scripts/review.mjs            dry run: prints what the review would do
//   node scripts/review.mjs --write    updates data/threat.json (always bumps reviewedAt; changes the level only when the rule says so)
//   node scripts/review.mjs stamp <status.json> [--reviewed-at ISO] [--level L]
//                                      records a finished review in a status file (used by the collector)
// The rule is documented in scripts/REVIEW.md and on the Methodology page.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { etIso, etDate } from "./autopublish.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..") + "/";
export const LEVELS = ["low", "medium", "high", "critical"];
export const RULE = {
  raiseWindowDays: 7,   // a qualifying event this recent can raise the level
  holdWindowDays: 14,   // the level is kept while a qualifying event is this recent
  highSeverities: ["high", "critical"]
};

const dayDiff = (today, date) => Math.round((Date.parse(today) - Date.parse(String(date).slice(0, 10))) / 864e5);
const rank = (l) => LEVELS.indexOf(l);

// Qualifying events (all must be CONFIRMED, never claimed, reported, suspected or experimental):
//   high:   a confirmed incident rated high or critical severity
//   medium: any confirmed incident, or an entry on the confirmed-cases list
// `critical` is never reached automatically, because it is about several countries and sustained loss of
// essential services, which needs editorial judgement.
export function signals({ incidents = [], cases = [], today, windowDays }) {
  incidents = incidents.filter((i) => !i.developing); // Developing stories (one source) never move the level
  const within = (d) => { const n = dayDiff(today, d); return n >= 0 && n <= windowDays; };
  const high = incidents.filter((i) => i.aiLink === "confirmed" && RULE.highSeverities.includes(i.severity) && within(i.date));
  const confirmed = incidents.filter((i) => i.aiLink === "confirmed" && within(i.date));
  const byId = new Map(incidents.map((i) => [i.id, i]));
  const caseHits = cases.filter((c) => within(c.confirmedOn || c.date) && !(c.incident && byId.has(c.incident) && confirmed.some((i) => i.id === c.incident)));
  return { high, confirmed, cases: caseHits, medium: [...confirmed, ...caseHits] };
}

export function levelFor(s) { return s.high.length ? "high" : s.medium.length ? "medium" : "low"; }

// Returns { level, changed, manual, raise, hold } for the current level and the incident data.
export function decide({ incidents, cases, current, today }) {
  const s7 = signals({ incidents, cases, today, windowDays: RULE.raiseWindowDays });
  const s14 = signals({ incidents, cases, today, windowDays: RULE.holdWindowDays });
  const raise = levelFor(s7), hold = levelFor(s14);
  let level = current, reason = "kept";
  if (current === "critical") reason = "critical is set by an editor and is never changed automatically";
  else if (rank(raise) > rank(current)) { level = raise; reason = "raised: confirmed event in the last " + RULE.raiseWindowDays + " days"; }
  else if (rank(hold) < rank(current)) { level = hold; reason = "lowered: no qualifying confirmed event in the last " + RULE.holdWindowDays + " days"; }
  return { level, changed: level !== current, manual: current === "critical", reason, raise, hold, s7, s14 };
}

const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
const quote = (t) => "\u201C" + t + "\u201D";

// A safe, templated rewrite used only when the level changes. Built from existing incident data, nothing else.
export function templated(level, d, { news = [], incidents = [], today } = {}) {
  const s = d.s7;
  const pool = (level === "high" ? s.high : s.medium).slice().sort((a, b) => String(b.date || b.confirmedOn).localeCompare(String(a.date || a.confirmedOn)));
  const top = pool[0];
  const topTitle = top ? top.title : "";
  let headline, summary;
  if (level === "high") {
    headline = "Confirmed AI-enabled attacks with serious impact";
    summary = plural(s.high.length, "confirmed incident rated", "confirmed incidents rated") + " high severity in the past " + RULE.raiseWindowDays + " days, the newest being " + quote(topTitle) + ". We are not at Critical, which needs confirmed, sustained disruption of essential services in several countries at once. This level was set automatically from our incident data and an editor may revise it.";
  } else if (level === "medium") {
    headline = "Confirmed AI-assisted attacks with limited impact";
    summary = plural(s.medium.length, "confirmed case", "confirmed cases") + " in the past " + RULE.raiseWindowDays + " days, the newest being " + quote(topTitle) + ". None is rated high severity in our database. This level was set automatically from our incident data and an editor may revise it.";
  } else {
    headline = "No confirmed AI-driven attacks in the past week";
    summary = "We have not confirmed a new real-world attack that used AI tools or agents in the past " + RULE.raiseWindowDays + " days. Research, claims and unconfirmed reports stay in the database and do not move the level. This level was set automatically from our incident data and an editor may revise it.";
  }
  const reasons = pool.slice(0, 5).map((i) => {
    const src = (i.sources || []).find((x) => /^https:\/\//.test(x.url || "")) || { label: "Source", url: "" };
    return { text: i.title, label: "Confirmed", source: { name: src.label || src.name || "Source", url: src.url } };
  }).filter((r) => r.source.url);
  const newsOf = (id) => news.find((n) => n.incident === id);
  const lead = (top && newsOf(top.id)) || news.slice().sort((a, b) => String(b.publishedAt || b.date).localeCompare(String(a.publishedAt || a.date)))[0];
  return { headline, summary, reasons, lead: lead ? lead.id : undefined };
}

// Pure: returns the new threat object and a report. `now` is a Date.
export function review({ threat, incidents, cases, news, now = new Date() }) {
  const today = etDate(now), stamp = etIso(now);
  const d = decide({ incidents, cases, current: threat.level, today });
  const next = { ...threat };
  if (d.changed) {
    Object.assign(next, templated(d.level, d, { news, incidents, today }));
    if (next.lead === undefined) next.lead = threat.lead;
    next.level = d.level;
    next.updated = stamp;
  }
  next.reviewedAt = stamp;
  // keep the file readable: updated, reviewedAt, then the rest
  const { updated, reviewedAt, ...rest } = next;
  return { threat: { updated, reviewedAt, ...rest }, report: { previousReviewedAt: threat.reviewedAt || threat.updated || null, from: threat.level, to: d.level, changed: d.changed, manual: d.manual, reason: d.reason, reviewedAt: stamp, counts: { high7: d.s7.high.length, confirmed7: d.s7.confirmed.length, cases7: d.s7.cases.length, high14: d.s14.high.length, confirmed14: d.s14.confirmed.length } } };
}

// Status file helpers (data/status.json on main, status.json on the inbox branch).
export function readJson(path, fallback) { return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback; }
export function stampStatus(path, patch) {
  const cur = readJson(path, {});
  const next = { ...cur, ...patch };
  writeFileSync(path, JSON.stringify(next, null, 1) + "\n");
  return next;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  if (args[0] === "stamp") {
    const file = args[1];
    const patch = { reviewedAt: opt("--reviewed-at") || etIso() };
    if (opt("--level")) patch.level = opt("--level");
    console.log(JSON.stringify(stampStatus(file, patch)));
  } else {
    const J = (p, f) => readJson(root + p, f);
    const now = opt("--now") ? new Date(opt("--now")) : new Date();
    const out = review({ threat: J("data/threat.json"), incidents: J("data/incidents.json").incidents, cases: J("data/cases.json", { cases: [] }).cases, news: J("data/news.json").items, now });
    console.log(JSON.stringify(out.report));
    if (args.includes("--write")) {
      writeFileSync(root + "data/threat.json", JSON.stringify(out.threat, null, 2) + "\n");
      // The baked copy of the status that the build puts on the page.
      const sp = root + "data/status.json";
      const prev = readJson(sp, {});
      writeFileSync(sp, JSON.stringify({ ...prev, checkedAt: out.report.reviewedAt, reviewedAt: out.report.reviewedAt, level: out.threat.level }, null, 1) + "\n");
    }
  }
}
