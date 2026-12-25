// Text-only X publisher for our source-checked reports. OFF by default.
// Dry: X_POSTING_MODE=dry node scripts/xpost.mjs --max 5
// Live requires --live --persist-git-state, credentials, explicit current-month
// account/budget verification, and a durable social-branch state file.
// Every paid request is reserved in the remote ledger before posting; an
// uncertain outcome stays reserved and is never retried automatically.
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AILINK } from "../assets/render.js";

const root = new URL("..", import.meta.url).pathname;
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const trusted = new Set(readJson(root + "scripts/autopublish/trusted.json").domains);
const GOV = /(^|\.)(gov|mil|gov\.uk|gc\.ca|canada\.ca|europa\.eu|admin\.ch|gov\.au|go\.jp|gouv\.fr|bund\.de|gov\.sg|govt\.nz)$/i;
const SAFE_CONTEXT = new Set(["AI company security", "AI defense", "Security research"]);
const SAFE_LINKS = new Set(["confirmed", "reported"]);
const LEGACY_KINDS = new Set(["regular", "breaking", "blocked"]);
const ID = /^[a-z0-9-]+$/;
const COST = Object.freeze({ linked: 200, standalone: 15 }); // millis of USD
const MONTHLY_LIMIT = 10000;
// Conservative editorial hold, not an automatic fact checker: no attack instructions,
// operational exploit identifiers, or political advocacy in unattended excerpts.
const HOLD_TITLE = /\b(?:how to|step[- ]by[- ]step|proof of concept|poc|exploit(?:ed|ing|ation)?|payload|shellcode|cve[- ]\d[\d-]*|zero[- ](?:click|day)|instructions?|tutorial|suspect(?:ed|s)?|unconfirmed|unverified|alleg(?:ed|edly|ation)|claim(?:ed|s)?|believes?|possibly|likely|political campaign|election|vote for|vote against|endorse|lobby|trump|biden|president|prime minister|congressional campaign)\b/i;
const DOMAIN_OR_URL = /(?:\b(?:[a-z][a-z0-9+.-]*):\/\/|\bwww\.|\b[a-z0-9-]+\.[a-z]{2,63}\b|\b(?:\d{1,3}\.){3}\d{1,3}\b)/i;

