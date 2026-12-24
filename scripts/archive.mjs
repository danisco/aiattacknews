import {readFileSync} from "node:fs";
import {esc, fmtDate, AILINK} from "../assets/render.js";
const topics = JSON.parse(readFileSync(new URL("./topics.json", import.meta.url), "utf8"));
const byStory = new Map();
for (const t of topics) for (const id of t.stories) {
  if (byStory.has(id)) throw Error("Duplicate archive entry: " + id);
  byStory.set(id, t.id);
}
const fallback = {
  "AI defense":"defense", "Government and policy":"defense", "Security research":"defense",
  "AI company security":"providers", "AI provider security":"providers",
  "Warnings and policy":"defense", "Public services":"government", "Malware report":"malware",
  "Agent-run attacks":"agents", "AI supply chain":"software", "Infrastructure watch":"disruptions"
};
const group = n => byStory.get(n.id) || fallback[n.section] || "reports";
const groups = [...topics, {id:"reports",label:"Other reports"}];
export function sections(items) {
  const ordered = items.filter(n=>n.internal).sort((a,b) => b.date.localeCompare(a.date) || (b.publishedAt||"").localeCompare(a.publishedAt||""));
  return groups.map(t=>({...t,items:ordered.filter(n=>group(n)===t.id)})).filter(t=>t.items.length);
}
export function archiveHtml(items) {
  const list = sections(items);
  const jumps = list.map(t=>`<a href="#${t.id}">${esc(t.label)} <span>${t.items.length}</span></a>`).join("");
  const story = n => `<li><div><time datetime="${esc(n.date)}">${fmtDate(n.date)}</time> · ${esc(n.newsOnly ? n.section : (n.developing ? "Developing" : (AILINK[n.aiLink] || AILINK.none).short))}</div><a href="${esc(n.url)}">${esc(n.title)}</a></li>`;
  return `<nav class="jump" aria-label="Browse by topic">${jumps}</nav>` + list.map(t=>`<section id="${t.id}"><h2>${esc(t.label)}</h2><ol>${t.items.map(story).join("")}</ol><a class="back" href="#topics">Back to topics ↑</a></section>`).join("\n");
}

// Keep hand-written recommendations. Add links only where they are missing.
export function readNext(n, items, body) {
  const topic = groups.find(t=>t.id===group(n));
  const cited = new Set(Array.from(body.matchAll(/href="(\/news\/[a-z0-9-]+\.html)"/g),m=>m[1]).filter(u=>u!==n.url));
  const terms = s => new Set(s.toLowerCase().match(/[a-z0-9]{4,}/g)?.filter(w=>!["says","data","with","after","attack","attacks","cyberattack","from","used","report","reports","uses","using","over","about"].includes(w)) || []);
  const focus = terms(n.title);
  const score = r => [...terms(r.title)].filter(w=>focus.has(w)).length;
  const candidates = items.filter(r=>r.internal && r.url!==n.url && group(r)===topic.id && !cited.has(r.url) && (topic.id!=="reports" || score(r)>0));
  const picks = candidates.sort((a,b)=>score(b)-score(a)||b.date.localeCompare(a.date)).slice(0,Math.max(0,2-cited.size));
  const links = picks.map(r=>`<li><a href="${esc(r.url)}">${esc(r.title)}</a></li>`).join("");
  return `<!--topic-links--><nav class="topic-links" aria-label="More reporting">${links ? '<h2>More on ' + esc(topic.label) + '</h2><ul>' + links + '</ul>' : ''}<a href="/archive.html#${topic.id}">Browse ${esc(topic.label)} →</a></nav><!--/topic-links-->`;
}
