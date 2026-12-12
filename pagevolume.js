// pagevolume.js - runs in the PAGE context (web-accessible).
// Content scripts are isolated and cannot see YouTube's player API methods,
// so this helper applies the forced volume using the real player object.
(function () {
"use strict";
if (window.__yccPageVolume) return;
window.__yccPageVolume = true;

function readConfig() {
  try { return JSON.parse(document.documentElement.getAttribute("data-ycc-volume") || "null"); }
  catch (e) { return null; }
}
function getPlayer() {
  return document.getElementById("movie_player") || document.querySelector(".html5-video-player");
}
function apply() {
  const cfg = readConfig();
  if (!cfg || !cfg.enabled) return;
  const p = getPlayer();
  if (!p || typeof p.setVolume !== "function") return;
  const v = Math.min(100, Math.max(0, Number(cfg.volume) || 0));
  try {
    if (v === 0) { if (typeof p.mute === "function" && !p.isMuted()) p.mute(); }
    else { if (typeof p.unMute === "function" && p.isMuted()) p.unMute(); }
    p.setVolume(v);
    try {
      localStorage.setItem("yt-player-volume", JSON.stringify({
        data: JSON.stringify({ volume: v, muted: v === 0 }),
        expiration: Date.now() + 2592000000,
        creation: Date.now()
      }));
    } catch (e) {}
  } catch (e) {}
}
function burst() {
  apply();
  [300, 900, 1800, 2800].forEach((d) => setTimeout(apply, d));
}
document.addEventListener("ycc-volume-update", burst);
document.addEventListener("yt-navigate-finish", burst);
document.addEventListener("yt-page-data-updated", burst);
document.addEventListener("loadeddata", burst, true);
burst();
})();