export const etDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
export const utcMonth = (d) => new Date(d).toISOString().slice(0, 7);
const hostOf = (u) => { try { const url = new URL(u); return url.protocol === "https:" && !url.username && !url.password ? url.hostname.replace(/^www\./, "").toLowerCase() : ""; } catch { return ""; } };
const domainOf = (u) => {
  const h = hostOf(u);
  if (!h) return "";
  const registered = [...trusted].filter((t) => h === t || h.endsWith("." + t)).sort((a,b) => a.length - b.length)[0];
  if (registered) return registered;
  if (GOV.test(h)) return h;
  return "";
};
const titleKey = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function validateConfig(cfg) {
  if (!cfg || cfg.siteUrl !== "https://aiattacknews.com" || !Array.isArray(cfg.postableAiLinks) ||
      !cfg.postableAiLinks.every((v) => SAFE_LINKS.has(v)) ||
      !Array.isArray(cfg.newsOnlySections) || !cfg.newsOnlySections.every((v) => SAFE_CONTEXT.has(v)) ||
      cfg.maxLinkedPerDay !== 1 || !Number.isInteger(cfg.maxStandalonePerDay) || cfg.maxStandalonePerDay < 0 || cfg.maxStandalonePerDay > 4 ||
      !Number.isFinite(cfg.minGapMinutes) || cfg.minGapMinutes < 45 ||
      !Number.isFinite(cfg.maxAgeHours) || cfg.maxAgeHours <= 0 || cfg.maxAgeHours > 24 ||
      !Number.isFinite(cfg.breakingWindowMinutes) || cfg.breakingWindowMinutes <= 0 ||
      (cfg.hashtag && !/^#[a-zA-Z0-9_]+$/.test(cfg.hashtag)) ||
      (cfg.quietHoursET != null && (!Array.isArray(cfg.quietHoursET) || cfg.quietHoursET.length !== 2 || cfg.quietHoursET.some((h) => !Number.isInteger(h) || h < 0 || h > 23))))
    throw new Error("invalid X posting config; refusing to proceed");
  return cfg;
}

export function validateState(s) {
  if (!s || !Array.isArray(s.posted)) throw new Error("invalid X state: posted array required");
  const ids = new Set();
  for (const p of s.posted) {
    if (!p || !ID.test(p.id || "") || ids.has(p.id) || !Number.isFinite(Date.parse(p.at)) || !LEGACY_KINDS.has(p.kind))
      throw new Error("invalid or duplicate entry in X state");
    ids.add(p.id);
    if (Object.hasOwn(p, "format")) {
      if (!Object.hasOwn(COST, p.format) || !["reserved", "posted"].includes(p.phase) ||
          p.kind === "blocked" || typeof p.titleKey !== "string" || !p.titleKey ||
          (p.phase === "posted" && !/^\d+$/.test(p.postId || "")) ||
          (p.phase === "reserved" && Object.hasOwn(p, "postId")) ||
          Object.hasOwn(p, "replyText") || Object.hasOwn(p, "replyId"))
        throw new Error("invalid lean-format X state entry");
    } else if (Object.hasOwn(p, "phase") || Object.hasOwn(p, "titleKey")) {
      throw new Error("invalid mixed-format X state entry");
    }
  }
  return s;
}

// An old two-post attempt may already have incurred both charges even when it
// has no response IDs. Never retry its link reply; reserve the larger cost.
const costOf = (p) => p.kind === "blocked" ? 0 : Object.hasOwn(p, "format") ? COST[p.format] : 215;
const formatOf = (p) => p.kind === "blocked" ? "blocked" : p.format || "linked";
export function monthlyReserved(state, now) {
  validateState(state);
  return state.posted.filter((p) => utcMonth(p.at) === utcMonth(now)).reduce((sum, p) => sum + costOf(p), 0);
}

export function readState(path, required = false) {
  if (!existsSync(path)) {
    if (required) throw new Error("live X ledger missing; initialize and verify it before enabling");
    return { posted: [] };
  }
  // A corrupt or unreadable ledger is never treated as an empty ledger.
  return validateState(readJson(path));
}

// The operator certifies the actual developer-console cap and authorized account
// for the current UTC month. No assertion here proves the console's real cap;
// those values must be checked on X before setting these repository variables.
export function liveBudget(env, now) {
  const cap = String(env.X_MONTHLY_CAP_USD || "");
  if (env.X_ACCOUNT_VERIFIED_HANDLE !== "AIAttackNews" || env.X_BUDGET_VERIFIED_MONTH_UTC !== utcMonth(now) ||
      !/^\d+(?:\.\d{1,2})?$/.test(cap)) return null;
  const milli = Math.round(Number(cap) * 1000);
  return milli > 0 && milli <= MONTHLY_LIMIT ? milli : null;
}

export function isBreaking(item, incident, threat, now, cfg) {
  const age = now - Date.parse(item.publishedAt);
  if (item.aiLink !== "confirmed" || age < 0 || age > cfg.breakingWindowMinutes * 60000) return false;
  const gov = (item.sources || []).some((s) => GOV.test(hostOf(s.url)));
  return incident?.severity === "high" || gov || threat?.lead === item.id;
}

function eligibility(it, cfg, now) {
  if (it.developing) return "developing story (one source)";
  if (!it.auto || !it.internal || !ID.test(it.id || "") || it.url !== "/news/" + it.id + ".html") return "not a canonical auto-published report";
  const age = now - Date.parse(it.publishedAt);
  if (!Number.isFinite(age) || age < 0 || age > cfg.maxAgeHours * 3600000) return "publication timestamp outside freshness window";
  if (it.newsOnly === true) {
    if (it.aiLink !== "none" || !cfg.newsOnlySections.includes(it.section)) return "context section requires human review";
  } else if (!cfg.postableAiLinks.includes(it.aiLink)) return "AI-link requires human review";
  if (/policy|politic|under investigation|unverified|suspected/i.test(it.section || "")) return "section requires human review";
  if (typeof it.title !== "string" || !it.title.trim() || HOLD_TITLE.test(it.title)) return "headline requires human review";
  const valid = Array.isArray(it.sources) ? it.sources.filter((s) => s && typeof s.name === "string" && s.name.trim() && domainOf(s.url)) : [];
  if (new Set(valid.map((s) => domainOf(s.url))).size < 2) return "two distinct verified source domains required";
  return "";
}

export function pickNext({ news, incidents, threat, state, now = Date.now(), cfg, budgetMilli = MONTHLY_LIMIT }) {
  validateConfig(cfg); validateState(state);
  const skipped = [];
  const today = state.posted.filter((p) => etDay(new Date(p.at)) === etDay(new Date(now)));
  const linked = today.filter((p) => formatOf(p) === "linked").length;
  // Legacy entries can have bought both formats; conservatively also consume
  // a standalone slot while counting toward the combined daily limit.
  const standalone = today.filter((p) => formatOf(p) === "standalone" || (!p.format && p.kind !== "blocked")).length;
  const attempted = today.filter((p) => p.kind !== "blocked").length;
  const last = state.posted.reduce((m, p) => p.kind === "blocked" ? m : Math.max(m, Date.parse(p.at)), 0);
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date(now))) % 24;
  const q = cfg.quietHoursET;
  const quiet = q && (q[0] <= q[1] ? hour >= q[0] && hour < q[1] : hour >= q[0] || hour < q[1]);
  if (quiet || (last && now - last < cfg.minGapMinutes * 60000) || attempted >= cfg.maxLinkedPerDay + cfg.maxStandalonePerDay)
    return { item: null, skipped: [{ why: quiet ? "quiet hours" : attempted >= cfg.maxLinkedPerDay + cfg.maxStandalonePerDay ? "daily total cap" : "45-minute gap" }] };
  const spent = monthlyReserved(state, now);
  if (!Number.isInteger(budgetMilli) || budgetMilli < 0 || budgetMilli > MONTHLY_LIMIT) throw new Error("invalid budget");
  const available = budgetMilli - spent;
  let format;
  if (linked < cfg.maxLinkedPerDay && available >= COST.linked) format = "linked";
  else if (standalone < cfg.maxStandalonePerDay && available >= COST.standalone) format = "standalone";
  else return { item: null, skipped: [{ why: "format or monthly budget cap" }] };
  const ids = new Set(state.posted.map((p) => p.id));
  const titles = new Set(state.posted.map((p) => p.titleKey).filter(Boolean));
  const incById = new Map(incidents.map((i) => [i.id, i]));
  const candidates = [];
  for (const it of news) {
    if (!it || ids.has(it.id) || titles.has(titleKey(it.title))) continue;
    const why = eligibility(it, cfg, now);
    if (why) { skipped.push({ id: it.id, why }); continue; }
    const breaking = isBreaking(it, incById.get(it.incident), threat, now, cfg);
    // Choose the strongest eligible report available when the first link slot
    // is used; there is no way to know which stories will be published later.
    const rank = breaking ? 3 : it.aiLink === "confirmed" ? 2 : it.aiLink === "reported" ? 1 : 0;
    candidates.push({ item: it, kind: breaking ? "breaking" : "regular", rank });
  }
  candidates.sort((a, b) => b.rank - a.rank || Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt));
  return candidates.length ? { ...candidates[0], format, skipped } : { item: null, skipped };
}

