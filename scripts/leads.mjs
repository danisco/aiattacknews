// Lists unreviewed leads from the inbox branch for the hourly editor run.
//   node scripts/leads.mjs [--limit 12]          print JSON of fresh leads not yet reviewed or covered
//   node scripts/leads.mjs --mark ID [ID...] [--why skipped|published|duplicate]
// Reviewed ids live in triaged.json on the `inbox` branch so each lead is looked at once.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const args = process.argv.slice(2);
git("fetch", "-q", "origin", "inbox");
const show = (f) => { try { return JSON.parse(git("show", `origin/inbox:${f}`)); } catch { return null; } };
const triaged = show("triaged.json") || { ids: {} };

if (args[0] === "--mark") {
  const whyIx = args.indexOf("--why"); const why = whyIx > -1 ? args[whyIx + 1] : "reviewed";
  const ids = args.slice(1).filter((x, i, a) => !x.startsWith("--") && a[i - 1] !== "--why");
  const dir = mkdtempSync(tmpdir() + "/inbox-");
  try {
    git("worktree", "add", "--detach", dir, "origin/inbox");
    const run = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = (() => { try { return JSON.parse(readFileSync(dir + "/triaged.json", "utf8")); } catch { return { ids: {} }; } })();
      const now = new Date().toISOString();
      for (const id of ids) cur.ids[id] = { why, at: now };
      const cutoff = Date.now() - 21 * 864e5; for (const [k, v] of Object.entries(cur.ids)) if (Date.parse(v.at) < cutoff) delete cur.ids[k];
      writeFileSync(dir + "/triaged.json", JSON.stringify(cur, null, 1) + "\n");
      run("-c", "user.name=aiattacknews-editor", "-c", "user.email=contact@aiattacknews.com", "add", "triaged.json");
      run("-c", "user.name=aiattacknews-editor", "-c", "user.email=contact@aiattacknews.com", "commit", "-qm", `Reviewed ${ids.length} lead(s): ${why}`);
      try { run("push", "-q", "origin", "HEAD:inbox"); console.log(`marked ${ids.length} as ${why}`); break; }
      catch { run("fetch", "-q", "origin", "inbox"); run("reset", "-q", "--hard", "origin/inbox"); }
    }
  } finally { try { git("worktree", "remove", "--force", dir); } catch {} try { rmSync(dir, { recursive: true, force: true }); } catch {} }
  process.exit(0);
}

const limit = Number(args[args.indexOf("--limit") + 1]) || 12;
const cand = show("candidates.json"); if (!cand) { console.error("no candidates.json on inbox"); process.exit(2); }
const news = JSON.parse(readFileSync(root + "/data/news.json", "utf8")).items, inc = JSON.parse(readFileSync(root + "/data/incidents.json", "utf8")).incidents;
const canon = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/$/, "")).toLowerCase(); } catch { return u; } };
const used = new Set([...news, ...inc].flatMap((e) => (e.sources || []).map((s) => canon(s.url))));
const tok = (s) => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 3));
const jac = (a, b) => { const A = tok(a), B = tok(b); let n = 0; for (const x of A) if (B.has(x)) n++; return n / (A.size + B.size - n || 1); };
const out = cand.items.filter((c) => !triaged.ids[c.id] && !c.alreadyCovered && ![...used].some((u) => { const k = canon(c.url); return k.startsWith(u) || u.startsWith(k); }) && !news.some((e) => jac(c.title, e.title) >= 0.5))
  .sort((a, b) => (b.priority === "high") - (a.priority === "high") || (b.official || b.vendor) - (a.official || a.vendor) || b.published.localeCompare(a.published)).slice(0, limit)
  .map(({ id, url, title, source, official, vendor, published, aiTerms, priority }) => ({ id, url, title, source, official, vendor, published, aiTerms, priority }));
console.log(JSON.stringify({ count: out.length, collectedAt: cand.updated, leads: out }, null, 1));
