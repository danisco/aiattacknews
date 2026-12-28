// Growth pieces shared by every page: Follow button, share buttons, follow call to action,
// "What to do" box and social-card checks. Pure functions, no dependencies, no third-party scripts.
// Used by scripts/pages.mjs (build-time upkeep of every story page) and scripts/autopublish.mjs (new pages).

export const X_HANDLE = "AIAttackNews";
export const X_PROFILE = "https://x.com/" + X_HANDLE;
// Opens X's follow dialog for the account in one tap.
export const X_FOLLOW = "https://x.com/intent/follow?screen_name=" + X_HANDLE;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const enc = encodeURIComponent;

// ---------- Follow ----------
export const followButton = (cls = "") =>
  `<a class="follow-btn${cls ? " " + cls : ""}" href="${X_FOLLOW}" target="_blank" rel="noopener" aria-label="Follow @${X_HANDLE} on X"><svg viewBox="0 0 24 24" aria-hidden="true" width="14" height="14"><path fill="currentColor" d="M18.2 2.25h3.3l-7.2 8.26 8.5 11.24h-6.66l-5.2-6.82-5.97 6.82H1.66l7.7-8.8L1.25 2.25h6.83l4.7 6.23 5.42-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.92 15.64Z"/></svg><span class="fl-long">Follow @${X_HANDLE}</span><span class="fl-short">Follow</span></a>`;

// Header shared by every article, trust page and the cases page.
export const NAV = '<nav aria-label="Sections"><a href="/">News</a><a href="/cases.html">Cases</a><a href="/#tracker">Tracker</a><a href="/archive.html">Archive</a></nav>';
export const headerHtml = () =>
  `<header class="site-head"><a class="brand" href="/" aria-label="AI Attack News, home"><svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12.5" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="24.5" cy="7.5" r="4.5" class="mark-dot"/></svg><strong>AI Attack News</strong></a>${NAV}${followButton()}</header>`;

// End-of-story call to action.
export const followCta = () =>
  `<div class="follow-cta"><p class="fc-eyebrow">Stay ahead</p><p class="fc-title">Get the next AI attack first: follow @${X_HANDLE}</p><p class="fc-sub">Every report links its source. Unconfirmed claims are labeled.</p><div class="sh-row">${followButton("follow-lg")}<a class="sh-btn follow-lg" href="/#newsletter">Get the free weekly brief</a></div></div>`;

// ---------- Share ----------
const MAX_X_TITLE = 220;
export const withUtm = (url, source) => `${url}?utm_source=${source}&utm_medium=share`;
export function shareUrls(url, title) {
  const t = title.length > MAX_X_TITLE ? title.slice(0, MAX_X_TITLE - 1).trimEnd() + "\u2026" : title;
  const u = (s) => withUtm(url, s);
  return {
    x: `https://x.com/intent/post?text=${enc(t)}&url=${enc(u("x"))}&via=${X_HANDLE}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(u("linkedin"))}`,
    reddit: `https://www.reddit.com/submit?url=${enc(u("reddit"))}&title=${enc(title)}`,
    whatsapp: `https://wa.me/?text=${enc(t + " " + u("whatsapp"))}`,
    copy: u("copy"),
    native: u("native")
  };
}
// Plain links; the copy and native buttons are the only things that need the tiny script below.
export function shareBlock({ url, title, label = "Share this report", variant = "end" }) {
  const s = shareUrls(url, title);
  const a = (href, text, name) => `<a class="sh-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(text)}" data-net="${name}">${esc(name === "x" ? "Share on X" : text)}</a>`;
  return `<div class="share share-${variant}" data-share data-title="${esc(title)}" data-url="${esc(s.native)}" role="group" aria-label="${esc(label)}"><span class="sh-label">${esc(label)}</span><div class="sh-row">` +
    a(s.x, "Share on X", "x") +
    `<button type="button" class="sh-btn" data-copy data-url="${esc(s.copy)}">Copy link</button>` +
    a(s.linkedin, "LinkedIn", "linkedin") + a(s.reddit, "Reddit", "reddit") + a(s.whatsapp, "WhatsApp", "whatsapp") +
    `<button type="button" class="sh-btn" data-native hidden>Share\u2026</button></div></div>`;
}
export const SHARE_JS = '<script>(function(){var b=document.querySelectorAll("[data-share]");for(var i=0;i<b.length;i++)(function(x){var c=x.querySelector("[data-copy]"),n=x.querySelector("[data-native]");' +
  'if(n&&navigator.share){n.hidden=false;n.addEventListener("click",function(){navigator.share({title:x.getAttribute("data-title"),url:x.getAttribute("data-url")}).catch(function(){})})}' +
  'if(c)c.addEventListener("click",function(){var t=c.textContent,u=c.getAttribute("data-url"),d=function(){c.textContent="Copied";setTimeout(function(){c.textContent=t},1800)},f=function(){var e=document.createElement("input");e.value=u;document.body.appendChild(e);e.select();try{document.execCommand("copy");d()}catch(_){}document.body.removeChild(e)};' +
  'if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(u).then(d,f);else f()})})(b[i])})()</script>';

// Everything added at the end of a story, rebuilt on every build.
export const ctaBlock = ({ url, title }) =>
  "<!--cta-->" + followCta() + shareBlock({ url, title, label: "Share this report", variant: "end" }) + SHARE_JS + "<!--/cta-->";
