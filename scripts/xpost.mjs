// Posts new AI Attack News reports to X. Dry-run unless every lock below is open.
//   node scripts/xpost.mjs                  dry run: prints what it WOULD post (never touches X, never writes state)
//   node scripts/xpost.mjs --live           posts, only if X_POSTING_MODE=live and all four X_* secrets exist
//   --state <file>   posted-state file (default data/.x-posted.json, kept on the `social` branch by the workflow)
//   --max <n>        post at most n this run (default 1)
//   --wait <min>     wait up to n minutes for the article URL to answer 200 (deploy lag)
// Auth: OAuth 2.0 user context (Authorization Code + PKCE, scopes tweet.read tweet.write users.read media.write offline.access).
// OAuth 1.0a is disabled for new X apps. Access tokens last 2 h and refresh tokens are single-use, so every live run refreshes,
// then stores the NEW refresh token encrypted (AES-256-GCM, key in secret X_TOKEN_KEY) in the token file on the `social` branch.
// Locks (all must be open to post): X_POSTING_MODE=live, data/social.json x.enabled !== false, the four secrets (X_CLIENT_ID,
// X_CLIENT_SECRET, X_TOKEN_KEY and a refresh token), the article is live on the site, daily caps not reached.
// Kill switch: set X_POSTING_MODE to anything but live.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { AILINK } from "../assets/render.js";

const root = new URL("..", import.meta.url).pathname;
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return d; } };
const GOV = /(^|\.)(gov|mil)(\.[a-z]{2})?$|(^|\.)(ncsc\.gov\.uk|cisa\.gov|ic3\.gov|europa\.eu|cert\.[a-z.]+)$/i;

export const etDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

// ---------- selection ----------
export function isBreaking(item, incident, threat, now, cfg) {
  if (item.aiLink !== "confirmed") return false;
  if (now - Date.parse(item.publishedAt) > cfg.breakingWindowMinutes * 60000) return false;
  const gov = (item.sources || []).some((s) => GOV.test(hostOf(s.url)));
  return incident?.severity === "high" || gov || threat?.lead === item.id;
}

export function pickNext({ news, incidents, threat, state, now = Date.now(), cfg }) {
  const posted = new Set(state.posted.map((p) => p.id));
  const today = state.posted.filter((p) => etDay(new Date(p.at)) === etDay(new Date(now)));
  const regToday = today.filter((p) => p.kind === "regular").length;
  const brkToday = today.filter((p) => p.kind === "breaking").length;
  const last = state.posted.reduce((m, p) => Math.max(m, Date.parse(p.at)), 0);
  const incById = new Map(incidents.map((i) => [i.id, i]));
  const skipped = [];
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(new Date(now))) % 24;
  const quiet = cfg.quietHoursET && (cfg.quietHoursET[0] <= cfg.quietHoursET[1] ? hour >= cfg.quietHoursET[0] && hour < cfg.quietHoursET[1] : hour >= cfg.quietHoursET[0] || hour < cfg.quietHoursET[1]);
  const candidates = [];
  for (const it of news) {
    const why = (r) => skipped.push({ id: it.id, why: r });
    if (posted.has(it.id)) continue;
    if (!it.internal || !it.publishedAt) { continue; }                      // only our own, timestamped reports
    if (now - Date.parse(it.publishedAt) > cfg.maxAgeHours * 3600000) { continue; }
    if (!cfg.postableAiLinks.includes(it.aiLink)) { why("ai link " + it.aiLink + " is not postable"); continue; }
    if (it.developing) { why("developing story (one source); not auto-posted"); continue; }
    const breaking = isBreaking(it, incById.get(it.incident), threat, now, cfg);
    candidates.push({ item: it, kind: breaking ? "breaking" : "regular" });
  }
  candidates.sort((a, b) => (a.kind === b.kind ? Date.parse(b.item.publishedAt) - Date.parse(a.item.publishedAt) : a.kind === "breaking" ? -1 : 1));
  for (const c of candidates) {
    if (today.length >= cfg.maxTotalPerDay) { skipped.push({ id: c.item.id, why: "daily total cap" }); continue; }
    if (c.kind === "breaking") {
      if (brkToday >= cfg.maxBreakingPerDay) { skipped.push({ id: c.item.id, why: "breaking cap" }); continue; }
      return { ...c, skipped };
    }
    if (regToday >= cfg.maxRegularPerDay) { skipped.push({ id: c.item.id, why: "regular cap" }); continue; }
    if (now - last < cfg.minGapMinutes * 60000) { skipped.push({ id: c.item.id, why: "min gap" }); continue; }
    if (quiet) { skipped.push({ id: c.item.id, why: "quiet hours" }); continue; }
    return { ...c, skipped };
  }
  return { item: null, skipped };
}

