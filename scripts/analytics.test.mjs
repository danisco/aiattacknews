import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const src = readFileSync(new URL('../assets/analytics.js', import.meta.url),'utf8');
function page(store = new Map(), gpc = false, host = 'aiattacknews.com') {
  const scripts = [], events = {}, cookies = [], buttons = [], footer = {append: b => buttons.push(b)};
  const el = () => ({setAttribute(){},querySelector:()=>({focus(){}})});
  const window = {addEventListener:(name,cb)=>{events[name]=cb}};
  const document = {createElement:el,querySelector:q=>q.startsWith('.foot')?footer:null,
    head:{append:e=>{if(e.src)scripts.push(e.src)}},body:{append:e=>{buttons.push(e)}},
    set cookie(v){cookies.push(v)},addEventListener:(k,v)=>{events[k]=v}};
  const location = {hostname:host, pathname:'/cases.html',origin:'https://'+host,reload(){this.reloaded=true}};
  runInNewContext(src,{location,window,document,navigator:{globalPrivacyControl:gpc},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},URL});
  return {scripts,window,location,events,cookies,buttons,choose:choice=>buttons[1].onclick({target:{dataset:{choice}}})};
}
test('no tag before choice, on opt-out, on previews or with a browser privacy signal',()=>{
  const s=new Map(), a=page(s);
  assert.equal(a.scripts.length,0);
  a.choose('decline');
  assert.equal(page(s).scripts.length,0);
  a.choose('allow');
  assert.equal(a.scripts.length,1);
  assert.equal(page(s,true).scripts.length,0);
  assert.equal(page(s,false,'preview.invalid').scripts.length,0);
  const b=page(s);
  assert.equal(b.scripts.length,1);
  assert.match(b.scripts[0],/^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-[A-Z0-9]{10}$/);
  assert.equal(b.window.dataLayer[0][2].ad_storage,'denied');
  assert.equal(b.window.dataLayer[2][2].allow_google_signals,false);
  b.events.click({target:{closest:q=>q==='a[href]'?{origin:b.location.origin,pathname:'/news/example.html'}:null}});
  assert.equal(b.window.dataLayer.at(-1)[1],'article_click');
  b.choose('decline');
  assert.ok(b.location.reloaded);
  assert.ok(b.cookies.some(s=>s.startsWith('_ga=; Max-Age=0')));
  assert.equal(page(s).scripts.length,0);
  a.events.storage({key:'aan.analytics.v1'});
  assert.ok(a.location.reloaded);
});
test('expire old decisions and tolerate unreadable storage',()=>{
  const s=new Map([['aan.analytics.v1','{"value":"allow","expires":1}']]);
  assert.equal(page(s).scripts.length,0);
  s.set('aan.analytics.v1','corrupt');
  assert.equal(page(s).scripts.length,0);
});
