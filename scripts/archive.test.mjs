import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sections, readNext, archiveHtml } from "./archive.mjs";
import { newsSitemap } from "./pages.mjs";
import { stats, tickerFresh, tickerItemHtml } from "../assets/render.js";

const news = JSON.parse(readFileSync(new URL("../data/news.json",import.meta.url),"utf8")).items;
const now = Date.parse("2026-12-25T04:59:00Z"); // Dec 24, 11:59 pm in New York
test("archive lists every internal article once and orders each topic newest first",()=>{
  const groups = sections(news);
  const paths = groups.flatMap(t=>t.items.map(n=>n.url));
  assert.deepEqual(paths.sort(),news.filter(n=>n.internal).map(n=>n.url).sort());
  assert.equal(new Set(paths).size,paths.length);
  for (const t of groups) {
    const dates = t.items.map(n=>n.date);
    assert.deepEqual(dates,[...dates].sort().reverse());
  }
  assert.match(archiveHtml([{internal:true,id:"future",title:"A & B",date:"2026-12-20",url:"/news/future.html"}]),/id="reports".*A &amp; B/);
});
test("recommendations preserve the editor's links and exclude the current page",()=>{
  const group = sections(news).find(t=>t.items.length>2);
  const [a,b,c] = group.items;
  const link = n=>'<a href="'+n.url+'">Story</a>';
  const extra = readNext(a,news,link(b));
  assert.ok(!extra.includes(a.url) && !extra.includes(b.url));
  assert.equal(extra.match(/href="\/news\//g).length,1);
  assert.ok(extra.includes("/archive.html#"+group.id));
  assert.ok(!readNext(a,news,link(b)+link(c)).includes('href="/news/'));
});
test("seven-day stats roll over at New York midnight and exclude future records",()=>{
  const rows = [17,18,24,25].map(d=>({date:"2026-12-"+d,aiLink:d===18?"confirmed":"claimed"}));
  rows.push({date:"2026-12-24",aiLink:"experimental"},{date:"2026-12-24",aiLink:"none"});
  assert.equal(stats(rows,now).week,2);
  assert.equal(stats(rows,now).weekConfirmed,1);
  assert.equal(stats(rows,now+60000).weekConfirmed,0);
  assert.equal(stats(rows,now+8*86400000).week,0);
});
test("policy and research do not trigger breaking incident alerts",()=>{
  const n={internal:true,publishedAt:new Date(now).toISOString(),aiLink:"confirmed",title:"Example",url:"/news/example.html"};
  assert.ok(tickerFresh([n],now));
  for (const override of [{newsOnly:true},{aiLink:"none"},{aiLink:"experimental"}]) assert.ok(!tickerFresh([{...n,...override}],now));
  assert.match(tickerItemHtml({...n,newsOnly:true,section:"AI defense"},now),/>AI DEFENSE</);
});
test("news sitemap uses publication time, excludes future, external and 48-hour-old articles",()=>{
  const root=mkdtempSync(join(tmpdir(),"aan-sitemap-"))+"/";
  try {
    const items=[-1,0,48*3600000-1,48*3600000,10].map((age,i)=>({internal:i!==4,publishedAt:new Date(now-age).toISOString(),date:"2026-12-20",url:"/news/"+i+".html",title:"A & B"}));
    assert.equal(newsSitemap({root,SITE:"https://example.org",news:{items},now:new Date(now)}),2);
    const xml=readFileSync(root+"news-sitemap.xml","utf8");
    assert.ok(xml.includes(items[1].publishedAt) && xml.includes(items[2].publishedAt) && xml.includes("A &amp; B"));
  } finally {rmSync(root,{recursive:true,force:true});}
});
test("related article links use URLs for destinations and point to published pages",()=>{
  const paths = new Set(news.filter(n=>n.internal).map(n=>n.url));
  for (const path of paths) {
    const html=readFileSync(new URL(".."+path,import.meta.url),"utf8");
    assert.doesNotMatch(html, /<a [^>]*href="[^"]*"[^>]*>\s*\/news\/[a-z0-9-]+\.html\s*<\/a>/i,path);
    for (const [,url] of html.matchAll(/<a [^>]*href="(\/news\/[^"#?]+\.html)/g)) {
      assert.ok(paths.has(url),path+" links to "+url);
    }
  }
});