export const topShare = ({ url, title }) => "<!--share-top-->" + shareBlock({ url, title, label: "Share", variant: "top" }) + "<!--/share-top-->";

// ---------- What to do ----------
// Editor-written items (page.whatToDo in a proposal) are rendered as-is and marked data-wtd="editor", so the build keeps them.
// Otherwise the build derives the box from sentences ALREADY in the story that give defensive guidance, quoted unchanged.
// If there are none, there is no box. Nothing is ever written from outside the story.
const WTD_HEAD = '<h2>What to do</h2>';
export function wtdBlock(items, kind, from = []) {
  if (!items || !items.length) return "";
  const links = from.map((x) => `<a href="${esc(x.url)}" rel="noopener">${esc(x.name)}</a>`).join(" \u00b7 ");
  const note = kind === "editor" ? `Guidance from the sources cited on this page${links ? ": " + links : ""}.` : "Guidance taken from this report and its sources, unchanged.";
  return `<!--wtd--><section class="wtd" data-wtd="${kind}" aria-label="What to do">${WTD_HEAD}<p class="wtd-note">${note}</p><ul>${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></section><!--/wtd-->`;
}

const decode = (s) => s.replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// Words that mark a sentence as advice or a defensive instruction. Deliberately narrow: a missed tip is better than an invented one.
const ADVICE = /\b(recommend(?:s|ed|ation|ations)?|advis(?:es|ed|ing)|urg(?:es|ed|ing)|instruct(?:s|ed)|should|best practices?|upgrade (?:to|affected)|update (?:to|affected|your)|install(?:ing)? (?:the )?(?:patch|update|fix)|apply (?:the |all )?(?:patch|update|fix|vendor)\w*|rotate|revoke|reset (?:passwords|credentials)|check (?:affected |their |your )?systems|look for signs)\b/i;
// Sentences that describe the attack, deny advice, or report a fix status are not guidance.
const NOT_ADVICE = /\b(did not|does not|do not|has not|have not|had not|not (?:say|state|name|identify|recommend|publish|clear)|no (?:patch|fix|guidance|advice)|declined|never)\b|\bsaid\b.*\bshould\b|\bshould (?:not |still |receive |be |have )|\bwould\b|\bcould\b|\bmight\b/i;
const ABBR = /(?:\b(?:U\.S|U\.K|U\.N|E\.U|Inc|Corp|Ltd|Co|vs|Dr|Mr|Ms|Mrs|No|St|approx|e\.g|i\.e)|\b[A-Z])\.$/;
// Split a paragraph into sentences without breaking version numbers (0.8.6) or abbreviations (U.S.).
export function sentences(text) {
  const out = []; let cur = "";
  for (const w of text.split(/\s+/)) {
    cur = cur ? cur + " " + w : w;
    if (/[.!?]["')\u201d\u2019]*$/.test(w) && !ABBR.test(w.replace(/["')\u201d\u2019]+$/, ""))) { out.push(cur); cur = ""; }
  }
  if (cur) out.push(cur);
  return out;
}
const PRONOUN = /^(It|They|Its|Their|He|She|His|Her|This|These|That|Those)\b/;
export function deriveWhatToDo(articleHtml, { max = 4 } = {}) {
  let h = articleHtml;
  h = h.replace(/<!--(wtd|cta|share-top|dev|hero)-->[\s\S]*?<!--\/\1-->/g, "");
  h = h.replace(/<aside[\s\S]*?<\/aside>/g, "");
  h = h.replace(/<p class="meta">[\s\S]*?<\/p>/g, "");
  h = h.replace(/<p><strong>(?:Source )?Correction[\s\S]*?<\/p>/g, "");
  h = h.replace(/<h2>Related coverage<\/h2>[\s\S]*$/, "");
  const art = /<article[\s\S]*<\/article>/.exec(h);
  if (art) h = art[0];
  h = h.replace(/<p class="deck">[\s\S]*?<\/p>/g, ""); // body paragraphs and list items only
  const out = [];
  for (const m of h.matchAll(/<(p|li)>([\s\S]*?)<\/\1>/g)) {
    const text = decode(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
    if (!text) continue;
    const ss = m[1] === "li" ? [text] : sentences(text);
    ss.forEach((s, k) => {
      if (s.length < 40 || s.length > 320 || !ADVICE.test(s) || NOT_ADVICE.test(s)) return;
      let item = s;
      // A sentence that starts with a pronoun is quoted together with the sentence before it, so it reads on its own.
      if (PRONOUN.test(s)) {
        if (k === 0) return;
        const prev = ss[k - 1], last = out[out.length - 1];
        if (last && last.endsWith(prev)) { out[out.length - 1] = last + " " + s; return; }
        item = prev + " " + s;
      }
      if (item.length > 560 || out.some((o) => o.includes(item))) return;
      out.push(item);
    });
  }
  return out.slice(0, max);
}

// ---------- social card checks ----------
export const REQUIRED_META = [
  /<meta property="og:title" content="[^"]+">/, /<meta property="og:description" content="[^"]+">/, /<meta property="og:url" content="https:\/\/[^"]+">/,
  /<meta property="og:image" content="https:\/\/[^"]+">/, /<meta name="twitter:card" content="summary_large_image">/, /<meta name="twitter:site" content="@AIAttackNews">/
];
export const twitterSite = `<meta name="twitter:site" content="@${X_HANDLE}">`;
export const socialMetaMissing = (h) => REQUIRED_META.filter((r) => !r.test(h)).map((r) => r.source.slice(0, 60));
