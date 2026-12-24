import test from "node:test";
import assert from "node:assert/strict";
import { checkProposal, renderPage, regDomain, isTrusted } from "./autopublish.mjs";

delete process.env.AUTOPUBLISH_PAUSED;
const now = new Date("2026-12-02T15:00:00Z");
const good = () => ({
  slug: "example-agency-ai-intrusion",
  news: { id: "example-agency-ai-intrusion", date: "2026-12-02", title: "Example agency says attackers used an AI agent against its portal", summary: "The agency said on Wednesday that an automated AI agent probed its public portal and reached a test database. It says no citizen records were taken. Outside researchers have not verified the AI claim.", section: "AI-assisted attacks", aiLink: "claimed", sources: [{ name: "Reuters", url: "https://www.reuters.com/world/example-1" }, { name: "Example Agency", url: "https://www.example-agency.gov/statement-1" }] },
  incident: { id: "example-agency-2026", date: "2026-12-02", type: "assisted", aiRole: "AI agent (agency assessment)", aiLink: "claimed", title: "Example agency says attackers used an AI agent against its portal", summary: "The agency said an AI agent probed its portal.", notes: ["Unconfirmed: no outside verification of the AI claim."], status: "Investigation underway", severity: "medium", target: "Example agency portal", sources: [{ label: "Reuters", url: "https://www.reuters.com/world/example-1" }, { label: "Example Agency", url: "https://www.example-agency.gov/statement-1" }] },
  page: null
});
const run = (p, o = {}) => checkProposal(p, { offline: true, now, ...o });
const has = (r, re) => r.reasons.some((x) => re.test(x));

