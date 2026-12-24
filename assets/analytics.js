// Basic consent: the Google tag does not load until the visitor opts in.
const ID = 'G-NXC39P7MQZ';
const key = 'aan.analytics.v1';
const lifetime = 180 * 86400000;
const adsOff = { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
const production = location.hostname === 'aiattacknews.com';
let active = false;

function readPreference() {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.expires > Date.now() && ['allow','decline'].includes(saved.value)) return saved.value;
  } catch {}
  return null;
}

function start() {
  if (active) return;
  window['ga-disable-' + ID] = false;
  active = true;
  window.dataLayer = window.dataLayer || [];
  function tag(){ window.dataLayer.push(arguments); }
  window.gtag = tag;
  tag('consent', 'default', {...adsOff, analytics_storage: 'granted'});
  tag('js', new Date());
  tag('config', ID, {
    allow_google_signals: false, allow_ad_personalization_signals: false,
    cookie_domain: 'none', cookie_expires: lifetime / 1000, cookie_update: false,
    page_location: location.origin + location.pathname,
    page_referrer: (() => { try {return new URL(document.referrer).origin;} catch {return '';} })()
  });
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
  document.head.append(script);
  document.addEventListener('click', event => {
    if (!active) return;
    const link = event.target.closest('a[href]');
    if (link?.origin === location.origin && /^\/news\/[a-z0-9-]+\.html$/.test(link.pathname)) {
      tag('event', 'article_click', {article_path:link.pathname});
    } else if (link?.closest('article aside') && link.protocol === 'https:' && link.origin !== location.origin) {
      tag('event','source_click',{source_domain:link.hostname});
    }
    const filter = event.target.closest('button[data-feed]');
    if (filter) tag('event','feed_filter',{filter:filter.dataset.feed});
  });
}
function stop() {
  window['ga-disable-' + ID] = true;
  for (const name of ['_ga', '_ga_' + ID.slice(2)]) {
    for (const domain of ['', '; Domain=aiattacknews.com']) {
      document.cookie = name + '=; Max-Age=0; Path=/' + domain + '; SameSite=Lax; Secure';
    }
  }
  if (active) {active = false; location.reload();}
}

function mount() {
  if (!production || !/^G-[A-Z0-9]{10}$/.test(ID)) return;
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'aan-settings';
  control.textContent = 'Analytics settings';
  const footer = document.querySelector('.foot-links, .site-foot nav, footer') || document.body;
  footer.append(control);
  const shortcut = document.querySelector('[data-analytics-settings]');
  if (shortcut) { shortcut.hidden = false; shortcut.onclick = () => control.click(); }
  const panel = document.createElement('section');
  panel.className = 'aan-prefs';
  panel.setAttribute('aria-label','Optional analytics');
  panel.innerHTML = '<strong>Optional analytics</strong><p>Allow Google Analytics cookies to measure visits, scrolling and link clicks? We also count page views with Vercel without cookies. <a href="/privacy.html">Privacy</a></p><div><button type="button" data-choice="decline">Decline</button><button type="button" data-choice="allow">Allow</button></div>';
  const style = document.createElement('style');
  style.textContent = `
    .aan-settings{color:inherit;background:none;border:0;font:inherit;padding:0;text-decoration:underline;cursor:pointer}
    .aan-prefs{position:fixed;bottom:max(14px,env(safe-area-inset-bottom));right:14px;z-index:1000;box-sizing:border-box;width:min(370px,calc(100vw - 28px));max-height:85vh;overflow:auto;background:#171717;color:#fafafa;border:1px solid #555;border-radius:14px;padding:17px 19px;box-shadow:0 6px 30px #0006;font:14px/1.45 Geist,system-ui,sans-serif;text-align:left}
    .aan-prefs[hidden]{display:none}.aan-prefs strong{font-size:16px}.aan-prefs p{font:inherit;color:#ddd;margin:5px 0 13px}.aan-prefs a{color:#ffa580;text-decoration:underline}.aan-prefs div{display:flex;gap:10px}
    .aan-prefs button{flex:1;background:#262626;border:1px solid #777;border-radius:8px;color:white;cursor:pointer;min-height:42px;font:inherit}.aan-prefs button:hover{background:#444}.aan-prefs :focus-visible,.aan-settings:focus-visible{outline:2px solid #ffa580;outline-offset:2px}`;
  document.head.append(style);
  document.body.append(panel);
  function sync() {
    const choice = readPreference();
    panel.hidden = !!choice || navigator.globalPrivacyControl === true || location.pathname === '/privacy.html';
    if (choice === 'allow' && !navigator.globalPrivacyControl) start();
    else if (active || choice === 'decline' || navigator.globalPrivacyControl) stop();
  }
  control.onclick = () => {
    panel.hidden = false;
    const current = navigator.globalPrivacyControl ? 'Off (browser privacy signal)' : readPreference() === 'allow' ? 'On' : 'Off';
    panel.querySelector('strong').textContent = 'Optional analytics · ' + current;
    panel.querySelector('[data-choice=allow]').disabled = !!navigator.globalPrivacyControl;
    panel.querySelector('button').focus();
  };
  panel.onkeydown = e => { if (e.key === 'Escape') {panel.hidden=true;control.focus();} };
  panel.onclick = e => {
    const value = e.target.dataset.choice;
    if (!value) return;
    panel.hidden = true;
    try {localStorage.setItem(key, JSON.stringify({value, expires:Date.now()+lifetime}));} catch {}
    if (value === 'allow' && !navigator.globalPrivacyControl) start();
    else stop();
    if (location.pathname === '/privacy.html') control.textContent = value === 'allow' ? 'Analytics settings · On' : 'Analytics settings · Off';
  };
  window.addEventListener('storage', e => { if (!e.key || e.key === key) sync(); });
  window.addEventListener('pageshow', e => { if (e.persisted) sync(); });
  sync();
  window.addEventListener('focus', () => { if (active && readPreference() !== 'allow') stop(); });
}
mount();
