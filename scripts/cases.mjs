// Confirmed-cases list: schema, inclusion standard and validation.
// Shared by scripts/build.mjs (renders /cases.html from data/cases.json) and scripts/autopublish.mjs
// (an editor proposal may carry one `case`, checked with the same rules plus the auto-publish rules).
export const BASIS = {
  government: "Government statement",
  victim: "Victim statement",
  vendor: "Vendor first-hand evidence"
};
export const AIKIND = {
  agent: "AI agents ran the intrusion",
  assisted: "AI assisted the attacker",
  malware: "AI built into malware",
  impersonation: "AI-made voice or video"
};
const DATE = /^\d{4}-\d{2}(-\d{2})?$/;
const FULL = /^\d{4}-\d{2}-\d{2}$/;
const SECOND_LEVEL = new Set(["co.uk", "com.au", "co.jp", "co.nz", "gov.uk", "org.uk", "ac.uk", "com.br", "gc.ca"]);
export const domainOf = (url) => {
  const p = new URL(url).hostname.replace(/^www\./, "").toLowerCase().split(".");
  const l2 = p.slice(-2).join(".");
  return SECOND_LEVEL.has(l2) && p.length >= 3 ? p.slice(-3).join(".") : l2;
};
export const caseText = (c) => [c.title, c.attacker, c.victim, c.aiUse, c.basisText, c.summary, c.caveat].filter(Boolean);
const OWNER = /davicarleial|carleial|\bdavi\b/i;

// Returns an array of problems (empty when valid). `ctx.incidentIds` is a Set, `ctx.exists(path)` checks a file.
export function validateCases(list, ctx = {}) {
  const errors = [], ids = new Set();
  for (const c of list) {
    const w = (m) => errors.push("case " + (c.id || "?") + ": " + m);
    if (!/^[a-z0-9]+(-[a-z0-9]+){1,10}$/.test(c.id || "")) w("id must be lowercase words joined by hyphens");
    if (ids.has(c.id)) w("duplicate id"); ids.add(c.id);
    if (!DATE.test(c.date || "")) w("bad date (YYYY-MM or YYYY-MM-DD)");
    if (!FULL.test(c.confirmedOn || "")) w("bad confirmedOn (YYYY-MM-DD)");
    if (!["activity", "disclosed"].includes(c.dateKind)) w("dateKind must be activity or disclosed");
    if (!BASIS[c.basis]) w("basis must be one of " + Object.keys(BASIS).join(", "));
    if (!AIKIND[c.aiKind]) w("aiKind must be one of " + Object.keys(AIKIND).join(", "));
    for (const k of ["dateLabel", "title", "attacker", "victim", "aiUse", "basisText", "summary", "caveat"]) {
      if (typeof c[k] !== "string" || c[k].trim().length < 5) w("missing " + k);
      else if (c[k].length > 520) w(k + " is too long");
    }
    const all = JSON.stringify(c);
    if (/[<>]/.test(caseText(c).join(""))) w("HTML characters are not allowed");
    if ((all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).some((x) => x.toLowerCase() !== "contact@aiattacknews.com")) w("only contact@aiattacknews.com may appear as an email");
    if (OWNER.test(all)) w("owner's personal name or address must never appear");
    const srcs = c.sources || [];
    if (srcs.length < 2) w("at least 2 sources required");
    if (srcs.some((s) => !/^https:\/\/[^\s]+$/.test(s.url || "") || !s.label)) w("every source needs a label and an https URL");
    else if (new Set(srcs.map((s) => domainOf(s.url))).size < 2) w("sources must come from at least 2 different domains");
    if (c.incident && ctx.incidentIds && !ctx.incidentIds.has(c.incident)) w("unknown incident " + c.incident);
    if (c.story && (!/^\/news\/[a-z0-9-]+\.html$/.test(c.story) || (ctx.exists && !ctx.exists(c.story.slice(1))))) w("story page missing " + c.story);
  }
  return errors;
}