function weightedLength(s) { // X wraps URLs to 23 characters; conservatively count non-ASCII as two.
  return [...String(s).replace(/https?:\/\/[^\s]+/g, "x".repeat(23))].reduce((n, ch) => n + (ch.codePointAt(0) > 127 ? 2 : 1), 0);
}
const clean = (s) => String(s).replace(/[#@]/g, "").replace(/\s+/g, " ").trim();
function articleUrl(item, cfg) {
  if (!ID.test(item.id || "") || item.url !== "/news/" + item.id + ".html") throw new Error("invalid article URL");
  const url = new URL(item.url, cfg.siteUrl);
  url.search = new URLSearchParams({ utm_source: "x", utm_medium: "social", utm_campaign: "daily_news" });
  return url.href;
}

export function compose(item, cfg, format = "standalone") {
  if (!Object.hasOwn(COST, format)) throw new Error("invalid post format");
  const title = clean(item.title);
  const label = item.newsOnly ? "Context: AI security" : AILINK[item.aiLink]?.label;
  const tail = "\n" + label + (cfg.hashtag ? " " + cfg.hashtag : "");
  const url = format === "linked" ? "\n" + articleUrl(item, cfg) : "";
  const seen = new Set();
  const names = [];
  for (const s of item.sources || []) {
    const d = domainOf(s.url), n = clean(s.name);
    if (!d || !n || seen.has(d) || DOMAIN_OR_URL.test(n)) continue;
    seen.add(d);
    if (weightedLength(title + "\nSources: " + [...names, n].join("; ") + tail + url) <= 280) names.push(n);
    if (names.length === 2) break;
  }
  return { text: title + (names.length ? "\nSources: " + names.join("; ") : "") + tail + url, format, sourceCount: names.length,
    ...(format === "linked" ? { url: url.slice(1) } : {}) };
}

export function problems(c, cfg) {
  const out = [];
  if (!Object.hasOwn(COST, c.format)) out.push("invalid post format");
  if (!c.sourceCount || !c.text.includes("\nSources: ")) out.push("source attribution missing");
  if (weightedLength(c.text) > 280) out.push("post exceeds 280 weighted characters");
  if ((c.text.match(/#\w+/g) || []).length > 1) out.push("more than one hashtag");
  if (/@/.test(c.text)) out.push("no @, email addresses or mentions in automated posts");
  if (/davicarleial|carleial|\bdavi\b|\bdanisco\b/i.test(c.text)) out.push("personal name or handle in text");
  const urls = c.text.match(/https?:\/\/[^\s]+/g) || [];
  let body = c.text;
  if (c.format === "linked") {
    if (urls.length !== 1 || urls[0] !== c.url) out.push("linked post needs exactly one tracked article URL");
    else {
      try {
        const u = new URL(c.url);
        const expected = new URLSearchParams({ utm_source: "x", utm_medium: "social", utm_campaign: "daily_news" }).toString();
        if (u.origin !== cfg.siteUrl || !/^\/news\/[a-z0-9-]+\.html$/.test(u.pathname) || u.hash || u.username || u.password || u.search.slice(1) !== expected)
          out.push("unexpected tracked article URL");
      } catch { out.push("invalid article URL"); }
      body = body.replace(c.url, "");
    }
  } else if (urls.length) out.push("standalone post cannot contain URLs");
  if (DOMAIN_OR_URL.test(body)) out.push("unapproved URL or bare domain");
  return out;
}

export function sealToken(plain, keyHex) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
}
export function openToken(sealed, keyHex) {
  const raw = Buffer.from(sealed, "base64"), d = createDecipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

function atomicWrite(path, text) {
  const tmp = path + "." + randomBytes(8).toString("hex") + ".tmp";
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
}
function persistGitState(statePath, tokenPath) {
  const cwd = dirname(resolve(statePath));
  if (cwd !== dirname(resolve(tokenPath))) throw new Error("X ledger and token must share the social worktree");
  const git = (args) => execFileSync("git", ["-C", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  const files = [basename(statePath), "vercel.json"];
  if (existsSync(tokenPath)) files.push(basename(tokenPath));
  atomicWrite(resolve(cwd, "vercel.json"), '{"git":{"deploymentEnabled":false}}\n');
  git(["add", "--", ...files]);
  if (git(["diff", "--cached", "--name-only"]).toString().trim()) git(["commit", "-qm", "Update reserved X publishing state"]);
  // No force, no retry or rebase after conflicts. If push fails, caller stops
  // before the X request. Never print credentials or raw git error output.
  git(["push", "origin", "HEAD:refs/heads/social"]);
}

async function login({ clientId, clientSecret, keyHex, tokenFile, bootstrap }, persist) {
  const refresh = existsSync(tokenFile) ? openToken(readFileSync(tokenFile, "utf8").trim(), keyHex) : bootstrap;
  if (!refresh) throw new Error("no refresh token available");
  const r = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64") },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token || !j.refresh_token) throw new Error("token refresh failed: HTTP " + r.status);
  atomicWrite(tokenFile, sealToken(j.refresh_token, keyHex) + "\n");
  persist(); // remote durability BEFORE the paid post request
  return j.access_token;
}

async function createPost(text, token) {
  const r = await fetch("https://api.x.com/2/tweets", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !/^\d+$/.test(j.data?.id || "")) throw new Error("post result not verified: HTTP " + r.status + "; ledger reserved, do not retry");
  return j.data.id;
}

async function waitForUrl(url, minutes) {
  const end = Date.now() + minutes * 60000;
  for (;;) {
    try { const r = await fetch(url, { redirect: "error" }); if (r.ok) return true; } catch {}
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 20000));
  }
}

// The selected article can become stale or cross a day/month boundary while
// awaiting deployment. Re-select and recheck the operator's current budget
// immediately before reserving, not just at process start.
async function main() {
  const args = process.argv.slice(2);
  const arg = (n, d) => { const i = args.indexOf(n); return i > -1 ? args[i + 1] : d; };
  const live = args.includes("--live"), mode = process.env.X_POSTING_MODE || "off";
  if (!["dry", "live"].includes(mode)) { console.log("X posting switched off."); return; }
  const cfg = validateConfig(readJson(root + "data/social.json").x);
  const statePath = arg("--state", root + "data/.x-posted.json");
  const tokenFile = arg("--token-file", root + "data/.x-token.enc");
  const sec = { clientId: process.env.X_CLIENT_ID, clientSecret: process.env.X_CLIENT_SECRET, keyHex: process.env.X_TOKEN_KEY, tokenFile, bootstrap: process.env.X_REFRESH_TOKEN };
  const haveKeys = !!(sec.clientId && sec.clientSecret && /^[0-9a-f]{64}$/i.test(sec.keyHex || "") && (sec.bootstrap || existsSync(tokenFile)));
  const canPost = live && mode === "live" && cfg.enabled !== false && haveKeys && args.includes("--persist-git-state") && liveBudget(process.env, Date.now()) != null;
  // A live-mode request must fail closed rather than conceal a missing lock.
  if (live && mode === "live" && !canPost) throw new Error("live posting locked: verify account, current-month console cap, credentials, config and remote ledger persistence");
  const state = readState(statePath, canPost);
  const max = Number(arg("--max", 1)), waitMin = Number(arg("--wait", 0));
  if (!Number.isInteger(max) || max < 1 || max > 5 || !Number.isFinite(waitMin) || waitMin < 0 || waitMin > 6) throw new Error("invalid run limits");
  const news = readJson(root + "data/news.json").items;
  const incidents = readJson(root + "data/incidents.json").incidents;
  const threat = readJson(root + "data/threat.json");
  if (!Array.isArray(news) || !Array.isArray(incidents)) throw new Error("invalid article/incident data");
  if (state.posted.some((p) => !p.format && p.replyText && !p.replyId)) console.log("Legacy pending link replies held for manual review; no retries.");
  const save = () => atomicWrite(statePath, JSON.stringify(state, null, 1) + "\n");
  const persist = () => { try { persistGitState(statePath, tokenFile); } catch { throw new Error("unable to durably persist X state; posting stopped"); } };
  const pickAt = (now) => {
    const budgetMilli = canPost ? liveBudget(process.env, now) : MONTHLY_LIMIT;
    if (budgetMilli == null) throw new Error("current-month budget verification expired");
    return pickNext({ news, incidents, threat, state, now, cfg, budgetMilli });
  };
  let count = 0, token;
  while (count < max) {
    let pick = pickAt(Date.now());
    if (!pick.item) { console.log("Nothing to post.", JSON.stringify(pick.skipped)); break; }
    let c = compose(pick.item, cfg, pick.format), bad = problems(c, cfg);
    if (bad.length) { console.log("Held for manual review:", pick.item.id, bad.join("; ")); news.splice(news.indexOf(pick.item), 1); continue; }
    console.log(JSON.stringify({ would: canPost ? "post" : "dry-run", kind: pick.kind, format: pick.format, id: pick.item.id, text: c.text, estCostUSD: COST[pick.format] / 1000 }, null, 1));
    if (!canPost) break; // dry run never touches network, token or ledger
    if (!(await waitForUrl(cfg.siteUrl + pick.item.url, waitMin))) { console.log("Article not live; try next run."); break; }
    token ||= await login(sec, persist); // no login on dry or when no eligible story
    const reservedAt = Date.now();
    const fresh = pickAt(reservedAt);
    if (!fresh.item || fresh.item.id !== pick.item.id || fresh.format !== pick.format) {
      console.log("Eligibility, format or date changed while waiting; defer to next run."); break;
    }
    const rec = { id: pick.item.id, at: new Date(reservedAt).toISOString(), kind: pick.kind, format: pick.format, phase: "reserved", titleKey: titleKey(pick.item.title) };
    state.posted.push(rec);
    save();
    persist(); // if the runner crashes after this, the ID stays reserved remotely
    // Treat any boundary crossed during persistence as a held attempt, not permission
    // to create a new paid request under a different daily or monthly bucket.
    const sendAt = new Date();
    if (etDay(sendAt) !== etDay(new Date(rec.at)) || utcMonth(sendAt) !== utcMonth(rec.at) || liveBudget(process.env, sendAt) == null)
      throw new Error("posting date or budget changed after reservation; held for review");
    rec.postId = await createPost(c.text, token); // exactly one paid create call; no replies/media uploads
    rec.phase = "posted";
    save();
    persist();
    console.log("Verified X response, post id:", rec.postId);
    count++;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exit(1); });
