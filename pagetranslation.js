// pagetranslation.js - page-context PREVENTION of auto-translations.
// Rewrites translated creator text (titles / descriptions / chapters) in the
// data YouTube receives, BEFORE it renders, on every page (watch, search,
// browse/home, suggestions, reel/Shorts, notifications) and on first load.
(function () {
"use strict";
if (window.__yccPageTranslation) return;
window.__yccPageTranslation = true;

const cache = new Map();
let enabled = false;
let current = null;

function readState() {
  try { enabled = localStorage.getItem("ycc-notrans") === "1"; } catch (e) { enabled = false; }
  try {
    const m = JSON.parse(document.documentElement.getAttribute("data-ycc-meta") || "null");
    if (m && m.id) { cache.set(m.id, m); current = m; }
  } catch (e) {}
}
readState();
document.addEventListener("ycc-meta-update", readState);

function origTitle(id) { const m = cache.get(id); return m && m.title; }
function origDesc(id) { const m = cache.get(id); return m && m.description; }

async function ensure(id) {
  if (cache.has(id)) return cache.get(id);
  try {
    const r = await fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id) + "&format=json", { credentials: "omit" });
    if (r.ok) { const j = await r.json(); const m = { title: j.title || null, description: null, chapters: null }; cache.set(id, m); return m; }
  } catch (e) {}
  cache.set(id, null);
  return null;
}

function setTitle(node, id) {
  const t = origTitle(id); if (!t || !node) return;
  if (Array.isArray(node.runs)) node.runs = [{ text: t }];
  else if (typeof node.simpleText === "string") node.simpleText = t;
}
function setDesc(node, id) {
  const d = origDesc(id); if (!d || !node) return;
  if (Array.isArray(node.runs)) node.runs = [{ text: d }];
  else if (typeof node.simpleText === "string") node.simpleText = d;
}
function chapterByMillis(ms) {
  if (!current || !current.chapters) return null;
  let best = null;
  for (const c of current.chapters) { if (c.startMillis <= ms) best = c; else break; }
  return best;
}

function collectIds(o, set) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { for (const x of o) collectIds(x, set); return; }
  if (typeof o.videoId === "string" && /^[\w-]{6,}$/.test(o.videoId)) set.add(o.videoId);
  for (const k in o) collectIds(o[k], set);
}

function walk(o, currentId) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    if (current && current.chapters && o.length && o[0] && o[0].macroMarkersListItemRenderer) {
      o.forEach((it, i) => { const r = it.macroMarkersListItemRenderer; const c = current.chapters[i]; if (r && c) setTitle(r.title, current.id) , (r.title && (r.title.runs = [{ text: c.title }], r.title.simpleText = c.title)); });
    }
    for (const x of o) walk(x, currentId);
    return;
  }
  const id = (typeof o.videoId === "string" && o.videoId) ? o.videoId : currentId;
  if (o.videoId && o.title) setTitle(o.title, o.videoId);
  if (o.videoDetails && o.videoDetails.videoId) {
    const t = origTitle(o.videoDetails.videoId); const d = origDesc(o.videoDetails.videoId);
    if (t) o.videoDetails.title = t;
    if (d) o.videoDetails.shortDescription = d;
  }
  if (o.videoPrimaryInfoRenderer && currentId) setTitle(o.videoPrimaryInfoRenderer.title, currentId);
  if (o.videoSecondaryInfoRenderer && currentId) {
    setDesc(o.videoSecondaryInfoRenderer.description, currentId);
    if (o.videoSecondaryInfoRenderer.attributedDescription) setDesc(o.videoSecondaryInfoRenderer.attributedDescription.content ? { simpleText: o.videoSecondaryInfoRenderer.attributedDescription.content } : o.videoSecondaryInfoRenderer.attributedDescription, currentId);
  }
  if (o.descriptionSnippet) setDesc(o.descriptionSnippet, id);
  if (o.detailedMetadataSnippet && o.detailedMetadataSnippet.snippetText) setDesc(o.detailedMetadataSnippet.snippetText, id);
  if (o.chapterRenderer && o.chapterRenderer.title) {
    const c = chapterByMillis(Number(o.chapterRenderer.timeRangeStartMillis || 0));
    if (c) { o.chapterRenderer.title.runs = [{ text: c.title }]; if (o.chapterRenderer.title.simpleText) o.chapterRenderer.title.simpleText = c.title; }
  }
  for (const k in o) walk(o[k], id);
}

function currentIdFromUrl() {
  const m = location.search.match(/[?&]v=([\w-]{6,})/); if (m) return m[1];
  const s = location.pathname.match(/\/shorts\/([\w-]{6,})/); if (s) return s[1];
  return null;
}

function patchSync(data) {
  if (!enabled || !data) return;
  walk(data, currentIdFromUrl());
}
async function patchAsync(data) {
  if (!enabled || !data) return;
  const ids = new Set(); collectIds(data, ids);
  await Promise.all([...ids].slice(0, 40).map((id) => ensure(id)));
  walk(data, currentIdFromUrl());
}

// Hook fetch for innertube data endpoints (SPA navigations: search/browse/next/player/reel).
const origFetch = window.fetch;
window.fetch = async function (input, init) {
  const url = typeof input === "string" ? input : (input && input.url) || "";
  const res = await origFetch.apply(this, arguments);
  if (!enabled) return res;
  if (!/\/youtubei\/v1\/(player|next|search|browse|reel|notification)/.test(url)) return res;
  try {
    const ct = (res.headers && res.headers.get("content-type")) || "";
    if (!ct.includes("json")) return res;
    const data = await res.clone().json();
    await patchAsync(data);
    return new Response(JSON.stringify(data), { status: res.status, statusText: res.statusText, headers: res.headers });
  } catch (e) { return res; }
};

// Hook the embedded first-load data so prevention applies before first render.
function hookInitial(name) {
  let backing;
  try {
    Object.defineProperty(window, name, {
      configurable: true,
      get() { return backing; },
      set(v) {
        backing = v;
        try { patchSync(v); setTimeout(() => patchAsync(v), 0); } catch (e) {}
      }
    });
  } catch (e) {}
}
hookInitial("ytInitialData");
hookInitial("ytInitialPlayerResponse");
})();