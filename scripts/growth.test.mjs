import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { checkProposal, renderPage } from "./autopublish.mjs";
import * as G from "./growth.mjs";

delete process.env.AUTOPUBLISH_PAUSED;
const URL_ = "https://aiattacknews.com/news/example-story.html";
const TITLE = "Example agency says attackers used an AI agent against its portal";

test("follow button points at the @AIAttackNews follow dialog", () => {
  const h = G.followButton();
  assert.match(h, /href="https:\/\/x\.com\/intent\/follow\?screen_name=AIAttackNews"/);
  assert.match(h, /Follow @AIAttackNews/);
  assert.match(h, /rel="noopener"/);
});
test("header has the follow button and only the public brand", () => {
  const h = G.headerHtml();
  assert.match(h, /<header class="site-head">/); assert.match(h, /follow-btn/); assert.match(h, /<nav aria-label="Sections">/);
});
test("story CTA offers the weekly brief alongside the existing X follow button", () => {
  const h = G.followCta();
  assert.match(h, /class="sh-row">.*class="follow-btn follow-lg".*href="https:\/\/x\.com\/intent\/follow\?screen_name=AIAttackNews".*class="sh-btn follow-lg" href="\/#newsletter">Get the free weekly brief<\/a>/);
  assert.equal((h.match(/href="\/#newsletter"/g) || []).length, 1);
  assert.match(readFileSync(new URL("../index.html", import.meta.url), "utf8"), /id="newsletter"/);
});
test("X share link carries title, url, utm and via", () => {
  const u = G.shareUrls(URL_, TITLE);
  assert.ok(u.x.startsWith("https://x.com/intent/post?"));
  const q = new URL(u.x).searchParams;
  assert.equal(q.get("text"), TITLE);
  assert.equal(q.get("url"), URL_ + "?utm_source=x&utm_medium=share");
  assert.equal(q.get("via"), "AIAttackNews");
});
test("every share target is its own utm_source and a plain https link", () => {
  const u = G.shareUrls(URL_, TITLE);
  assert.match(decodeURIComponent(u.linkedin), /utm_source=linkedin&utm_medium=share/);
  assert.match(decodeURIComponent(u.reddit), /utm_source=reddit&utm_medium=share/);
  assert.match(decodeURIComponent(u.whatsapp), /utm_source=whatsapp&utm_medium=share/);
  assert.match(u.copy, /utm_source=copy/);
  for (const k of ["x", "linkedin", "reddit", "whatsapp"]) assert.match(u[k], /^https:\/\//);
});
test("a very long title is shortened for X but kept whole for Reddit", () => {
  const long = "Word ".repeat(80).trim();
  const u = G.shareUrls(URL_, long);
  assert.ok(new URL(u.x).searchParams.get("text").length <= 220);
  assert.equal(new URL(u.reddit).searchParams.get("title"), long);
});
test("share block has X, copy, LinkedIn, Reddit, WhatsApp and a hidden native button", () => {
  const h = G.shareBlock({ url: URL_, title: TITLE });
  for (const s of ["Share on X", "Copy link", "LinkedIn", "Reddit", "WhatsApp", "data-native hidden"]) assert.ok(h.includes(s), s);
  assert.ok(!/<script/i.test(h));
});
test("share and follow add no third-party script or tracker", () => {
  const h = G.ctaBlock({ url: URL_, title: TITLE });
  assert.ok(!/<script[^>]+src=/i.test(h), "no external script");
  assert.ok(!/<iframe|<img/i.test(h));
  assert.match(h, /navigator\.share/);
  assert.match(h, /Get the next AI attack first: follow @AIAttackNews/);
});
test("titles with HTML characters are escaped in share markup", () => {
  const h = G.shareBlock({ url: URL_, title: 'A "quoted" <b>title</b> & more' });
  assert.ok(!h.includes("<b>title"));
});

// ---- What to do ----
const doc = (...ps) => `<html><body><main><article><div class="topic">x</div><h1>T</h1><p class="deck">Deck.</p><p class="meta">AI Attack News · Published</p>${ps.join("")}<p class="meta">Prepared by our AI editorial assistant</p><aside>Sources · <a href="https://a.example/x">A</a></aside></article></main></body></html>`;
test("no defensive guidance in the story means no box", () => {
  const h = doc("<p>Attackers reached a test database on Tuesday. The agency took the portal offline. It has not said how many people were affected.</p>");
  assert.deepEqual(G.deriveWhatToDo(h), []);
  assert.equal(G.wtdBlock([], "derived"), "");
});
test("guidance is quoted unchanged from the story text", () => {
  const s = "The vendor advises customers to update to version 0.8.6 and rotate exposed tokens.";
  const items = G.deriveWhatToDo(doc(`<p>Attackers got in on Tuesday. ${s}</p>`));
  assert.deepEqual(items, [s]);
});
test("sentences that deny or only describe are not guidance", () => {
  const items = G.deriveWhatToDo(doc("<p>The advisory does not recommend any workaround for the flaw.</p><p>Attackers disabled the security tools and rotated their own keys.</p><p>People due payments should still receive them as scheduled, the department said.</p>"));
  assert.deepEqual(items, []);
});
test("a pronoun sentence is kept with the sentence before it", () => {
  const items = G.deriveWhatToDo(doc("<p>CISA published an alert on Monday. It recommends revoking stolen credentials and isolating affected hosts.</p>"));
  assert.equal(items.length, 1);
  assert.match(items[0], /^CISA published an alert on Monday\. It recommends revoking/);
});
test("version numbers and abbreviations do not split sentences", () => {
  assert.deepEqual(G.sentences("The U.S. agency advises updating to 0.8.6 now. Next one."), ["The U.S. agency advises updating to 0.8.6 now.", "Next one."]);
});
test("corrections, deck, sources and related links are never used", () => {
  const h = doc("<p><strong>Correction, November 23, 2026.</strong> The maintainers recommend upgrading to version 0.8.6 today.</p>").replace("</article>", "<h2>Related coverage</h2><ul><li>CISA advises everyone to patch right now</li></ul></article>");
  assert.deepEqual(G.deriveWhatToDo(h), []);
});
test("the box is capped at four items", () => {
  const ps = Array.from({ length: 8 }, (_, i) => `<p>The vendor ${i} advises customers to apply the vendor patch for product ${i} immediately.</p>`);
  assert.equal(G.deriveWhatToDo(doc(...ps)).length, 4);
});
test("derived and editor boxes are marked, escaped and sourced", () => {
  const e = G.wtdBlock(["Apply the <b>patch</b> now"], "editor", [{ name: "Vendor", url: "https://v.example/a" }]);
  assert.match(e, /data-wtd="editor"/); assert.ok(!e.includes("<b>patch")); assert.match(e, /Guidance from the sources cited on this page: <a href="https:\/\/v\.example\/a"/);
  assert.match(G.wtdBlock(["x y z"], "derived"), /data-wtd="derived"/);
});

// ---- proposals: optional page.whatToDo ----
const now = new Date("2026-12-02T15:00:00Z");
const para = "word ".repeat(70).trim() + ".";
const withPage = () => ({
  slug: "example-agency-ai-intrusion",
  news: { id: "example-agency-ai-intrusion", date: "2026-12-02", title: "Example agency says attackers used an AI agent against its portal", summary: "The agency said on Wednesday that an automated AI agent probed its public portal and reached a test database. It says no citizen records were taken. Outside researchers have not verified the AI claim.", section: "AI-assisted attacks", aiLink: "claimed", sources: [{ name: "Reuters", url: "https://www.reuters.com/world/example-1" }, { name: "BBC", url: "https://www.bbc.com/news/example-2" }] },
  incident: { id: "example-agency-2026", date: "2026-12-02", type: "assisted", aiRole: "AI agent (agency assessment)", aiLink: "claimed", title: "Example agency says attackers used an AI agent against its portal", summary: "The agency said an AI agent probed its portal.", notes: ["Unconfirmed: no outside verification of the AI claim."], status: "Investigation underway", severity: "medium", target: "Example agency portal", sources: [{ label: "Reuters", url: "https://www.reuters.com/world/example-1" }, { label: "BBC", url: "https://www.bbc.com/news/example-2" }] },
  page: { sections: [{ h2: "What happened", paragraphs: [para] }, { h2: "Timeline", paragraphs: [para] }, { h2: "What is not known", paragraphs: [para] }] }
});
const run = (p) => checkProposal(p, { offline: true, now });
const has = (r, re) => r.reasons.some((x) => re.test(x));
test("a page without whatToDo still passes and has no box", async () => {
  const p = withPage(); const r = await run(p); assert.ok(r.ok, r.reasons.join(";"));
  const html = renderPage({ ...p, news: { ...p.news, updated: p.news.date } });
  assert.ok(!html.includes('class="wtd"'));
});
test("an editor-filled whatToDo with its sources renders the box", async () => {
  const p = withPage();
  p.page.whatToDo = ["Reuters reports the agency asked users to reset their portal passwords."]; p.page.whatToDoFrom = ["https://www.reuters.com/world/example-1"];
  const r = await run(p); assert.ok(r.ok, r.reasons.join(";"));
  const html = renderPage({ ...p, news: { ...p.news, updated: p.news.date } });
  assert.match(html, /data-wtd="editor"/); assert.match(html, /reset their portal passwords/); assert.match(html, /<a href="https:\/\/www\.reuters\.com\/world\/example-1" rel="noopener">Reuters<\/a>/);
  assert.match(html, /<meta name="twitter:site" content="@AIAttackNews">/); assert.match(html, /follow-btn/);
});
test("whatToDo without a cited source is rejected", async () => {
  const p = withPage(); p.page.whatToDo = ["Reset your portal password right away."];
  assert.ok(has(await run(p), /whatToDoFrom/));
  p.page.whatToDoFrom = ["https://www.example.org/not-a-cited-source"]; assert.ok(has(await run(p), /whatToDoFrom/));
});
test("whatToDo with HTML, a personal email or a bad shape is rejected", async () => {
  const p = withPage(); p.page.whatToDoFrom = ["https://www.reuters.com/world/example-1"];
  p.page.whatToDo = ["Apply the <b>patch</b> from the vendor today."]; assert.ok(has(await run(p), /HTML/));
  p.page.whatToDo = ["Write to davicarleial@gmail.com if you are affected."]; assert.ok(has(await run(p), /email|personal name/));
  p.page.whatToDo = "just a string"; assert.ok(has(await run(p), /whatToDo must be/));
  p.page.whatToDo = ["short"]; assert.ok(has(await run(p), /whatToDo must be/));
});

// ---- the built site: every story has the growth pieces and a complete social card ----
const NEWS = new URL("../news/", import.meta.url).pathname;
const stories = readdirSync(NEWS).filter((f) => f.endsWith(".html"));
test("every story page has Follow, share, end call to action and a complete social card", () => {
  assert.ok(stories.length > 10);
  for (const f of stories) {
    const h = readFileSync(NEWS + f, "utf8");
    assert.deepEqual(G.socialMetaMissing(h), [], f);
    assert.match(h, /<meta name="twitter:site" content="@AIAttackNews">/, f);
    assert.match(h, /<header class="site-head">[\s\S]*follow-btn/, f);
    assert.ok(h.includes("<!--share-top-->") && h.includes("<!--cta-->"), f);
    assert.match(h, /Get the next AI attack first: follow @AIAttackNews/, f);
    assert.match(h, /utm_source%3Dx%26utm_medium%3Dshare/, f);
    assert.equal((h.match(/class="wtd"/g) || []).length <= 1, true, f);
    assert.ok(!/davicarleial|carleial|gmail\.com/i.test(h), f);
  }
});
test("homepage and trust pages carry the Follow button and twitter:site", () => {
  for (const f of ["index.html", "about.html", "cases.html", "methodology.html", "corrections.html", "privacy.html"]) {
    const h = readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.match(h, /follow-btn/, f); assert.match(h, /twitter:site" content="@AIAttackNews"/, f);
  }
  assert.match(readFileSync(new URL("../index.html", import.meta.url), "utf8"), /class="follow-hero"/);
});
test("dark story pages use the homepage palette and fonts", () => {
  const css = readFileSync(NEWS + "article.css", "utf8"), app = readFileSync(new URL("../assets/app.css", import.meta.url), "utf8");
  for (const v of ["--bg:#000", "--acc:#ff5b1f", '"Geist"']) { assert.ok(css.includes(v), v); assert.ok(app.includes(v), v); }
  assert.ok(!/#f6f8fa|#172636/i.test(css), "no leftover light theme colors");
});