test("a sourced, labelled proposal passes", async () => { const r = await run(good()); assert.deepEqual(r.reasons, []); assert.ok(r.ok); });
test("one source is rejected", async () => { const p = good(); p.news.sources.pop(); const r = await run(p); assert.ok(has(r, /at least 2 sources/)); });
test("two links to one domain are rejected", async () => { const p = good(); p.news.sources[1] = { name: "Reuters 2", url: "https://www.reuters.com/world/example-2" }; const r = await run(p); assert.ok(has(r, /2 independent reputable domains/)); });
test("unknown outlet does not count", async () => { const p = good(); p.news.sources[0] = { name: "Blog", url: "https://random-blog.example/post" }; const r = await run(p); assert.ok(has(r, /independent reputable/)); });
test("social posts are rejected", async () => { const p = good(); p.news.sources.push({ name: "X", url: "https://x.com/someone/status/1" }); const r = await run(p); assert.ok(has(r, /social media/)); });
test("rumor labels need an Unconfirmed note", async () => { const p = good(); p.news.aiLink = p.incident.aiLink = "suspected"; p.incident.notes = []; const r = await run(p); assert.ok(has(r, /needs a note/)); });
test("claimed needs attribution", async () => { const p = good(); p.news.summary = "Attackers used an AI agent against the portal of an agency and reached a test database, according to nobody in particular but stated as plain fact here."; p.news.summary = p.news.summary.replace("according to", "per"); const r = await run(p); assert.ok(has(r, /attribute the claim/)); });
test("missing AI label is rejected", async () => { const p = good(); delete p.news.aiLink; const r = await run(p); assert.ok(has(r, /aiLink/)); });
test("personal email and name are rejected", async () => { const p = good(); p.news.summary += " Contact davicarleial@gmail.com"; const r = await run(p); assert.ok(has(r, /email/)); assert.ok(has(r, /personal name/)); });
test("contact@ is allowed", async () => { const p = good(); p.incident.notes.push("Send corrections to contact@aiattacknews.com."); const r = await run(p); assert.ok(r.ok, r.reasons.join(";")); });
test("stale news is rejected", async () => { const p = good(); p.news.date = p.incident.date = "2026-11-20"; const r = await run(p); assert.ok(has(r, /older than 3 days/)); });
test("future date is rejected", async () => { const p = good(); p.news.date = "2026-12-09"; const r = await run(p); assert.ok(has(r, /future/)); });
test("duplicate of an existing story is rejected", async () => { const p = good(); p.news.title = "Canada says AI-enabled tools were used to breach its export permit system"; p.news.summary = "Canada says AI-enabled tools were used to breach its export permit system, officials said, affecting about 125,000 documents."; const r = await run(p); assert.ok(has(r, /too similar/)); });
test("reusing an existing source URL is rejected", async () => { const p = good(); p.news.sources[0].url = "https://www.cisa.gov/news-events/alerts/2026/11/30/defending-against-malicious-use-agentic-offensive-frameworks"; const r = await run(p); assert.ok(has(r, /already used/)); });
test("html in text is rejected", async () => { const p = good(); p.news.title += " <script>"; const r = await run(p); assert.ok(has(r, /HTML/)); });
test("critical severity is held for a human", async () => { const p = good(); p.incident.severity = "critical"; const r = await run(p); assert.ok(r.hold && !r.ok); });
test("kill switch pauses publishing", async () => { const r = await run(good(), { cfg: { enabled: false } }); assert.ok(r.paused && !r.ok); });
test("daily limit applies", async () => { const r = await run(good(), { cfg: { maxPerDay: 0 } }); assert.ok(has(r, /daily limit/)); });
test("confirmed needs a primary source", async () => { const p = good(); p.news.aiLink = p.incident.aiLink = "confirmed"; p.incident.notes = []; p.news.sources = [{ name: "Reuters", url: "https://www.reuters.com/a" }, { name: "AP", url: "https://apnews.com/b" }]; p.incident.sources = [{ label: "Reuters", url: "https://www.reuters.com/a" }, { label: "AP", url: "https://apnews.com/b" }]; const r = await run(p); assert.ok(has(r, /primary source/)); });
test("page needs a what-is-not-known section", async () => {
  const p = good(); const para = "word ".repeat(70).trim() + ".";
  p.page = { sections: [{ h2: "What happened", paragraphs: [para] }, { h2: "Timeline", paragraphs: [para] }, { h2: "Response", paragraphs: [para] }] };
  const r = await run(p); assert.ok(has(r, /What is not known/));
  p.page.sections[2].h2 = "What is not known"; const r2 = await run(p); assert.ok(r2.ok, r2.reasons.join(";"));
  const html = renderPage({ ...p, news: { ...p.news, updated: p.news.date } }); assert.match(html, /Prepared by our AI editorial assistant/); assert.ok(!html.includes("<script>alert"));
});
test("domain helpers", () => { assert.equal(regDomain("https://www.bbc.co.uk/news/x"), "bbc.co.uk"); assert.ok(isTrusted("https://www.ncsc.gov.uk/x")); assert.ok(isTrusted("https://www.canada.ca/x")); assert.ok(!isTrusted("https://evil.example/x")); });

