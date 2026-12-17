// pagetranslation.js - page-context PREVENTION of automatic translations.
// Substitutes original creator text (titles / descriptions / chapters) in the
// data YouTube receives, BEFORE it renders, on every page and on first load.
(function () {
"use strict";
if (window.__yccPageTranslation) return;
window.__yccPageTranslation = true;

const ID_RE = /^[\w-]{6,}$/;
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

function origTitle(id) { const m = cache.get(id); return (m && m.title) || null; }
function origDesc(id) { const m = cache.get(id); return (m && m.description) || null; }

async function ensure(id) {
  if (!id) return null;
  if (cache.has(id)) return cache.get(id);
  cache.set(id, null); // reserve slot so parallel passes don't refetch
  try {
    const r = await fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id) + "&format=json", { credentials: "omit" });
    if (r.ok) {
      const j = await r.json();
      const m = { title: j.title || null, description: null, chapters: null };
      cache.set(id, m);
      return m;
    }
  } catch (e) {}
  return null;
}

// --- id discovery: videoId, contentId (lockup cards) or a watch/reel link ---
function findWatchId(node, depth) {
  if (!node || typeof node !== "object" || depth > 4) return null;
  if (typeof node.videoId === "string" && ID_RE.test(node.videoId)) return node.videoId;
  for (const k of ["watchEndpoint", "reelWatchEndpoint"]) {
    const w = node[k];
    if (w && typeof w.videoId === "string" && ID_RE.test(w.videoId)) return w.videoId;
  }
  for (const k of ["navigationEndpoint", "onTap", "endpoint", "command", "innertubeCommand", "contentCommand", "inlinePlaybackEndpoint", "watchEndpoint", "reelWatchEndpoint"]) {
    if (node[k]) { const r = findWatchId(node[k], depth + 1); if (r) return r; }
  }
  return null;
}
function idOf(o) {
  if (!o || typeof o !== "object") return null;
  if (typeof o.videoId === "string" && ID_RE.test(o.videoId)) return o.videoId;
  if (typeof o.contentId === "string" && ID_RE.test(o.contentId)) return o.contentId;
  return findWatchId(o, 0);
}

// --- text helpers: runs / simpleText / plain content strings ---
function textOfNode(n) {
  if (!n) return "";
  if (typeof n === "string") return n;
  if (typeof n.simpleText === "string") return n.simpleText;
  if (typeof n.content === "string") return n.content;
  if (Array.isArray(n.runs)) return n.runs.map((r) => r.text || "").join("");
  return "";
}
function writeText(n, t) {
  if (!n || !t) return;
  if (Array.isArray(n.runs)) n.runs = [{ text: t }];
  if (typeof n.simpleText === "string") n.simpleText = t;
  if (typeof n.content === "string") n.content = t;
}
function syncAccessibility(o, oldText, newText) {
  if (!o || !oldText || !newText || oldText === newText) return;
  const a = o.accessibility;
  if (a && a.accessibilityData && typeof a.accessibilityData.label === "string")
    a.accessibilityData.label = a.accessibilityData.label.split(oldText).join(newText);
  if (typeof o.accessibilityText === "string")
    o.accessibilityText = o.accessibilityText.split(oldText).join(newText);
}
function applyTitle(o, id) {
  const t = origTitle(id); if (!t || !o) return;
  const node = o.title;
  if (typeof node === "string") {
    if (node !== t) { syncAccessibility(o, node, t); o.title = t; }
    return;
  }
  if (!node) return;
  const old = textOfNode(node);
  if (old === t) return;
  writeText(node, t);
  syncAccessibility(o, old, t);
}
function applyDescNode(node, id) {
  const d = origDesc(id); if (!d || !node) return;
  const old = textOfNode(node);
  if (old === d) return;
  writeText(node, d);
}

// --- newer card shapes ---
function handleLockup(lv) {
  if (!lv) return;
  const id = (typeof lv.contentId === "string" && ID_RE.test(lv.contentId)) ? lv.contentId : findWatchId(lv, 0);
  const t = id && origTitle(id); if (!t) return;
  const meta = lv.metadata && lv.metadata.lockupMetadataViewModel;
  if (meta && meta.title && typeof meta.title.content === "string" && meta.title.content !== t) {
    const old = meta.title.content;
    meta.title.content = t;
    syncAccessibility(lv, old, t);
  }
}
function handleShorts(sv) {
  if (!sv) return;
  const id = findWatchId(sv, 0);
  const t = id && origTitle(id); if (!t) return;
  const om = sv.overlayMetadata;
  if (om && om.primaryText && typeof om.primaryText.content === "string" && om.primaryText.content !== t) {
    const old = om.primaryText.content;
    om.primaryText.content = t;
    syncAccessibility(sv, old, t);
  }
}
function handleEndscreen(e) {
  if (!e) return;
  const id = findWatchId(e, 0);
  const t = id && origTitle(id); if (!t || !e.title) return;
  const old = textOfNode(e.title);
  if (old === t) return;
  writeText(e.title, t);
  syncAccessibility(e, old, t);
}
function chapterByMillis(ms) {
  if (!current || !current.chapters) return null;
  let best = null;
  for (const c of current.chapters) { if (c.startMillis <= ms) best = c; else break; }
  return best;
}

