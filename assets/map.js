// AI Attack Map. The flat SVG is the first paint and the fallback.
// globe.gl is loaded only after the map is on screen, and only when WebGL works.
import { storyCardHtml, isRecent, severityStyle, shouldLoadGlobe, RECENT_HOURS } from "./map-model.js";

const GLOBE_SRC = "/assets/vendor/globe.gl.min.js?v=2.41.3";
const DESKTOP = "(min-width: 1000px)";

function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl"));
  } catch (e) {
    return false;
  }
}

function rgba(hex, a) {
  const n = String(hex || "").replace("#", "");
  if (n.length < 6) return `rgba(255,91,31,${a})`;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

function readData() {
  const el = document.getElementById("attack-map-data");
  if (!el) return null;
  try {
    const data = JSON.parse(el.textContent || "");
    return data && Array.isArray(data.stories) ? data : null;
  } catch (e) {
    return null;
  }
}

function loadGlobe() {
  if (window.Globe) return Promise.resolve(window.Globe);
  if (loadGlobe.pending) return loadGlobe.pending;
  loadGlobe.pending = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = GLOBE_SRC;
    s.async = true;
    s.onload = () => (window.Globe ? resolve(window.Globe) : reject(new Error("Globe missing")));
    s.onerror = () => reject(new Error("globe.gl failed to load"));
    document.head.appendChild(s);
  });
  return loadGlobe.pending;
}

function whenIdle(fn) {
  const ric = window.requestIdleCallback;
  if (ric) ric(() => fn(), { timeout: 1200 });
  else setTimeout(fn, 180);
}

function pointsFrom(stories, now) {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  return stories.map((s) => {
    const style = severityStyle(s.severity);
    const recent = isRecent(s, now, RECENT_HOURS);
    return Object.assign({}, s, {
      color: style.color,
      radius: style.radius * (coarse ? 1.45 : 1),
      recent
    });
  });
}

const booted = new WeakSet();

function showCard(stage, story, pin) {
  const pop = stage.querySelector(".amap-pop");
  const body = stage.querySelector(".amap-pop-body");
  if (!pop || !body || !story) return;
  body.innerHTML = storyCardHtml(story);
  pop.hidden = false;
  if (pin) pop.dataset.pinned = story.id;
  else delete pop.dataset.pinned;
  const live = document.getElementById("amap-live");
  if (live && pin) live.textContent = story.title + (story.location ? ", " + story.location : "");
}

function hideCard(stage) {
  const pop = stage.querySelector(".amap-pop");
  if (!pop) return;
  pop.hidden = true;
  delete pop.dataset.pinned;
}

function asGlobe(g) {
  if (typeof g === "function") return g;
  if (g && typeof g.default === "function") return g.default;
  throw new Error("Globe export missing");
}

