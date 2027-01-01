import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { pickNext, compose, problems, sealToken, openToken, isBreaking, monthlyReserved, liveBudget, validateState, validateConfig, readState, etDay } from "./xpost.mjs";

const cfg = JSON.parse(readFileSync(new URL("../data/social.json", import.meta.url))).x;
const now = Date.parse("2026-12-02T15:00:00Z");
const mk = (id, mins, over = {}) => ({ id, title: "Title " + id, summary: "s", section: "Cloud security", aiLink: "reported", auto: true, internal: true, url: "/news/" + id + ".html", publishedAt: new Date(now - mins * 60000).toISOString(), sources: [{ name: "The Register", url: "https://theregister.com/a" }, { name: "Dark Reading", url: "https://darkreading.com/b" }], ...over });
const base = { incidents: [], threat: {}, now, cfg, state: { posted: [] } };
const rec = (id, format, m, over = {}) => ({ id, titleKey: "title " + id, at: new Date(now - m * 60000).toISOString(), kind: "regular", format, phase: "reserved", ...over });
const withState = (posted, news, extra = {}) => pickNext({ ...base, state: { posted }, news, ...extra });

test("picks strongest available eligible link, not merely newest; rejects invalid or stale items", () => {
  const news = [mk("suspected", 1, { aiLink: "suspected" }), mk("new", 5), mk("verified", 80, { aiLink: "confirmed" }), mk("old", 600), mk("future", -1)];
  const p = pickNext({ ...base, news });
  assert.equal(p.item.id, "verified"); assert.equal(p.format, "linked");
});

test("requires canonical own auto-published reports with two independent recognized source domains", () => {
  const news = [mk("a", 10, { publishedAt: undefined }), mk("b", 10, { internal: false }), mk("c", 10, { auto: false }),
    mk("d", 10, { url: "https://evil.example/news/d.html" }), mk("e", 10, { sources: [{ name: "The Register", url: "https://theregister.com/one" }, { name: "Register Blog", url: "https://blog.theregister.com/two" }] }),
    mk("f", 10, { sources: [{ name: "Unknown", url: "https://unknown.example/a" }, { name: "Dark Reading", url: "https://darkreading.com/b" }] })];
  assert.equal(pickNext({ ...base, news }).item, null);
});

test("allows verified defense/security context only; holds political, operational and unconfirmed headlines", () => {
  const context = mk("context", 20, { newsOnly: true, aiLink: "none", section: "AI defense", title: "Cloudflare reports an increase in security response requests" });
  const held = [
    mk("dev", 10, { developing: true, aiLink: "confirmed" }),
    mk("claim", 10, { aiLink: "claimed" }),
    mk("political", 10, { aiLink: "none", newsOnly: true, section: "Government and policy" }),
    mk("exploit", 10, { aiLink: "confirmed", title: "CVE-2026-1234 exploit chain in server" }),
    mk("uncertain", 10, { title: "Researcher says suspected AI attack disrupted service" }),
    mk("political-title", 10, { title: "President urges people to vote for a party" }),
    mk("experiment", 10, { aiLink: "experimental" })
  ];
  assert.equal(pickNext({ ...base, news: held }).item, null);
  assert.equal(pickNext({ ...base, news: [context, ...held] }).item.id, "context");
});

test("all formats including breaking obey 45-minute throttle and deduplicate reserved IDs and headlines", () => {
  assert.equal(withState([rec("a", "linked", 10)], [mk("b", 5, { aiLink: "confirmed" })]).item, null);
  assert.equal(withState([rec("a", "linked", 100)], [mk("a", 5), mk("different", 5, { title: "Title a" })]).item, null);
  const p = withState([rec("a", "linked", 60)], [mk("b", 5)]);
  assert.equal(p.format, "standalone"); assert.equal(p.item.id, "b");
});

test("one linked and up to four standalone per ET day, no cross-format or old pending reply retry", () => {
  const published = [rec("a","linked",300), rec("b","standalone",240), rec("c","standalone",180), rec("d","standalone",120)];
  assert.equal(withState(published, [mk("f", 30)]).format, "standalone");
  published.push(rec("e","standalone",60));
  assert.equal(withState(published, [mk("f", 30)]).item, null);
  const legacy = { id: "legacy", kind: "regular", at: new Date(now - 60*60000).toISOString(), postId: "123", replyText: "pending old link" };
  assert.equal(withState([legacy], [mk("next", 20)]).format, "standalone");
  assert.equal(monthlyReserved({ posted: [legacy] }, now), 215);
});