function collectIds(o, set, depth) {
  if (!o || typeof o !== "object" || depth > 20) return;
  if (Array.isArray(o)) { for (const x of o) collectIds(x, set, depth + 1); return; }
  if (typeof o.videoId === "string" && ID_RE.test(o.videoId)) set.add(o.videoId);
  if (typeof o.contentId === "string" && ID_RE.test(o.contentId)) set.add(o.contentId);
  for (const k in o) collectIds(o[k], set, depth + 1);
}

function walk(o, currentId) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    if (current && current.chapters && o.length && o[0] && o[0].macroMarkersListItemRenderer) {
      o.forEach((it, i) => {
        const r = it.macroMarkersListItemRenderer; const c = current.chapters[i];
        if (r && c && r.title) writeText(r.title, c.title);
      });
    }
    for (const x of o) walk(x, currentId);
    return;
  }

  const ownId = idOf(o);
  const id = ownId || currentId;

  if (ownId && o.title) applyTitle(o, ownId);
  if (ownId && o.headline) writeText(o.headline, origTitle(ownId));

  if (o.lockupViewModel) handleLockup(o.lockupViewModel);
  if (o.contentId && o.metadata && o.metadata.lockupMetadataViewModel) handleLockup(o);
  if (o.shortsLockupViewModel) handleShorts(o.shortsLockupViewModel);
  if (o.endscreenElementRenderer) handleEndscreen(o.endscreenElementRenderer);

  if (o.videoDetails && o.videoDetails.videoId) {
    const t = origTitle(o.videoDetails.videoId), d = origDesc(o.videoDetails.videoId);
    if (t) o.videoDetails.title = t;
    if (d) o.videoDetails.shortDescription = d;
  }
  if (o.videoPrimaryInfoRenderer && currentId) applyTitle(o.videoPrimaryInfoRenderer, currentId);
  if (o.videoSecondaryInfoRenderer && currentId) {
    applyDescNode(o.videoSecondaryInfoRenderer.description, currentId);
    const ad = o.videoSecondaryInfoRenderer.attributedDescription;
    if (ad && typeof ad.content === "string") { const d = origDesc(currentId); if (d) ad.content = d; }
  }
  if (o.descriptionSnippet) applyDescNode(o.descriptionSnippet, id);
  if (o.detailedMetadataSnippet && o.detailedMetadataSnippet.snippetText) applyDescNode(o.detailedMetadataSnippet.snippetText, id);
  if (o.chapterRenderer && o.chapterRenderer.title) {
    const c = chapterByMillis(Number(o.chapterRenderer.timeRangeStartMillis || 0));
    if (c) writeText(o.chapterRenderer.title, c.title);
  }

  for (const k in o) walk(o[k], id);
}

function currentIdFromUrl() {
  const m = location.search.match(/[?&]v=([\w-]{6,})/); if (m) return m[1];
  const s = location.pathname.match(/\/shorts\/([\w-]{6,})/); if (s) return s[1];
  return null;
}

function patchSync(data) { if (enabled && data) walk(data, currentIdFromUrl()); }

async function ensureMany(ids) {
  const list = [...ids];
  let i = 0;
  async function worker() { while (i < list.length) { await ensure(list[i++]); } }
  await Promise.all(Array.from({ length: Math.min(8, list.length) }, worker));
}
function withTimeout(p, ms) { return Promise.race([p, new Promise((r) => setTimeout(r, ms))]); }
async function patchAsync(data) {
  if (!enabled || !data) return;
  const ids = new Set(); collectIds(data, ids, 0);
  await withTimeout(ensureMany(ids), 2500);
  walk(data, currentIdFromUrl());
}

// SPA navigations: search / browse / next / player / reel / notifications.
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

// First load: patch the embedded data before YouTube's components read it.
function hookInitial(name) {
  let backing;
  try {
    Object.defineProperty(window, name, {
      configurable: true,
      get() { return backing; },
      set(v) {
        backing = v;
        try {
          patchSync(v);
          setTimeout(() => patchAsync(v), 0);
          setTimeout(() => { try { walk(v, currentIdFromUrl()); } catch (e) {} }, 600);
        } catch (e) {}
      }
    });
  } catch (e) {}
}
hookInitial("ytInitialData");
hookInitial("ytInitialPlayerResponse");
})();