function mount(stage, GlobeExport, stories) {
  const Globe = asGlobe(GlobeExport);
  const view = stage.querySelector(".amap-view");
  const poster = stage.querySelector(".amap-poster");
  if (!view) return;
  const now = Date.now();
  const points = pointsFrom(stories, now);
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const recent = points.filter((p) => p.recent);
  const width = () => view.clientWidth || stage.clientWidth || 800;
  const height = () => view.clientHeight || stage.clientHeight || 480;

  const globe = Globe()(view)
    .width(width())
    .height(height())
    .backgroundColor("#000000")
    .backgroundImageUrl(null)
    .globeImageUrl(stage.dataset.earth || null)
    .showGraticules(false)
    .showAtmosphere(true)
    .atmosphereColor("#5c331f")
    .atmosphereAltitude(0.16)
    .pointsData(points)
    .pointLat("plotLat")
    .pointLng("plotLng")
    .pointColor("color")
    .pointAltitude((d) => (d.recent ? 0.02 : 0.008))
    .pointRadius("radius")
    .pointLabel(() => "")
    .pointsTransitionDuration(0)
    .ringsData(reduce ? [] : recent)
    .ringLat("plotLat")
    .ringLng("plotLng")
    .ringAltitude(0.006)
    .ringColor((d) => (t) => rgba(d.color, 0.85 * (1 - t)))
    .ringMaxRadius((d) => (d.recent ? 4.4 : 1.2))
    .ringPropagationSpeed(reduce ? 0 : 1.05)
    .ringRepeatPeriod(1500)
    .pointOfView({ lat: 18, lng: -28, altitude: 2.2 });

  const controls = globe.controls();
  let interacting = false;
  let resumeTimer = 0;
  const spin = () => {
    controls.autoRotate = !reduce && !interacting && document.visibilityState !== "hidden";
  };
  controls.autoRotateSpeed = 0.32;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.7;
  controls.minDistance = 120;
  controls.maxDistance = 480;
  spin();

  let pinned = null;
  let hideTimer = 0;
  const pop = stage.querySelector(".amap-pop");
  if (pop) {
    pop.addEventListener("pointerenter", () => { clearTimeout(hideTimer); });
    pop.addEventListener("pointerleave", () => {
      if (!pinned) hideTimer = setTimeout(() => { if (!pinned) hideCard(stage); }, 500);
    });
    const close = pop.querySelector(".amap-pop-x");
    if (close) close.addEventListener("click", () => { pinned = null; hideCard(stage); });
  }

  globe.onPointHover((p) => {
    view.style.cursor = p ? "pointer" : "";
    if (pinned) return;
    clearTimeout(hideTimer);
    if (p) showCard(stage, p, false);
    else hideTimer = setTimeout(() => { if (!pinned) hideCard(stage); }, 700);
  });
  globe.onPointClick((p) => {
    if (!p) return;
    pinned = p;
    showCard(stage, p, true);
  });

  const pause = () => {
    interacting = true;
    clearTimeout(resumeTimer);
    spin();
  };
  const resume = () => {
    clearTimeout(resumeTimer);
    resumeTimer = setTimeout(() => { interacting = false; spin(); }, 2800);
  };
  view.addEventListener("pointerdown", pause);
  view.addEventListener("pointerup", resume);
  view.addEventListener("pointercancel", resume);
  document.addEventListener("visibilitychange", spin);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { pinned = null; hideCard(stage); }
  });

  const fit = () => {
    const w = width(), h = height();
    if (w && h) globe.width(w).height(h);
  };
  if (window.ResizeObserver) new ResizeObserver(fit).observe(stage);
  window.addEventListener("resize", fit);

  const side = document.querySelector(".amap-side");
  if (side) {
    const byId = Object.create(null);
    for (const p of points) byId[p.id] = p;
    side.addEventListener("focusin", (e) => {
      const a = e.target.closest && e.target.closest("[data-map-id]");
      if (!a) return;
      const p = byId[a.getAttribute("data-map-id")];
      if (!p) return;
      showCard(stage, p, false);
    });
  }

  let live = false;
  const reveal = () => {
    if (live) return;
    live = true;
    stage.dataset.amapState = "live";
    if (poster) poster.setAttribute("aria-hidden", "true");
    const canvas = view.querySelector("canvas");
    if (canvas) {
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", "AI Attack Map. A globe of AI-related attacks reported in AI Attack News stories. The story list next to the map has the links.");
    }
  };
  globe.onGlobeReady(reveal);
  setTimeout(reveal, 2500);
  stage._attackMap = globe;
}

function boot(stage, stories) {
  if (booted.has(stage)) return;
  const desktop = window.matchMedia(DESKTOP).matches;
  if (!shouldLoadGlobe({ mode: stage.dataset.amapMode || "always", desktop, webgl: webglOk() })) return;
  booted.add(stage);
  loadGlobe().then((Globe) => {
    try { mount(stage, Globe, stories); }
    catch (err) {
      console.error(err);
      stage.dataset.amapError = String(err && (err.stack || err.message) || err).slice(0, 500);
      booted.delete(stage);
      stage.dataset.amapState = "fallback";
    }
  }).catch((err) => {
    console.error(err);
    stage.dataset.amapError = String(err && (err.stack || err.message) || err).slice(0, 500);
    booted.delete(stage);
    stage.dataset.amapState = "fallback";
  });
}

function start() {
  const data = readData();
  const stories = data ? data.stories : null;
  const stages = document.querySelectorAll("[data-amap-globe]");
  if (!stories || !stages.length) return;
  const desktopQuery = window.matchMedia(DESKTOP);

  const watch = (stage) => {
    const go = () => boot(stage, stories);
    if (!("IntersectionObserver" in window)) { whenIdle(go); return; }
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      io.disconnect();
      whenIdle(go);
    };
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) run();
    }, { rootMargin: "160px" });
    io.observe(stage);
    stage.addEventListener("pointerdown", run, { once: true });
  };

  stages.forEach((stage) => {
    const arm = () => {
      if (stage.dataset.amapMode === "desktop" && !desktopQuery.matches) return;
      if (stage.dataset.amapArmed) return;
      stage.dataset.amapArmed = "1";
      watch(stage);
    };
    arm();
    desktopQuery.addEventListener("change", arm);
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