// ---- confirmed-cases list (optional `case` in a proposal) ----
const goodCase = () => {
  const p = good();
  p.news.aiLink = p.incident.aiLink = "confirmed"; p.incident.notes = [];
  p.news.summary = "The agency said on Wednesday that an automated AI agent probed its public portal and reached a test database. It says no citizen records were taken, and that the AI role is confirmed by its own logs.";
  p.case = {
    id: p.slug, date: "2026-12-02", dateLabel: "Dec 2, 2026", dateKind: "activity", confirmedOn: "2026-12-02",
    title: "Example agency says an AI agent probed its public portal", attacker: "Unattributed.", victim: "The example agency's public portal.",
    aiKind: "agent", aiUse: "An automated AI agent probed the portal and reached a test database.", basis: "government",
    basisText: "Statement by the agency, Dec 2, 2026.", summary: "The agency says no citizen records were taken.", caveat: "The agency has not named the tool or the attacker.",
    incident: p.incident.id, story: null, sources: [{ label: "Example Agency", url: "https://www.example-agency.gov/statement-1" }, { label: "Reuters", url: "https://www.reuters.com/world/example-1" }]
  };
  return p;
};
test("a confirmed case with two reputable sources passes", async () => { const r = await run(goodCase()); assert.deepEqual(r.reasons, []); assert.ok(r.ok); });
test("a case is refused for rumor labels", async () => { const p = goodCase(); p.news.aiLink = p.incident.aiLink = "suspected"; p.incident.notes = ["Unconfirmed: guess."]; const r = await run(p); assert.ok(has(r, /case needs AI link/)); });
test("a case is refused for lab-test incidents", async () => { const p = goodCase(); p.incident.type = "experimental"; const r = await run(p); assert.ok(has(r, /incident type/)); });
test("case sources must be on the story", async () => { const p = goodCase(); p.case.sources[1] = { label: "Other", url: "https://www.bbc.com/news/other" }; const r = await run(p); assert.ok(has(r, /already listed/)); });
test("a case needs two different domains", async () => { const p = goodCase(); p.case.sources.pop(); const r = await run(p); assert.ok(has(r, /at least 2 sources|2 sources from different/)); });
test("a case with basis government needs a government source", async () => { const p = goodCase(); p.case.basis = "government"; p.news.sources = [{ name: "Reuters", url: "https://www.reuters.com/world/example-1" }, { name: "Microsoft", url: "https://www.microsoft.com/en-us/security/blog/example-1" }]; p.incident.sources = [{ label: "Reuters", url: "https://www.reuters.com/world/example-1" }, { label: "Microsoft", url: "https://www.microsoft.com/en-us/security/blog/example-1" }]; p.case.sources = p.incident.sources; const r = await run(p); assert.ok(has(r, /government source/)); });
test("case text cannot hold an owner name or html", async () => { const p = goodCase(); p.case.summary += " <b>x</b> Davi"; const r = await run(p); assert.ok(has(r, /HTML|personal name/)); });
test("an existing case id is refused", async () => { const p = goodCase(); p.slug = p.news.id = p.case.id = "fbi-artex-flash-2026"; const r = await run(p); assert.ok(has(r, /case id already exists/)); });
test("confirmedOn cannot be stale", async () => { const p = goodCase(); p.case.confirmedOn = "2026-11-20"; const r = await run(p); assert.ok(has(r, /confirmedOn/)); });

function background() {
  const {slug, news} = good();
  news.section = "AI defense";
  news.aiLink = "none";
  news.title = "Agency introduces an AI defense program for public services";
  news.summary = "The agency says its new program will support teams reviewing AI security alerts across public services.";
  const sections = ["What changed", "Public services", "What is unknown"].map(h2 => ({h2, paragraphs:["example ".repeat(65)]}));
  return {slug, news, newsOnly:true, page:{sections}};
}
test("news only accepts four clearly defined sections with attributed sourcing", async () => {
  for (const section of ["AI defense", "Government and policy", "AI company security", "Security research"]) {
    const p = background(); p.news.section = section;
    assert.deepEqual((await run(p)).reasons, []);
    assert.match(renderPage(p), /adds no attack/);
  }
});
test("background cannot inject a case, incident, severity or attack classification", async () => {
  for (const patch of [{case:{}}, {incident:good().incident}, {developing:true}, {page:null}, {newsOnly:false}]) {
    assert.equal((await run({...background(), ...patch})).ok, false);
  }
  for (const patch of [{incident:"abc"}, {severity:"high"}, {aiLink:"confirmed"}, {section:"Incident report"}, {sources:good().news.sources.slice(1)}, {sources:[good().news.sources[0], {name:"AP",url:"https://apnews.com/example"}]}]) {
    const p = background(); Object.assign(p.news, patch);
    assert.equal((await run(p)).ok, false);
  }
});
