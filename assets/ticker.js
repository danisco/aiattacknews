// Hydrates the prerendered ticker, sets scroll speed from content width, and refreshes from news.json.
import { renderTicker, tickerItems, TICKER_COUNT, paintTickerTimes } from "/assets/render.js";

const REFRESH_MS = 180000;
const PX_PER_SEC = 75;

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;


function setSpeed(root) {
  const track = root.querySelector("#tickTrack");
  const seq = root.querySelector(".tick-seq");
  if (!track || !seq) return;
  if (reduced()) {
    track.style.removeProperty("--tick-ms");
    return;
  }
  const px = seq.scrollWidth;
  const ms = Math.max(18000, Math.round((Math.max(px, 1) / PX_PER_SEC) * 1000));
  track.style.setProperty("--tick-ms", ms + "ms");
}

function mount(root, html) {
  const body = root.querySelector("#tickerBody") || root;
  body.innerHTML = html;
  if (!html) root.setAttribute("hidden", "");
  else root.removeAttribute("hidden");
  paintTickerTimes(root);
  setSpeed(root);
}

function idsOf(items) {
  return tickerItems(items, TICKER_COUNT).map((x) => x.id).join(",");
}

async function refresh(root, initial) {
  try {
    const r = await fetch("/data/news.json", { cache: "no-store" });
    if (!r.ok) throw new Error("news " + r.status);
    const news = await r.json();
    const ids = idsOf(news.items);
    if (initial || ids !== root.dataset.ids) {
      root.dataset.ids = ids;
      mount(root, renderTicker(news.items, undefined, { absolute: true }));
    } else {
      paintTickerTimes(root);
      setSpeed(root);
    }
  } catch (e) {
    paintTickerTimes(root);
    setSpeed(root);
  }
}

export function initTicker() {
  const root = document.getElementById("ticker");
  if (!root) return;
  if (root.querySelector(".tick-bug")) root.removeAttribute("hidden");
  paintTickerTimes(root);
  setSpeed(root);
  window.addEventListener("resize", () => setSpeed(root));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => setSpeed(root));
  refresh(root, true);
  setInterval(() => { if (document.visibilityState === "visible") refresh(root, false); }, REFRESH_MS);
}

// This shared entry runs on the homepage, articles and reference pages.
// Keep consent independent of ticker initialization and refreshes.
import("/assets/analytics.js").catch(() => { /* no tag if settings cannot load */ });
initTicker();