test("ET date rolls over separately from UTC month; daily slots and monthly reserves independent", () => {
  const after = Date.parse("2026-12-02T05:50:00Z"); // 00:50 ET
  const before = Date.parse("2026-12-02T04:05:00Z"); // 23:05 previous ET date
  const p = rec("previous", "linked", 300, { at: new Date(before).toISOString() });
  assert.notEqual(etDay(new Date(before)), etDay(new Date(after)));
  assert.equal(withState([p], [mk("fresh", 5, { publishedAt: new Date(after - 1000).toISOString() })], { now: after }).format, "linked");
  assert.equal(monthlyReserved({ posted: [p] }, after), 200);
});

test("monthly costs include reservations and old ambiguous attempts, stop below approved cap", () => {
  const posted = Array.from({length: 49}, (_, i) => rec("id"+i, "linked", 60*24*(i+1), { at: new Date(Date.parse("2026-12-01T00:00:00Z")+ i*1000).toISOString() }));
  posted.push(rec("s1","standalone",300,{at:"2026-12-01T01:00:00Z"}),rec("s2","standalone",300,{at:"2026-12-01T02:00:00Z"}));
  assert.equal(monthlyReserved({ posted }, now), 9830);
  assert.equal(withState(posted,[mk("next",5)],{budgetMilli:10000}).format,"standalone");
  assert.equal(withState(posted,[mk("next",5)],{budgetMilli:9830}).item,null);
  assert.equal(withState(posted,[mk("next",5)],{budgetMilli:9800}).item,null);
});

test("operator console budget verification is current month, exact account and <= $10", () => {
  const env = { X_ACCOUNT_VERIFIED_HANDLE: "AIAttackNews", X_BUDGET_VERIFIED_MONTH_UTC: "2026-12", X_MONTHLY_CAP_USD: "10" };
  assert.equal(liveBudget(env,now),10000);
  assert.equal(liveBudget({...env,X_MONTHLY_CAP_USD:"8.50"},now),8500);
  for(const change of [{X_MONTHLY_CAP_USD:"10.01"}, {X_MONTHLY_CAP_USD:"0"}, {X_MONTHLY_CAP_USD:"Infinity"}, {X_ACCOUNT_VERIFIED_HANDLE:"wrong"}, {X_BUDGET_VERIFIED_MONTH_UTC:"2026-11"}])
    assert.equal(liveBudget({...env,...change},now),null);
  assert.equal(liveBudget(env,Date.parse("2027-01-01T00:00Z")),null);
  assert.equal(liveBudget({},now),null);
});

test("state/config fail closed rather than treating corruption as empty", (t) => {
  for(const s of [{}, {posted:null}, {posted:[{id:"bad",at:"not-a-date",kind:"regular"}]}, {posted:[rec("a","linked",100),rec("a","standalone",120)]}, {posted:[rec("a","surprise",100)]}, {posted:[rec("a","linked",100,{phase:"posted"})]}]) assert.throws(()=>validateState(s));
  for(const c of [{...cfg,maxLinkedPerDay:2},{...cfg,maxStandalonePerDay:5},{...cfg,minGapMinutes:44},{...cfg,newsOnlySections:["Government and policy"]},{...cfg,postableAiLinks:["claimed"]}]) assert.throws(()=>validateConfig(c));
  const p=mkdtempSync(join(tmpdir(),"x-state-test-")); t.after(()=>rmSync(p,{recursive:true,force:true}));
  assert.throws(()=>readState(join(p,"missing"),true));
  writeFileSync(join(p,"corrupt"),"{"); assert.throws(()=>readState(join(p,"corrupt")));
});