// ---------- composing ----------
function clip(s, n) {
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  return cut.replace(/\s+\S*$/, "") + "…";
}

export function compose(item, cfg) {
  const clean = (s) => String(s).replace(/[#@]/g, "").replace(/\s+/g, " ").trim();   // no stray hashtags or mentions
  const label = AILINK[item.aiLink].label;
  const tag = cfg.hashtag ? "\n" + cfg.hashtag : "";
  const tail = "\n\nAI link: " + label + tag;
  const text = clip(clean(item.title), 280 - tail.length) + tail;
  const names = [...new Set((item.sources || []).map((s) => s.name))].slice(0, 3).join(", ");
  const reply = "Sources: " + names + "\nFull report: " + cfg.siteUrl + item.url + "\nWritten with AI assistance. Corrections: contact@aiattacknews.com";
  return { text, reply, image: "og/news/" + item.id + "-16x9.jpg", alt: clean(item.title) };
}

// Hard checks on the final text. Anything returned here blocks the post.
export function problems(c, cfg) {
  const out = [];
  const all = c.text + "\n" + c.reply;
  if (c.text.length > 280) out.push("main post over 280 characters");
  if (c.reply.length > 280) out.push("reply over 280 characters");
  if ((c.text.match(/#\w+/g) || []).length > 1) out.push("more than one hashtag");
  if (/https?:\/\/|\b[a-z0-9-]+\.(com|net|org|io|ai)\b/i.test(c.text)) out.push("main post must not contain a link or domain (links cost 13x and go in the reply)");
  if ((c.reply.match(/https?:\/\//g) || []).length !== 1) out.push("reply must have exactly one URL");
  if (/@/.test(c.text)) out.push("no @ in the main post");
  for (const m of all.match(/[\w.+-]+@[\w.-]+/g) || []) if (m !== "contact@aiattacknews.com") out.push("email other than contact@: " + m);
  if (/davicarleial|carleial|\bdavi\b|\bdanisco\b/i.test(all)) out.push("personal name or handle in text");
  return out;
}

// ---------- OAuth 2.0 (user context) ----------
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

// Returns a fresh access token and saves the rotated refresh token BEFORE anything is posted.
async function login({ clientId, clientSecret, keyHex, tokenFile, bootstrap }) {
  let refresh = bootstrap;
  if (existsSync(tokenFile)) { try { refresh = openToken(readFileSync(tokenFile, "utf8").trim(), keyHex); } catch { console.error("token file unreadable, using bootstrap secret"); } }
  if (!refresh) throw new Error("no refresh token available");
  const r = await fetch("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64") },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("token refresh failed " + r.status + " " + JSON.stringify({ error: j.error, description: j.error_description }));
  if (j.refresh_token) writeFileSync(tokenFile, sealToken(j.refresh_token, keyHex) + "\n");
  return j.access_token;
}

async function xcall(path, body, token) {
  const r = await fetch("https://api.x.com" + path, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`X ${path} ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
  return j;
}

async function waitForUrl(url, minutes) {
  const end = Date.now() + minutes * 60000;
  for (;;) {
    try { const r = await fetch(url, { redirect: "follow" }); if (r.ok) return true; } catch {}
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 20000));
  }
}

// ---------- main ----------
async function main() {
  const args = process.argv.slice(2);
  const arg = (n, d) => { const i = args.indexOf(n); return i > -1 ? args[i + 1] : d; };
  const live = args.includes("--live");
  const cfg = readJson(root + "data/social.json", {}).x;
  const statePath = arg("--state", root + "data/.x-posted.json");
  const state = readJson(statePath, { posted: [] });
  state.posted ||= [];
  const max = Number(arg("--max", 1)), waitMin = Number(arg("--wait", 0));
  const mode = process.env.X_POSTING_MODE || "off";
  const tokenFile = arg("--token-file", root + "data/.x-token.enc");
  const sec = { clientId: process.env.X_CLIENT_ID, clientSecret: process.env.X_CLIENT_SECRET, keyHex: process.env.X_TOKEN_KEY, tokenFile, bootstrap: process.env.X_REFRESH_TOKEN };
  const haveKeys = !!(sec.clientId && sec.clientSecret && /^[0-9a-f]{64}$/i.test(sec.keyHex || "") && (sec.bootstrap || existsSync(tokenFile)));
  const canPost = live && mode === "live" && cfg.enabled !== false && haveKeys;
  if (live && !canPost) console.log(`LIVE requested but locked (mode=${mode}, credentials=${haveKeys ? "yes" : "no"}, config enabled=${cfg.enabled !== false}). Falling back to dry run.`);
  if (mode === "off" || mode === "paused") { console.log("X_POSTING_MODE=" + mode + ": nothing to do."); return; }

  const news = readJson(root + "data/news.json", { items: [] }).items;
  const incidents = readJson(root + "data/incidents.json", { incidents: [] }).incidents;
  const threat = readJson(root + "data/threat.json", {});
  let posted = 0, token = null;
  const tok = async () => (token ||= await login(sec));
  // 1) finish any reply that failed last time
  for (const p of state.posted.filter((p) => p.postId && !p.replyId && p.replyText)) {
    console.log("retry reply for", p.id);
    if (!canPost) continue;
    try { const r = await xcall("/2/tweets", { text: p.replyText, reply: { in_reply_to_tweet_id: p.postId } }, await tok()); p.replyId = r.data.id; writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n"); } catch (e) { console.error(String(e)); }
  }
  while (posted < max) {
    const pick = pickNext({ news, incidents, threat, state, cfg });
    if (!pick.item) { console.log("Nothing to post.", JSON.stringify(pick.skipped)); break; }
    const c = compose(pick.item, cfg), bad = problems(c, cfg);
    console.log(JSON.stringify({ would: canPost ? "post" : "dry-run", kind: pick.kind, id: pick.item.id, text: c.text, reply: c.reply, image: c.image, estCostUSD: 0.215 }, null, 1));
    if (bad.length) { console.error("BLOCKED:", bad.join("; ")); state.posted.push({ id: pick.item.id, at: new Date().toISOString(), kind: "blocked", reason: bad }); if (canPost) writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n"); posted++; continue; }
    if (!canPost) break;
    if (!(await waitForUrl(cfg.siteUrl + pick.item.url, waitMin))) { console.log("Article not live yet; will retry next run."); break; }
    let mediaIds;
    if (existsSync(root + c.image)) {
      const m = await xcall("/2/media/upload", { media: readFileSync(root + c.image).toString("base64"), media_category: "tweet_image" }, await tok());
      mediaIds = [m.data?.id || m.media_id_string];
    }
    const rec = { id: pick.item.id, at: new Date().toISOString(), kind: pick.kind, replyText: c.reply };
    state.posted.push(rec); writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n");   // record first: a crash can never double-post
    const main = await xcall("/2/tweets", { text: c.text, ...(mediaIds ? { media: { media_ids: mediaIds } } : {}) }, await tok());
    rec.postId = main.data.id; writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n");
    try { const r = await xcall("/2/tweets", { text: c.reply, reply: { in_reply_to_tweet_id: rec.postId } }, await tok()); rec.replyId = r.data.id; } catch (e) { console.error("reply failed, will retry:", String(e)); }
    writeFileSync(statePath, JSON.stringify(state, null, 1) + "\n");
    posted++;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