test("linked post includes exactly one canonical UTM URL; standalone has source attribution, no link or reply", () => {
  const item = mk("a", 5, { title: "Endpoint security update: researchers report improved detection" });
  const linked = compose(item, cfg, "linked"), plain = compose(item, cfg,"standalone");
  assert.deepEqual(problems(linked,cfg),[]); assert.deepEqual(problems(plain,cfg),[]);
  assert.match(linked.text,/https:\/\/aiattacknews\.com\/news\/a\.html\?utm_source=x&utm_medium=social&utm_campaign=daily_news$/);
  assert.match(plain.text,/Sources: The Register; Dark Reading/);
  assert.equal((plain.text.match(/https?:\/\//g)||[]).length,0);
  assert.equal("reply" in linked,false); assert.equal("reply" in plain,false); assert.equal("image" in linked,false);
  assert.match(plain.text,/Researcher reported/);
});

test("hard checks block unapproved urls, usernames, excess hashtags, long or unattributed posts", () => {
  const ok=compose(mk("a",5),cfg);
  for(const text of [ok.text+" #two",ok.text+" davi",ok.text+" @any",ok.text+" go to aiattacknews.com",ok.text+" https://a.io",ok.text+" example.xyz",ok.text+" "+ "a".repeat(300)]) assert.ok(problems({...ok,text},cfg).length);
  const linked=compose(mk("a",5),cfg,"linked");
  assert.ok(problems({...linked,text:linked.text+" https://outside.example"},cfg).length);
  const url="https://outside.example/news/a.html?utm_source=x&utm_medium=social&utm_campaign=daily_news";
  assert.ok(problems({...linked,url,text:linked.text.replace(linked.url,url)},cfg).length);
  assert.ok(problems({...ok,sourceCount:0},cfg).length);
  assert.ok(problems(compose(mk("long",5,{title:"word ".repeat(90)}),cfg),cfg).length);
});

test("breaking priority requires freshness, confirmed link, and serious/government/lead signal", () => {
  const it = mk("a",30,{aiLink:"confirmed",incident:"i"});
  assert.equal(isBreaking(it,{severity:"high"},{},now,cfg),true);
  assert.equal(isBreaking(it,{severity:"medium"},{},now,cfg),false);
  assert.equal(isBreaking(it,{severity:"medium"},{lead:"a"},now,cfg),true);
  assert.equal(isBreaking({...it,aiLink:"reported"},{severity:"high"},{},now,cfg),false);
  assert.equal(isBreaking(mk("o",300,{aiLink:"confirmed"}),{severity:"high"},{},now,cfg),false);
});

test("refresh token encryption round-trips; wrong key fails", () => {
  const key="11".repeat(32), sealed=sealToken("refresh-token-value",key);
  assert.ok(!sealed.includes("refresh-token-value")); assert.equal(openToken(sealed,key),"refresh-token-value");
  assert.throws(()=>openToken(sealed,"22".repeat(32)));
});

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),"x-run-")); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,"scripts","autopublish"),{recursive:true}); mkdirSync(join(dir,"assets")); mkdirSync(join(dir,"data"));
  for(const f of ["scripts/xpost.mjs","scripts/autopublish/trusted.json","assets/render.js","data/social.json"]) cpSync(new URL("../"+f,import.meta.url),join(dir,f));
  writeFileSync(join(dir,"data","news.json"),JSON.stringify({items:[mk("fixture",10,{publishedAt:new Date(Date.now()-60000).toISOString()})]}));
  writeFileSync(join(dir,"data","incidents.json"),'{"incidents":[]}'); writeFileSync(join(dir,"data","threat.json"),'{}');
  const git=(args,cwd=dir)=>execFileSync("git",args,{cwd,stdio:"pipe"});
  const remote=join(dir,"remote.git"), work=join(dir,"social");
  git(["init","--bare",remote]); mkdirSync(work); git(["init","-b","social"],work); git(["config","user.email","test@example.invalid"],work); git(["config","user.name","test"],work);
  const state=join(work,"x-posted.json"), token=join(work,"x-token.enc");
  writeFileSync(state,'{"posted":[]}'); git(["add","x-posted.json"],work); git(["commit","-qm","initial"],work); git(["remote","add","origin",remote],work); git(["push","origin","HEAD:social"],work);
  // Stub all fetches in the subprocess. The paid call asserts its current
  // article reservation AND encrypted token are already in the local bare
  // remote. The test never connects to an external network.
  const preload=join(dir,"mock.mjs");
  writeFileSync(preload,`
    import { execFileSync } from "node:child_process";
    import assert from "node:assert/strict";
    globalThis.fetch=async (u,o)=>{
      if(process.env.MOCK_MODE==="dry") throw new Error("dry attempted network");
      if(u.startsWith("https://aiattacknews.com/")) return {ok:true,status:200};
      if(u.endsWith("/2/oauth2/token")) return {ok:true,status:200,json:async()=>({access_token:"fake-access-token",refresh_token:"fake-rotated-token"})};
      assert.equal(u,"https://api.x.com/2/tweets");
      const remote=process.env.TEST_REMOTE;
      const ledger=JSON.parse(execFileSync("git",["--git-dir",remote,"show","social:x-posted.json"],{encoding:"utf8"}));
      assert.equal(ledger.posted.length,1); assert.equal(ledger.posted[0].phase,"reserved"); assert.equal(ledger.posted[0].format,"linked");
      assert.ok(execFileSync("git",["--git-dir",remote,"show","social:x-token.enc"],{encoding:"utf8"}).trim());
      const body=JSON.parse(o.body); assert.deepEqual(Object.keys(body),["text"]); assert.match(body.text,/utm_source=x/);
      if(process.env.MOCK_MODE==="fail") return {ok:false,status:503,json:async()=>({})};
      return {ok:true,status:201,json:async()=>({data:{id:"123456789"}})};
    }
  `);
  const env = { PATH:process.env.PATH, X_POSTING_MODE:"dry", MOCK_MODE:"dry", TEST_REMOTE:remote };
  const liveEnv={...env,X_POSTING_MODE:"live", MOCK_MODE:"success", X_CLIENT_ID:"fake",X_CLIENT_SECRET:"fake",X_REFRESH_TOKEN:"fake",X_TOKEN_KEY:"11".repeat(32),X_ACCOUNT_VERIFIED_HANDLE:"AIAttackNews",X_BUDGET_VERIFIED_MONTH_UTC:new Date().toISOString().slice(0,7),X_MONTHLY_CAP_USD:"10"};
  const run=(e,args=[])=>spawnSync(process.execPath,["--import",preload,join(dir,"scripts","xpost.mjs"),"--state",state,"--token-file",token,...args],{env:e,encoding:"utf8",cwd:dir});
  const ledger=()=>JSON.parse(git(["--git-dir",remote,"show","social:x-posted.json"]).toString());
  return {dir,work,remote,run,ledger,state,token,env,liveEnv};
}
test("dry run rehearses without network, ledger changes or token; missing live lock fails",t=>{
  const f=fixture(t);
  const r=f.run(f.env,["--live","--persist-git-state"]);
  assert.equal(r.status,0,r.stderr); assert.match(r.stdout,/"would": "dry-run"/);
  assert.deepEqual(f.ledger(),{posted:[]}); assert.equal(existsSync(f.token),false);
  const denied=f.run({...f.liveEnv,X_BUDGET_VERIFIED_MONTH_UTC:"old"},["--live","--persist-git-state"]);
  assert.equal(denied.status,1); assert.match(denied.stderr,/live posting locked/);
});
test("mock live call reserves remotely before request, records success, does not duplicate",t=>{
  const f=fixture(t);
  const r=f.run(f.liveEnv,["--live","--persist-git-state"]);
  assert.equal(r.status,0,r.stderr); assert.match(r.stdout,/post id: 123456789/);
  assert.equal(f.ledger().posted[0].phase,"posted");
  const again=f.run(f.liveEnv,["--live","--persist-git-state"]); assert.equal(again.status,0,again.stderr); assert.match(again.stdout,/Nothing to post/); assert.equal(f.ledger().posted.length,1);
});
test("uncertain post stays reserved on remote and next run does not retry",t=>{
  const f=fixture(t);
  const r=f.run({...f.liveEnv,MOCK_MODE:"fail"},["--live","--persist-git-state"]);
  assert.equal(r.status,1); assert.match(r.stderr,/ledger reserved/); assert.equal(f.ledger().posted[0].phase,"reserved");
  const again=f.run(f.liveEnv,["--live","--persist-git-state"]); assert.equal(again.status,0,again.stderr); assert.match(again.stdout,/Nothing to post/); assert.equal(f.ledger().posted.length,1);
});
