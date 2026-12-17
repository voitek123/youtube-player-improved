// content.js - Youtube Player Improved
(function () {
"use strict";

const BUILD_TAG = "ypi-1.5.1";

const QUALITY_LABELS = { auto:"Auto", hd2160:"2160p", hd1440:"1440p", hd1080:"1080p", hd720:"720p", large:"480p", medium:"360p", small:"240p", tiny:"144p" };
const QUALITY_NUM = { hd2160:2160, hd1440:1440, hd1080:1080, hd720:720, large:480, medium:360, small:240, tiny:144 };

const KEY_GROUPS = {
  resolution: ["enabled","resolutionEnabled","preferredResolution","blockPremiumPromos"],
  volume: ["enabled","fixedVolumeEnabled","fixedVolume"],
  wheel: ["enabled","disableVolumeWheel"],
  hover: ["enabled","muteHoverPreviews"],
  shorts: ["enabled","stopShortsLoop"],
  expand: ["enabled","autoExpandEnabled"],
  livechat: ["enabled","autoHideLiveChat"],
  captions: ["enabled","captionsControlEnabled","captionsMode"],
  miniplayer: ["enabled","miniplayerEnabled","miniplayerCorner","miniplayerSize","miniplayerEarly"],
  cardsEndscreens: ["enabled","hideCardsEndscreens"],
  translation: ["enabled","noTranslationEnabled"],
  hideWatched: ["enabled","hideWatchedEnabled","hideWatchedThreshold","hideWatchedScope"],
};

const HOVER_PREVIEW_SELECTOR = "ytd-video-preview, #video-preview, .ytd-video-preview, ytd-video-preview-renderer, ytd-hover-card-view-model";
const REAL_PLAYER_SELECTOR = "#movie_player, #shorts-player, #c4-player, ytd-miniplayer";
const VOLUME_CONTROL_SELECTOR = ".ytp-volume-area, .ytp-volume-panel, .ytp-volume-control, .ytp-volume-bar, .ytp-volume-slider";

const MP_EARLY_ENGAGE_HIDDEN = 0.5;
const MP_EARLY_DISENGAGE_HIDDEN = 0.4;
const VOLUME_WINDOW_MS = 3000;

let settings = {};
let navigateTimer = null, shortsSweepInterval = null, premiumSweepInterval = null;
let qualityAppliedId = null, qualityAttempts = 0, qualityRetryTimer = null;
let expandAppliedUrl = null, expandClicks = 0, expandDeferTimer = null;
let lastCaptionsToggle = 0, volumeWindowUntil = 0, lastNavigationTime = 0;
const shortsVolumeWindows = new WeakMap();
const volumeAppliedSrc = new WeakMap();
let lastNavVideoId = null;
let liveChatHandledUrl = null, liveChatTries = 0, resizeChatTimer = null, chatPrehideTimer = null;
let pageInjected = false, volumeHandoffTimer = null;

function loadSettings() { return browser.storage.local.get(null).then((s) => { settings = s; return s; }); }

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (!settings) settings = {};
  const keys = Object.keys(changes);
  for (const k of keys) settings[k] = changes[k].newValue;
  if (keys.some((k) => KEY_GROUPS.resolution.includes(k))) { qualityAppliedId = null; qualityAttempts = 0; applyResolution(); }
  if (keys.some((k) => KEY_GROUPS.volume.includes(k))) { volumeWindowUntil = Date.now() + VOLUME_WINDOW_MS; applyVolumeNow(); }
  if (keys.some((k) => KEY_GROUPS.hover.includes(k))) { if (settings.enabled && settings.muteHoverPreviews) startHoverMute(); else stopHoverMute(); }
  if (keys.some((k) => KEY_GROUPS.shorts.includes(k))) { fixShortsLoop(); startShortsSweep(); }
  if (keys.some((k) => KEY_GROUPS.expand.includes(k))) { expandAppliedUrl = null; expandClicks = 0; autoExpandPlayer(); }
  if (keys.some((k) => KEY_GROUPS.livechat.includes(k))) { liveChatHandledUrl = null; liveChatTries = 0; autoHideLiveChat(); }
  if (keys.some((k) => KEY_GROUPS.captions.includes(k))) { lastCaptionsToggle = 0; applyCaptions(); }
  if (keys.some((k) => KEY_GROUPS.miniplayer.includes(k))) {
    const structural = keys.includes("enabled") || keys.includes("miniplayerEnabled");
    if (structural) startMiniplayerObserving();
    else if (keys.includes("miniplayerEarly")) evaluateMiniplayerNow();
    else { if (keys.includes("miniplayerCorner")) updateMiniplayerCorner(); if (keys.includes("miniplayerSize")) updateMiniplayerSize(); }
  }
  if (keys.some((k) => KEY_GROUPS.cardsEndscreens.includes(k))) applyHideCardsEndscreens();
  if (keys.some((k) => KEY_GROUPS.translation.includes(k))) applyNoTranslation();
  if (keys.some((k) => KEY_GROUPS.hideWatched.includes(k))) applyHideWatched();
});

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
function waitFor(checkFn, timeout = 1500, interval = 50) {
  return new Promise((resolve) => {
    const start = Date.now();
    (function tick() {
      let r; try { r = checkFn(); } catch (e) { r = null; }
      if (r) return resolve(r);
      if (Date.now() - start >= timeout) return resolve(null);
      setTimeout(tick, interval);
    })();
  });
}
function getPlayer() { return document.getElementById("movie_player") || document.querySelector(".html5-video-player"); }
function getPopupContainer() { return document.querySelector("ytd-popup-container"); }
function getActiveVideoAmong(videos) {
  if (videos.length <= 1) return videos[0] || null;
  let best = null, bestArea = -1;
  for (const v of videos) {
    const r = v.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) continue;
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    const a = Math.max(0, w) * Math.max(0, h);
    if (a > bestArea) { bestArea = a; best = v; }
  }
  return best || videos[0];
}
function getVideo() {
  if (isShortsPage()) return getActiveVideoAmong(Array.from(document.querySelectorAll("video")));
  return document.querySelector("video.html5-main-video") || document.querySelector("video");
}
function isShortsPage() { return location.pathname.startsWith("/shorts"); }
function isWatchPage() { return location.pathname.startsWith("/watch"); }
function isEmbedPage() { return location.pathname.startsWith("/embed"); }
function isAdShowing(p) { return !!p && p.classList.contains("ad-showing"); }
function isVolumePageAllowed() { return isWatchPage() || isShortsPage() || isEmbedPage(); }
function isPlayerReady() {
  const p = getPlayer();
  if (p && (p.classList.contains("ad-showing") || p.classList.contains("ad-interrupting"))) return false;
  const v = getVideo(); return !!(v && v.readyState >= 1);
}
function isInRealPlayer(el) { return !!(el && el.closest && el.closest(REAL_PLAYER_SELECTOR)); }
function isMainVideoForVolume(v) {
  if (!(v instanceof HTMLVideoElement)) return false;
  if (v.closest(HOVER_PREVIEW_SELECTOR)) return false;
  if (isEmbedPage()) { const p = document.querySelector(".html5-video-player"); return !!(p && p.contains(v)); }
  for (const id of ["movie_player","shorts-player","c4-player"]) { const el = document.getElementById(id); if (el && el.contains(v)) return true; }
  const mini = document.querySelector("ytd-miniplayer"); if (mini && mini.contains(v)) return true;
  return v.classList.contains("html5-main-video");
}
function isOptionDisabled(el) {
  if (el.getAttribute("aria-disabled") === "true" || el.hasAttribute("disabled")) return true;
  const cls = (el.className || "").toString().toLowerCase();
  if (/disabled|locked/.test(cls)) return true;
  if (el.querySelector('[class*="locked" i], [class*="lock-icon" i]')) return true;
  if (/pointer-events:\s*none/i.test(el.getAttribute("style") || "")) return true;
  return false;
}
function isPremiumRow(o) { return /premium/i.test(o.textContent || "") || !!o.querySelector('[class*="premium" i]'); }

const PREMIUM_DIALOG_SELECTOR = 'tp-yt-paper-dialog, [role="dialog"]';
function suppressPremiumDialogs(root) {
  if (!root || !root.querySelectorAll) return;
  const nodes = [];
  if (root.matches && root.matches(PREMIUM_DIALOG_SELECTOR)) nodes.push(root);
  root.querySelectorAll(PREMIUM_DIALOG_SELECTOR).forEach((n) => nodes.push(n));
  for (const dlg of nodes) {
    if (dlg.dataset.yccSuppressed) continue;
    if (!/premium/i.test(dlg.textContent || "")) continue;
    if (!dlg.querySelector("button, yt-button-shape, a")) continue;
    dlg.dataset.yccSuppressed = "1"; dlg.style.display = "none";
    setTimeout(() => { try { dlg.remove(); } catch (e) {} }, 1000);
  }
}
let premiumSuppressObserver = null;
function startPremiumSuppressor() {
  if (premiumSuppressObserver) return;
  premiumSuppressObserver = new MutationObserver((muts) => {
    if (!settings || !settings.enabled || settings.blockPremiumPromos === false) return;
    for (const m of muts) m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.matches && n.matches(PREMIUM_DIALOG_SELECTOR)) suppressPremiumDialogs(n);
    });
  });
  premiumSuppressObserver.observe(document.documentElement, { childList: true, subtree: true });
}
function startPremiumSweep() {
  if (premiumSweepInterval) return;
  premiumSweepInterval = setInterval(() => {
    if (!settings || !settings.enabled || settings.blockPremiumPromos === false) return;
    const pc = getPopupContainer(); if (pc) suppressPremiumDialogs(pc);
  }, 2000);
}

let resolutionInFlight = false;
const MENU_ROOT_SELECTOR = '[role="menu"], .ytp-menu, .ytp-settings-menu, .ytp-panel, .ytp-panel-menu';
const ITEM_SELECTOR = '.ytp-settings-menu [role="menuitemradio"], .ytp-settings-menu [role="menuitem"], .ytp-settings-menu .ytp-menuitem, .ytp-panel-menu [role="menuitemradio"], .ytp-panel-menu [role="menuitem"], .ytp-panel-menu .ytp-menuitem, [role="menu"] [role="menuitemradio"], [role="menu"] [role="menuitem"], .ytp-menu [role="menuitemradio"], .ytp-menu .ytp-menuitem';
const RADIO_SELECTOR = '.ytp-panel-menu [role="menuitemradio"], .ytp-settings-menu [role="menuitemradio"], [role="menu"] [role="menuitemradio"], .ytp-menu [role="menuitemradio"]';
const RES_PATTERN = /\d{2,4}p(\d{1,3})?/i;
function queryMenuItems(p) {
  let i = Array.from(p.querySelectorAll(ITEM_SELECTOR));
  if (!i.length) { const pc = getPopupContainer(); if (pc) i = Array.from(pc.querySelectorAll(ITEM_SELECTOR)); }
  if (!i.length) i = Array.from(document.querySelectorAll(ITEM_SELECTOR));
  return i;
}
function queryMenuRadios(p) {
  let r = Array.from(p.querySelectorAll(RADIO_SELECTOR));
  if (!r.length) { const pc = getPopupContainer(); if (pc) r = Array.from(pc.querySelectorAll(RADIO_SELECTOR)); }
  if (!r.length) r = Array.from(document.querySelectorAll(RADIO_SELECTOR));
  return r;
}
function menuVisible(p, btn) {
  if (!btn) return false;
  if (btn.getAttribute("aria-expanded") === "true") return true;
  let m = p.querySelector(MENU_ROOT_SELECTOR);
  if (!m) { const pc = getPopupContainer(); m = pc && pc.querySelector(MENU_ROOT_SELECTOR); }
  if (!m) m = document.querySelector(MENU_ROOT_SELECTOR);
  return !!(m && m.offsetParent !== null);
}
async function applyResolution() {
  if (!settings.enabled || !settings.resolutionEnabled) return;
  if (resolutionInFlight || isShortsPage()) return;
  const id = getVideoIdFromUrl(location.href);
  if (!id || qualityAppliedId === id || qualityAttempts >= 3) return;
  const player = getPlayer(); if (!player || isAdShowing(player)) return;
  if (!isPlayerReady()) {
    if (!qualityRetryTimer) {
      let t = 0;
      qualityRetryTimer = setInterval(() => { t++; if (isPlayerReady() || t >= 5) { clearInterval(qualityRetryTimer); qualityRetryTimer = null; applyResolution(); } }, 1500);
    }
    return;
  }
  const desired = settings.preferredResolution || "hd1080";
  const blockPromos = settings.blockPremiumPromos !== false;
  const sb = player.querySelector(".ytp-settings-button"); if (!sb) return;
  for (let i = 0; i < 3 && menuVisible(player, sb); i++) { sb.click(); await wait(120); }
  if (!mpFloating) {
    const r = player.getBoundingClientRect();
    if (!(r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth)) return;
  }
  const hidden = [];
  function hideRoot(el) {
    if (!el) return;
    const root = (el.matches && el.matches(MENU_ROOT_SELECTOR)) ? el : el.closest(MENU_ROOT_SELECTOR);
    if (root && !hidden.includes(root)) { root.style.setProperty("display", "none", "important"); hidden.push(root); }
  }
  qualityAttempts++; resolutionInFlight = true;
  document.documentElement.classList.add("ycc-quiet-menus");
  player.querySelectorAll(MENU_ROOT_SELECTOR).forEach(hideRoot);
  const pc0 = getPopupContainer(); if (pc0) pc0.querySelectorAll(MENU_ROOT_SELECTOR).forEach(hideRoot);
  try {
    sb.click();
    const items = await waitFor(() => { const i = queryMenuItems(player); return i.length ? i : null; }, 1500);
    if (!items) return;
    hideRoot(items[0]);
    const qi = items.find((mi) => {
      const t = mi.querySelector(".ytp-menuitem-content")?.textContent || mi.textContent || "";
      return RES_PATTERN.test(t) || /^\s*quality/i.test(mi.textContent || "");
    });
    if (!qi) return;
    qualityAppliedId = id;
    const label = QUALITY_LABELS[desired] || "1080p";
    const cur = (qi.querySelector(".ytp-menuitem-content")?.textContent || qi.textContent || "").trim();
    const isAuto = cur.includes("(");
    const correct = desired === "auto" ? isAuto : !isAuto && cur.startsWith(label);
    if (!correct) {
      qi.click();
      const opts = await waitFor(() => { const r = queryMenuRadios(player); const i = r.length ? r : queryMenuItems(player); return i.length ? i : null; }, 1500);
      if (opts && opts[0]) hideRoot(opts[0]);
      if (opts) {
        const sel = opts.filter((o) => !isOptionDisabled(o) && !(blockPromos && isPremiumRow(o)));
        const resOf = (o) => { const m = (o.textContent || "").match(/(\d{2,4})p/); return m ? parseInt(m[1], 10) : 0; };
        let target = null;
        if (desired === "auto") target = sel.find((o) => !resOf(o)) || null;
        else {
          const dn = QUALITY_NUM[desired] || 1080;
          const num = sel.map((o) => ({ o, n: resOf(o) })).filter((x) => x.n > 0);
          const low = num.filter((x) => x.n <= dn).sort((a, b) => b.n - a.n)[0];
          target = low ? low.o : null;
        }
        if (target) target.click();
      }
      await wait(150);
    }
  } catch (e) {}
  finally {
    for (let i = 0; i < 3 && menuVisible(player, sb); i++) { sb.click(); await wait(120); }
    document.documentElement.classList.remove("ycc-quiet-menus");
    hidden.forEach((r) => r.style.removeProperty("display"));
    if (blockPromos) setTimeout(() => suppressPremiumDialogs(getPopupContainer() || document.body), 300);
    resolutionInFlight = false;
  }
}

// ---------- Default volume (page-context helper) ----------
let volumeAppliedUrl = null;
function srcOf(v) { return v.currentSrc || v.src || ""; }
function publishVolume(active) {
  const t = Math.min(100, Math.max(0, Math.round(settings.fixedVolume ?? 50)));
  const on = !!(settings.enabled && settings.fixedVolumeEnabled) && active !== false;
  document.documentElement.setAttribute("data-ycc-volume", JSON.stringify({ enabled: on, volume: t }));
  document.dispatchEvent(new CustomEvent("ycc-volume-update"));
}
function injectPageVolume() {
  if (pageInjected) return;
  pageInjected = true;
  const s = document.createElement("script");
  s.src = browser.runtime.getURL("pagevolume.js");
  (document.head || document.documentElement).appendChild(s);
  s.onload = () => { try { s.remove(); } catch (e) {} };
}
function cancelVolumeEnforcement() {
  volumeWindowUntil = 0; lastNavigationTime = 0;
  clearTimeout(volumeHandoffTimer);
  publishVolume(false);
}
function onUserVolumeIntent(e) {
  if (!settings || !settings.enabled || !settings.fixedVolumeEnabled || !isVolumePageAllowed()) return;
  const t = e.target; if (!(t instanceof Element)) return;
  if (t.closest(VOLUME_CONTROL_SELECTOR)) cancelVolumeEnforcement();
}
function armVolumeWindow() {
  volumeWindowUntil = Date.now() + VOLUME_WINDOW_MS;
  clearTimeout(volumeHandoffTimer);
  volumeHandoffTimer = setTimeout(() => { if (Date.now() >= volumeWindowUntil) publishVolume(false); }, VOLUME_WINDOW_MS + 200);
}
function onVideoPlayCapture(e) {
  if (!settings || !settings.enabled || !settings.fixedVolumeEnabled || !isVolumePageAllowed()) return;
  const v = e.target; if (!(v instanceof HTMLVideoElement)) return;
  if (isShortsPage()) { const s = srcOf(v); if (volumeAppliedSrc.get(v) !== s) { volumeAppliedSrc.set(v, s); armVolumeWindow(); publishVolume(true); } return; }
  if (!isMainVideoForVolume(v) || volumeAppliedUrl === location.href) return;
  volumeAppliedUrl = location.href; armVolumeWindow(); publishVolume(true);
}
function onVideoPlayingCapture(e) {
  if (!settings || !settings.enabled || !settings.fixedVolumeEnabled || !isVolumePageAllowed()) return;
  const v = e.target; if (!(v instanceof HTMLVideoElement)) return;
  if (isShortsPage()) {
    const s = srcOf(v);
    if (volumeAppliedSrc.get(v) === s) return;
    volumeAppliedSrc.set(v, s);
    shortsVolumeWindows.set(v, Date.now() + VOLUME_WINDOW_MS);
    armVolumeWindow(); publishVolume(true);
    return;
  }
  if (!isMainVideoForVolume(v)) return;
  if (volumeAppliedUrl === location.href) return;
  volumeAppliedUrl = location.href;
  armVolumeWindow(); publishVolume(true);
}
function applyVolumeNow() {
  if (!settings.enabled || !settings.fixedVolumeEnabled || !isVolumePageAllowed()) { publishVolume(false); return; }
  volumeAppliedUrl = location.href;
  armVolumeWindow();
  publishVolume(true);
}
function handleVolumeWheel(e) {
  if (!settings || !settings.enabled) return;
  if (!(e.target instanceof Element)) return;
  if (!e.target.closest(VOLUME_CONTROL_SELECTOR)) return;
  if (settings.disableVolumeWheel) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  else cancelVolumeEnforcement();
}

const previewActed = new WeakSet();
function findPreviewMuteButton(c) {
  const bs = Array.from(c.querySelectorAll("button, yt-button-shape, yt-icon-button, [role='button']"));
  for (const b of bs) {
    const a = (b.getAttribute("aria-label") || "").toLowerCase();
    const cl = (b.className || "").toString().toLowerCase();
    if (/mute|volume|sound|wycisz|dźwięk|stumm|lautlos|volumen|silencio|sourdine/i.test(a)) return b;
    if (/volume|mute|sound/.test(cl)) return b;
  }
  for (const b of bs) {
    const cl = (b.className || "").toString().toLowerCase();
    const a = (b.getAttribute("aria-label") || "").toLowerCase();
    if (/subtitle|caption|\bcc\b|close|dismiss|expand|more|menu/.test(cl)) continue;
    if (/subtitle|caption|close|dismiss|expand|more|menu|zamknij|napisy/.test(a)) continue;
    return b;
  }
  return null;
}
function previewIsUnmuted(b, v) {
  const a = (b.getAttribute("aria-label") || "").toLowerCase();
  if (a) {
    if (/unmute|turn on sound|restore sound|sound on|wyłącz wyciszenie|włącz dźwięk|ton einschalten|activar son|activer le son/i.test(a)) return false;
    if (/mute|wycisz|ton aus|silenciar|désactiver le son|silence/i.test(a)) return true;
  }
  const p = b.getAttribute("aria-pressed");
  if (p === "true") return false;
  if (p === "false") return true;
  if (v) return !v.muted;
  return true;
}
function ensurePreviewMuted(c) {
  if (previewActed.has(c) || isShortsPage() || isInRealPlayer(c)) return;
  const v = c.querySelector("video"); if (isInRealPlayer(v)) return;
  previewActed.add(c);
  const doMute = () => {
    if (!c.isConnected) return;
    const b = findPreviewMuteButton(c); if (!b || isInRealPlayer(b)) return;
    if (previewIsUnmuted(b, v)) { try { b.click(); } catch (e) {} }
    setTimeout(() => {
      if (!c.isConnected) return;
      const b2 = findPreviewMuteButton(c);
      if (b2 && !isInRealPlayer(b2) && previewIsUnmuted(b2, v)) { try { b2.click(); } catch (e) {} }
    }, 300);
  };
  if (v) {
    let done = false;
    const onP = () => { if (done) return; done = true; v.removeEventListener("playing", onP, true); doMute(); };
    v.addEventListener("playing", onP, true);
    setTimeout(() => { if (done) return; done = true; v.removeEventListener("playing", onP, true); doMute(); }, 1200);
  } else setTimeout(doMute, 300);
}
let hoverPreviewObserver = null;
function startHoverPreviewObserver() {
  if (hoverPreviewObserver) return;
  hoverPreviewObserver = new MutationObserver((muts) => {
    if (!settings || !settings.enabled || !settings.muteHoverPreviews) return;
    for (const m of muts) m.addedNodes.forEach((n) => {
      if (n.nodeType === 1 && n.matches && n.matches(HOVER_PREVIEW_SELECTOR)) ensurePreviewMuted(n);
    });
  });
  hoverPreviewObserver.observe(document.documentElement, { childList: true, subtree: true });
}
function startHoverMute() { document.querySelectorAll(HOVER_PREVIEW_SELECTOR).forEach(ensurePreviewMuted); }
function stopHoverMute() {}

const shortsFixed = new WeakSet();
function stripLoop(v) { if (v.hasAttribute("loop")) v.removeAttribute("loop"); }
function neutralizeLoop(v) {
  stripLoop(v); if (shortsFixed.has(v)) return; shortsFixed.add(v);
  try { Object.defineProperty(v, "loop", { get() { return false; }, set() {}, configurable: true }); } catch (e) {}
}
function fixShortsLoop() {
  if (!settings.enabled || !settings.stopShortsLoop || !isShortsPage()) return;
  document.querySelectorAll("video").forEach(neutralizeLoop);
}
function startShortsSweep() {
  clearInterval(shortsSweepInterval);
  if (!settings.enabled || !settings.stopShortsLoop || !isShortsPage()) return;
  shortsSweepInterval = setInterval(fixShortsLoop, 500);
}

function isTheaterActive() {
  const f = document.querySelector("ytd-watch-flexy"); if (f) return f.hasAttribute("theater");
  const b = document.querySelector(".ytp-size-button");
  const l = (b?.getAttribute("title") || b?.getAttribute("aria-label") || "").toLowerCase();
  if (l.includes("default")) return true;
  if (l.includes("theater")) return false;
  return false;
}
function autoExpandPlayer() {
  if (!settings.enabled || !settings.autoExpandEnabled || !isWatchPage() || expandAppliedUrl === location.href) return;
  const b = document.querySelector(".ytp-size-button"); if (!b) return;
  if (isTheaterActive()) { expandAppliedUrl = location.href; expandClicks = 0; return; }
  const p = getPlayer(); const sb = p ? p.querySelector(".ytp-settings-button") : null;
  const open = resolutionInFlight || (p && sb ? menuVisible(p, sb) : false);
  if (open) {
    if (!expandDeferTimer) {
      let d = 0;
      expandDeferTimer = setInterval(() => {
        d++;
        const p2 = getPlayer(); const sb2 = p2 ? p2.querySelector(".ytp-settings-button") : null;
        const o2 = resolutionInFlight || (p2 && sb2 ? menuVisible(p2, sb2) : false);
        if (!o2 || d >= 10) { clearInterval(expandDeferTimer); expandDeferTimer = null; autoExpandPlayer(); }
      }, 500);
    }
    return;
  }
  if (expandClicks >= 3) return;
  expandClicks++; b.click();
  setTimeout(() => { if (isTheaterActive()) { expandAppliedUrl = location.href; expandClicks = 0; } else autoExpandPlayer(); }, 400);
}

// ---------- Auto-hide live chat ----------
function chatFrameEl() { return document.getElementById("chat") || document.querySelector("ytd-live-chat-frame"); }
function armChatPrehide() {
  if (!(settings.enabled && settings.autoHideLiveChat !== false && isWatchPage())) { disarmChatPrehide(); return; }
  document.documentElement.classList.add("ycc-chat-prehide");
  clearTimeout(chatPrehideTimer);
  chatPrehideTimer = setTimeout(disarmChatPrehide, 3000);
}
function disarmChatPrehide() {
  document.documentElement.classList.remove("ycc-chat-prehide");
  clearTimeout(chatPrehideTimer); chatPrehideTimer = null;
}
function pressHideChat() {
  const chat = chatFrameEl();
  if (!chat) return false;
  if (chat.hasAttribute("collapsed")) return true;
  let el = document.getElementById("show-hide-button");
  if (el) {
    let guard = 0;
    while (el && el.children.length > 0 && guard < 12) {
      const first = el.firstElementChild;
      if (first && first.id === "button") { first.click(); return true; }
      el = first; guard++;
    }
  }
  const inner = document.querySelector("#show-hide-button #button, #show-hide-button button");
  if (inner) { inner.click(); return true; }
  return false;
}
function autoHideLiveChat() {
  if (!settings.enabled || settings.autoHideLiveChat === false) { disarmChatPrehide(); return; }
  if (!isWatchPage()) { disarmChatPrehide(); return; }
  armChatPrehide();
  if (liveChatHandledUrl === location.href) { disarmChatPrehide(); return; }
  if (pressHideChat()) {
    liveChatHandledUrl = location.href; liveChatTries = 0;
    setTimeout(() => { const c = chatFrameEl(); if (!c || c.hasAttribute("collapsed")) disarmChatPrehide(); }, 150);
    return;
  }
  if (liveChatTries < 12) { liveChatTries++; setTimeout(autoHideLiveChat, 200); }
  else disarmChatPrehide();
}

function applyCaptions() {
  if (!settings.enabled || !settings.captionsControlEnabled) return;
  if (!isWatchPage() && !isShortsPage() && !isEmbedPage()) return;
  const p = getPlayer(); if (!p || !isPlayerReady()) return;
  const on = settings.captionsMode === "on";
  if (typeof p.isSubtitlesOn === "function") {
    try { if (p.isSubtitlesOn() !== on && Date.now() - lastCaptionsToggle >= 8000 && typeof p.toggleSubtitlesOn === "function") { p.toggleSubtitlesOn(on); lastCaptionsToggle = Date.now(); } } catch (e) {}
    return;
  }
  const b = document.querySelector(".ytp-subtitles-button");
  if (b && (b.getAttribute("aria-pressed") === "true") !== on && Date.now() - lastCaptionsToggle >= 8000) { b.click(); lastCaptionsToggle = Date.now(); }
}

// ---------- Mini player ----------
const MP_CORNER_CLASSES = ["ycc-mp-corner-tl","ycc-mp-corner-tr","ycc-mp-corner-bl","ycc-mp-corner-br"];
const MP_CORNER_MAP = { "top-left":"ycc-mp-corner-tl","top-right":"ycc-mp-corner-tr","bottom-left":"ycc-mp-corner-bl","bottom-right":"ycc-mp-corner-br" };
const MP_ORIGIN_MAP = { "top-left":"top left","top-right":"top right","bottom-left":"bottom left","bottom-right":"bottom right" };
let mpObserver = null, mpObserverPlayerRef = null, mpObservedTarget = null;
let mpSpacer = null, mpWrapper = null, mpFloating = false, mpCloseBtn = null;
let mpNaturalWidth = 0, mpNaturalHeight = 0;
function getCornerClass() { return MP_CORNER_MAP[settings.miniplayerCorner] || "ycc-mp-corner-br"; }
function getTransformOrigin() { return MP_ORIGIN_MAP[settings.miniplayerCorner] || "bottom right"; }
function parseMiniplayerSize() { const m = /^(\d+)x(\d+)$/i.exec((settings.miniplayerSize || "").trim()); return m ? { w: parseInt(m[1],10), h: parseInt(m[2],10) } : { w:400, h:225 }; }
function applyMiniplayerScale(w) {
  if (mpNaturalWidth <= 0) return;
  const s = parseMiniplayerSize().w / mpNaturalWidth;
  w.style.transform = `scale(${s})`; w.style.transformOrigin = getTransformOrigin();
  if (mpCloseBtn) { mpCloseBtn.style.transform = `scale(${1/s})`; mpCloseBtn.style.transformOrigin = "top right"; }
}
function isNativeExpandedState(p) {
  if (document.fullscreenElement || (p && p.classList.contains("ytp_fullscreen"))) return true;
  const n = document.querySelector("ytd-miniplayer");
  return !!(n && (n.hasAttribute("active") || n.hasAttribute("is-active")));
}
function updateMiniplayerCorner() { if (!mpFloating || !mpWrapper) return; mpWrapper.classList.remove(...MP_CORNER_CLASSES); mpWrapper.classList.add(getCornerClass()); mpWrapper.style.transformOrigin = getTransformOrigin(); }
function updateMiniplayerSize() { if (mpFloating && mpWrapper) applyMiniplayerScale(mpWrapper); }
function hiddenFraction(rect) {
  if (!rect || rect.height <= 0) return 0;
  const above = Math.min(Math.max(-rect.top, 0), rect.height);
  return above / rect.height;
}
function evaluateMiniplayerNow() {
  if (!settings || !settings.enabled || !settings.miniplayerEnabled || isShortsPage() || !isWatchPage()) return;
  const early = !!settings.miniplayerEarly;
  if (mpFloating) {
    if (mpSpacer) {
      const r = mpSpacer.getBoundingClientRect();
      const hf = hiddenFraction(r);
      const shouldDock = early ? (hf <= MP_EARLY_DISENGAGE_HIDDEN) : (r.bottom > 0 && r.top < innerHeight);
      if (shouldDock) disengageMiniplayer(getPlayer());
    }
    return;
  }
  const p = getPlayer(); if (!p) return;
  const r = p.getBoundingClientRect();
  const hf = hiddenFraction(r);
  const shouldFloat = early ? (hf >= MP_EARLY_ENGAGE_HIDDEN) : (r.bottom <= 0);
  if (shouldFloat) engageMiniplayer(p);
}
function handleMiniplayerIntersection() { evaluateMiniplayerNow(); }
function engageMiniplayer(p) {
  if (mpFloating || isNativeExpandedState(p)) return;
  const r = p.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
  mpNaturalWidth = r.width; mpNaturalHeight = r.height;
  mpSpacer = document.createElement("div"); mpSpacer.className = "ycc-mp-spacer";
  mpSpacer.style.width = r.width + "px"; mpSpacer.style.height = r.height + "px";
  p.parentNode.insertBefore(mpSpacer, p);
  mpWrapper = document.createElement("div"); mpWrapper.className = "ycc-mp-wrapper " + getCornerClass();
  mpWrapper.style.width = mpNaturalWidth + "px"; mpWrapper.style.height = mpNaturalHeight + "px";
  document.body.appendChild(mpWrapper); mpWrapper.appendChild(p);
  mpCloseBtn = document.createElement("button"); mpCloseBtn.className = "ycc-mp-close"; mpCloseBtn.type = "button";
  mpCloseBtn.textContent = "✕"; mpCloseBtn.setAttribute("aria-label", "Restore player");
  mpCloseBtn.addEventListener("click", (e) => { e.stopPropagation(); e.preventDefault(); if (mpSpacer) mpSpacer.scrollIntoView({ behavior:"smooth", block:"start" }); });
  mpWrapper.appendChild(mpCloseBtn);
  applyMiniplayerScale(mpWrapper); mpFloating = true;
  if (mpObserver) { if (mpObservedTarget) mpObserver.unobserve(mpObservedTarget); mpObserver.observe(mpSpacer); mpObservedTarget = mpSpacer; }
}
function restoreFromFloat(p) {
  if (mpSpacer) { mpSpacer.after(p); mpSpacer.remove(); mpSpacer = null; }
  if (mpWrapper) { mpWrapper.remove(); mpWrapper = null; }
  mpCloseBtn = null; mpNaturalWidth = 0; mpNaturalHeight = 0; mpFloating = false;
}
function disengageMiniplayer(p) {
  if (!mpFloating) return;
  restoreFromFloat(p);
  if (mpObserver) { if (mpObservedTarget) mpObserver.unobserve(mpObservedTarget); mpObserver.observe(p); mpObservedTarget = p; }
}
function stopMiniplayerObserving() {
  const p = getPlayer(); if (mpFloating && p) restoreFromFloat(p);
  if (mpObserver) { mpObserver.disconnect(); mpObserver = null; }
  mpObservedTarget = null; mpObserverPlayerRef = null;
}
function startMiniplayerObserving() {
  if (!settings.enabled || !settings.miniplayerEnabled || isShortsPage() || !isWatchPage()) { stopMiniplayerObserving(); return; }
  const p = getPlayer(); if (!p || (mpObserver && mpObserverPlayerRef === p)) return;
  stopMiniplayerObserving();
  mpObserver = new IntersectionObserver(handleMiniplayerIntersection, { threshold: [0, 0.4, 0.5, 0.6, 1] });
  mpObserver.observe(p); mpObservedTarget = p; mpObserverPlayerRef = p;
  evaluateMiniplayerNow();
}

function applyHideCardsEndscreens() { document.documentElement.classList.toggle("ycc-hide-cards-endscreens", !!(settings.enabled && settings.hideCardsEndscreens)); }

// ---------- Hide watched videos ----------
const WATCHED_CLASS = "ycc-hide-watched";
const HW_CARD_SELECTOR = "ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-playlist-video-renderer, yt-lockup-view-model";
const HW_OLD_PROGRESS = "ytd-thumbnail-overlay-resume-playback-renderer #progress";
const HW_NEW_PROGRESS = "yt-thumbnail-overlay-progress-bar-view-model .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment, yt-thumbnail-overlay-progress-bar-view-model [class*='WatchedProgressBarSegment']";
let hwObserver = null, hwScanTimer = null;

function isChannelPage() {
  const p = location.pathname;
  return /^\/@[^/]+/.test(p) || /^\/(channel|c|user)\//.test(p);
}
function hideWatchedScopeAllows() {
  if (!settings || !settings.enabled || !settings.hideWatchedEnabled) return false;
  if (isEmbedPage() || isShortsPage()) return false;
  const scope = settings.hideWatchedScope || "channels-search";
  if (scope === "channels") return isChannelPage();
  if (scope === "channels-search") return isChannelPage() || location.pathname === "/results";
  return true;
}
function readWatchedPercent(card) {
  const el = card.querySelector(HW_OLD_PROGRESS) || card.querySelector(HW_NEW_PROGRESS);
  if (!el) return 0;
  let pct = 0;
  const inline = el.style && el.style.width;
  if (inline && inline.indexOf("%") !== -1) pct = parseFloat(inline);
  else {
    const m = (el.getAttribute("style") || "").match(/width:\s*([\d.]+)%/);
    if (m) pct = parseFloat(m[1]);
  }
  return isFinite(pct) ? pct : 0;
}
function unhideAllWatched() {
  document.querySelectorAll("." + WATCHED_CLASS).forEach((el) => el.classList.remove(WATCHED_CLASS));
}
function scanHideWatched() {
  if (!hideWatchedScopeAllows()) { unhideAllWatched(); return; }
  const th = Math.min(100, Math.max(1, Number(settings.hideWatchedThreshold ?? 90)));
  document.querySelectorAll(HW_CARD_SELECTOR).forEach((card) => {
    const pct = readWatchedPercent(card);
    card.classList.toggle(WATCHED_CLASS, pct > 0 && pct >= th);
  });
}
function scheduleHideWatchedScan() {
  clearTimeout(hwScanTimer);
  hwScanTimer = setTimeout(scanHideWatched, 150);
}
function startHideWatchedObserver() {
  if (hwObserver) return;
  hwObserver = new MutationObserver(() => {
    if (!hideWatchedScopeAllows()) return;
    scheduleHideWatchedScan();
  });
  hwObserver.observe(document.documentElement, { childList: true, subtree: true });
}
function stopHideWatchedObserver() {
  if (hwObserver) { hwObserver.disconnect(); hwObserver = null; }
  clearTimeout(hwScanTimer); hwScanTimer = null;
}
function applyHideWatched() {
  if (!hideWatchedScopeAllows()) { stopHideWatchedObserver(); unhideAllWatched(); return; }
  startHideWatchedObserver();
  scanHideWatched();
}

// ---------- Original metadata ----------
const FALLBACK_INNERTUBE_API_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
const FALLBACK_INNERTUBE_CLIENT_VERSION = "2.20240111.09.00";
let cachedInnertubeConfig = null;
function extractInnertubeConfig() {
  if (cachedInnertubeConfig) return cachedInnertubeConfig;
  let apiKey = FALLBACK_INNERTUBE_API_KEY, cv = FALLBACK_INNERTUBE_CLIENT_VERSION;
  try {
    const html = document.documentElement.innerHTML;
    const k = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/); const v = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
    if (k) apiKey = k[1]; if (v) cv = v[1];
  } catch (e) {}
  cachedInnertubeConfig = { apiKey, clientVersion: cv }; return cachedInnertubeConfig;
}
function getVideoIdFromUrl(url) {
  if (!url) return null;
  try {
    const u = new URL(url, location.origin);
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const s = u.pathname.match(/\/shorts\/([\w-]{6,})/); if (s) return s[1];
    const e = u.pathname.match(/\/embed\/([\w-]{6,})/); if (e) return e[1];
  } catch (e) {}
  return null;
}
function fetchWithTimeout(url, options, ms) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...options, signal: c.signal }).finally(() => clearTimeout(t));
}
function decodeEntities(s) {
  return String(s).replace(/&#x([0-9a-f]+);/gi, (m,h)=>String.fromCodePoint(parseInt(h,16)))
    .replace(/&#(\d+);/g,(m,d)=>String.fromCodePoint(parseInt(d,10)))
    .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"')
    .replace(/&#39;|&apos;/g,"'").replace(/&nbsp;/g," ").replace(/&amp;/g,"&");
}
async function fetchTitleFromWatchPage(id) {
  try {
    const r = await fetchWithTimeout("https://www.youtube.com/watch?v="+encodeURIComponent(id)+"&hl=en&persist_hl=1", { credentials:"omit" }, 6000);
    if (!r.ok) return null;
    const m = (await r.text()).match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/);
    return m ? decodeEntities(m[1]).replace(/\s*-\s*YouTube\s*$/,"") || null : null;
  } catch (e) { return null; }
}
async function fetchDescriptionFallback(id) {
  try {
    const r = await fetchWithTimeout("https://www.youtube.com/watch?v="+encodeURIComponent(id)+"&hl=en&persist_hl=1", { credentials:"omit" }, 6000);
    if (!r.ok) return null;
    const m = (await r.text()).match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
    return m ? JSON.parse(`"${m[1]}"`) : null;
  } catch (e) { return null; }
}
function textOf(t) { if (!t) return ""; if (typeof t.simpleText === "string") return t.simpleText.trim(); if (Array.isArray(t.runs)) return t.runs.map((x)=>x.text||"").join("").trim(); return ""; }
function timeStringToSeconds(s) { const p = String(s).trim().split(":").map(Number); if (p.length===2 && p.every((n)=>!isNaN(n))) return p[0]*60+p[1]; if (p.length===3 && p.every((n)=>!isNaN(n))) return p[0]*3600+p[1]*60+p[2]; return 0; }
function finalizeChapters(l) { if (!l.length) return null; l.sort((a,b)=>a.startMillis-b.startMillis); return l; }
function extractChapters(data) {
  try {
    const mm = data?.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer?.decoratedPlayerBar?.playerBar?.multiMarkersPlayerBarRenderer?.markersMap;
    if (Array.isArray(mm)) for (const en of mm) {
      const ch = en?.value?.chapters; if (!Array.isArray(ch) || !ch.length) continue;
      const l = []; for (const c of ch) { const r = c?.chapterRenderer; if (!r) continue; const t = textOf(r.title); if (t) l.push({ title:t, startMillis:Number(r.timeRangeStartMillis||0) }); }
      const d = finalizeChapters(l); if (d) return d;
    }
    const panels = data?.engagementPanels;
    if (Array.isArray(panels)) for (const p of panels) {
      const cs = p?.engagementPanelSectionListRenderer?.content?.sectionListRenderer?.contents; if (!Array.isArray(cs)) continue;
      for (const c of cs) {
        const it = c?.macroMarkersListRenderer?.items; if (!Array.isArray(it) || !it.length) continue;
        const l = []; for (const i of it) { const r = i?.macroMarkersListItemRenderer; if (!r) continue; const t = textOf(r.title); if (t) l.push({ title:t, startMillis:timeStringToSeconds(textOf(r.timeSnippet))*1000 }); }
        const d = finalizeChapters(l); if (d) return d;
      }
    }
  } catch (e) {}
  return null;
}
function parseChaptersFromDescription(desc) {
  if (!desc) return null;
  const TS = /(\d{1,2}:\d{2}(?::\d{2})?)/;
  const lines = desc.split(/\r?\n/);
  const has = lines.map((l)=>{ const t=l.trim(); return t.length>0 && TS.test(t); });
  const l = [];
  lines.forEach((line,i)=>{
    const t = line.trim(); if (!t) return;
    const m = t.match(TS); if (!m) return;
    let before=false, after=false;
    for (let j=i-1;j>=0;j--){ if(!lines[j].trim())continue; before=has[j]; break; }
    for (let j=i+1;j<lines.length;j++){ if(!lines[j].trim())continue; after=has[j]; break; }
    if (!before && !after) return;
    const ts=m[1], idx=m.index;
    let title = (idx===0 || /^[-–—•·▪▫‣⁃→>*\s]+$/.test(t.substring(0,idx))) ? t.substring(idx+ts.length) : t.substring(0,idx);
    title = title.replace(/^[-–—•·▪▫‣→>*\s]+/,"").replace(/[-–—•·▪▫‣⁃→>*\s]+$/,"").trim();
    if (title.length<2) return;
    l.push({ title, startMillis:timeStringToSeconds(ts)*1000 });
  });
  return l.length<2 ? null : finalizeChapters(l);
}
const videoMetaCache = new Map();
function fetchOriginalVideoMeta(id) {
  if (!id) return Promise.resolve(null);
  if (videoMetaCache.has(id)) return videoMetaCache.get(id);
  const promise = (async () => {
    let title=null, description=null, chapters=null;
    if (getVideoIdFromUrl(location.href)===id) {
      let p=getPlayer(); if(isShortsPage()) p=document.getElementById("shorts-player")||p;
      if (p && typeof p.getPlayerResponse==="function"){ try{ const r=p.getPlayerResponse(); if(r?.videoDetails?.title)title=r.videoDetails.title; if(r?.videoDetails?.shortDescription)description=r.videoDetails.shortDescription; }catch(e){} }
    }
    if (!title){ try{ const r=await fetchWithTimeout("https://www.youtube.com/oembed?url="+encodeURIComponent("https://www.youtube.com/watch?v="+id)+"&format=json",{credentials:"omit"},6000); if(r.ok) title=(await r.json()).title||null; }catch(e){} }
    const { apiKey, clientVersion } = extractInnertubeConfig();
    try {
      const r = await fetchWithTimeout("https://www.youtube.com/youtubei/v1/player?key="+encodeURIComponent(apiKey), {
        method:"POST", credentials:"omit",
        headers:{ "Content-Type":"application/json","X-Youtube-Client-Name":"1","X-Youtube-Client-Version":clientVersion },
        body: JSON.stringify({ videoId:id, context:{ client:{ clientName:"WEB", clientVersion } } }),
      }, 6000);
      if (r.ok){ const d=await r.json(); if(!title)title=d?.videoDetails?.title||null; if(!description)description=d?.videoDetails?.shortDescription||null; if(!chapters)chapters=extractChapters(d); }
    } catch (e) {}
    if (!title) title = await fetchTitleFromWatchPage(id);
    if (!description) description = await fetchDescriptionFallback(id);
    if (!chapters) chapters = parseChaptersFromDescription(description);
    return title ? { title, description, chapters } : null;
  })();
  videoMetaCache.set(id, promise);
  promise.then((m)=>{ if(!m) videoMetaCache.delete(id); });
  if (videoMetaCache.size>300) videoMetaCache.delete(videoMetaCache.keys().next().value);
  return promise;
}

// ---------- No translations: prevention + one-shot title safety net ----------
function publishMeta(id, meta) {
  document.documentElement.setAttribute("data-ycc-meta", JSON.stringify({ id, title: meta.title, description: meta.description, chapters: meta.chapters }));
  document.dispatchEvent(new CustomEvent("ycc-meta-update"));
}

const NT_TITLE_SELECTOR = [
  "ytd-video-renderer #video-title",
  "ytd-rich-item-renderer #video-title",
  "ytd-grid-video-renderer #video-title",
  "ytd-compact-video-renderer #video-title",
  "ytd-playlist-video-renderer #video-title",
  "ytd-reel-item-renderer #video-title",
  "yt-lockup-view-model h3 a span",
  "yt-lockup-view-model h3 span[role='text']",
  "yt-lockup-view-model [class*='lockup-metadata'] [class*='title']"
].join(", ");
const NT_CARD_SELECTOR = "ytd-video-renderer, ytd-rich-item-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-playlist-video-renderer, ytd-reel-item-renderer, yt-lockup-view-model";
const ntTitleCache = new Map();
const ntPending = new Set();
let ntObserver = null, ntScanTimer = null;

function ntEnabled() { return !!(settings && settings.enabled && settings.noTranslationEnabled); }
function ntVideoIdFor(el) {
  const a = el.closest("a[href*='/watch'], a[href*='/shorts/']");
  if (a) { const id = getVideoIdFromUrl(a.getAttribute("href")); if (id) return id; }
  const card = el.closest(NT_CARD_SELECTOR);
  if (card) {
    const link = card.querySelector("a[href*='/watch'], a[href*='/shorts/']");
    if (link) return getVideoIdFromUrl(link.getAttribute("href"));
  }
  return null;
}
async function ntOriginalTitle(id) {
  if (ntTitleCache.has(id)) return ntTitleCache.get(id);
  if (ntPending.has(id)) return null;
  ntPending.add(id);
  try {
    const r = await fetchWithTimeout("https://www.youtube.com/oembed?url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + id) + "&format=json", { credentials: "omit" }, 5000);
    const t = r.ok ? ((await r.json()).title || null) : null;
    ntTitleCache.set(id, t);
    if (ntTitleCache.size > 500) ntTitleCache.delete(ntTitleCache.keys().next().value);
    return t;
  } catch (e) { ntTitleCache.set(id, null); return null; }
  finally { ntPending.delete(id); }
}
// Corrects a rendered suggestion title once (max 3 writes per node). Never
// touches anything inside the player, so chapter tooltips are unaffected.
function ntScan() {
  if (!ntEnabled()) return;
  let budget = 12;
  document.querySelectorAll(NT_TITLE_SELECTOR).forEach((el) => {
    if (!el.isConnected) return;
    if (isInRealPlayer(el) || el.closest(".ytp-tooltip, .ytp-chapter-title")) return;
    const writes = Number(el.dataset.yccNtWrites || 0);
    if (writes >= 3) return;
    const id = ntVideoIdFor(el); if (!id) return;
    const cached = ntTitleCache.get(id);
    if (cached) {
      const cur = (el.textContent || "").trim();
      if (cur && cur !== cached) {
        el.textContent = cached;
        if (el.hasAttribute("title")) el.setAttribute("title", cached);
        el.dataset.yccNtWrites = String(writes + 1);
      }
      return;
    }
    if (budget > 0) { budget--; ntOriginalTitle(id).then(() => scheduleNtScan()); }
  });
}
function scheduleNtScan() {
  clearTimeout(ntScanTimer);
  ntScanTimer = setTimeout(ntScan, 400);
}
function startNtObserver() {
  if (ntObserver) return;
  ntObserver = new MutationObserver(() => { if (ntEnabled()) scheduleNtScan(); });
  ntObserver.observe(document.documentElement, { childList: true, subtree: true });
}
function stopNtObserver() {
  if (ntObserver) { ntObserver.disconnect(); ntObserver = null; }
  clearTimeout(ntScanTimer); ntScanTimer = null;
}

async function applyNoTranslation() {
  const on = !!(settings.enabled && settings.noTranslationEnabled);
  try { localStorage.setItem("ycc-notrans", on ? "1" : "0"); } catch (e) {}
  document.documentElement.setAttribute("data-ycc-notrans", on ? "1" : "0");
  document.dispatchEvent(new CustomEvent("ycc-meta-update"));
  if (!on) { stopNtObserver(); return; }
  startNtObserver();
  scheduleNtScan();
  const id = getVideoIdFromUrl(location.href);
  if (id) {
    const m = await fetchOriginalVideoMeta(id);
    if (m && getVideoIdFromUrl(location.href) === id) publishMeta(id, m);
  }
}
function scheduleFirstTranslationRun() {
  setTimeout(() => applyNoTranslation(), 300);
  setTimeout(() => { if (settings.enabled && settings.noTranslationEnabled) applyNoTranslation(); }, 1500);
}

let shortsWheelAccumulator=0,shortsWheelResetTimer=null,shortsSettleUntil=0;
const SHORTS_WHEEL_THRESHOLD=200,SHORTS_WHEEL_RESET_MS=300,SHORTS_SETTLE_MS=800;
const SHORTS_WHEEL_EXEMPT_SELECTOR="ytd-comments, ytd-engagement-panel-section-list-renderer, #panels, #secondary, #related, #guide, #masthead-container, header, ytd-rich-section-renderer, ytd-shelf-renderer";
const SHORTS_WHEEL_STAGE_SELECTOR="ytd-shorts, #shorts-container, #page-container, ytd-reel-video-renderer, #player-container";
function switchShorts(dir){
  const down=document.getElementById("navigation-button-down"),up=document.getElementById("navigation-button-up");
  const wrap=dir>0?down:up; const btn=wrap&&(wrap.querySelector("button")||wrap);
  if(btn&&typeof btn.click==="function"){btn.click();return;}
  let sc=document.querySelector("ytd-reel-video-renderer[is-active], ytd-reel-video-renderer");
  while(sc&&sc!==document.body){const st=getComputedStyle(sc);if(/(auto|scroll)/.test(st.overflowY)&&sc.scrollHeight>sc.clientHeight+4)break;sc=sc.parentElement;}
  const target=(sc&&sc!==document.body)?sc:(document.querySelector("#shorts-container")||document.scrollingElement);
  if(target)target.scrollBy({top:dir*target.clientHeight,behavior:"smooth"});
}
function handleShortsWheel(e){
  if(!settings||!settings.enabled||!settings.disableShortsWheelScroll||!isShortsPage())return;
  if(!(e.target instanceof Element))return;
  if(e.target.closest(SHORTS_WHEEL_EXEMPT_SELECTOR))return;
  if(!e.target.closest(SHORTS_WHEEL_STAGE_SELECTOR))return;
  const now=performance.now();
  if(now<shortsSettleUntil){e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();return;}
  let delta=e.deltaY;
  if(e.deltaMode===1)delta*=30;
  if(e.deltaMode===2)delta*=innerHeight;
  if((shortsWheelAccumulator>0&&delta<0)||(shortsWheelAccumulator<0&&delta>0))shortsWheelAccumulator=0;
  shortsWheelAccumulator+=delta;
  clearTimeout(shortsWheelResetTimer);
  shortsWheelResetTimer=setTimeout(()=>{shortsWheelAccumulator=0;},SHORTS_WHEEL_RESET_MS);
  if(Math.abs(shortsWheelAccumulator)>=SHORTS_WHEEL_THRESHOLD){
    const dir=shortsWheelAccumulator>0?1:-1;
    shortsWheelAccumulator=0;shortsSettleUntil=now+SHORTS_SETTLE_MS;
    e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
    switchShorts(dir);return;
  }
  e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
}

function applyAll(){
  if(!settings)return;
  autoExpandPlayer();
  applyResolution();fixShortsLoop();startShortsSweep();
  applyCaptions();startMiniplayerObserving();applyHideCardsEndscreens();
  autoHideLiveChat();applyHideWatched();
}
function onNavigate(){
  clearTimeout(navigateTimer);
  const id=getVideoIdFromUrl(location.href);
  if(id!==lastNavVideoId){
    lastNavVideoId=id;volumeAppliedUrl=null;qualityAppliedId=null;qualityAttempts=0;
    expandAppliedUrl=null;expandClicks=0;
    liveChatHandledUrl=null;liveChatTries=0;
    if(expandDeferTimer){clearInterval(expandDeferTimer);expandDeferTimer=null;}
  }
  lastNavigationTime=Date.now();
  applyVolumeNow();
  armChatPrehide();
  autoHideLiveChat();
  applyNoTranslation();
  unhideAllWatched();
  applyHideWatched();
  navigateTimer=setTimeout(applyAll,400);
  setTimeout(applyAll,1200);
  setTimeout(applyResolution,4000);
  setTimeout(applyResolution,6000);
  setTimeout(autoHideLiveChat,1500);
  scheduleFirstTranslationRun();
}
function init(){
  console.info("[YPI] content.js build "+BUILD_TAG);
  injectPageVolume();
  startPremiumSuppressor();startPremiumSweep();startHoverPreviewObserver();
  loadSettings().then(()=>{
    applyAll();applyVolumeNow();applyNoTranslation();scheduleFirstTranslationRun();
    if(settings.enabled&&settings.muteHoverPreviews)startHoverMute();
  });
  addEventListener("yt-navigate-finish",onNavigate);
  addEventListener("yt-page-data-updated",onNavigate);
  addEventListener("resize",()=>{
    clearTimeout(resizeChatTimer);
    resizeChatTimer=setTimeout(()=>{ if(liveChatHandledUrl!==location.href){ liveChatTries=0; autoHideLiveChat(); } },300);
  });
  document.addEventListener("wheel",handleShortsWheel,{capture:true,passive:false});
  document.addEventListener("wheel",handleVolumeWheel,{capture:true,passive:false});
  document.addEventListener("play",onVideoPlayCapture,true);
  document.addEventListener("playing",onVideoPlayingCapture,true);
  document.addEventListener("pointerdown",onUserVolumeIntent,true);
  document.addEventListener("keydown",onUserVolumeIntent,true);
  setInterval(()=>{
    if(!settings)return;
    autoExpandPlayer();fixShortsLoop();applyCaptions();startMiniplayerObserving();applyHideCardsEndscreens();autoHideLiveChat();
    if(settings.hideWatchedEnabled)scanHideWatched();
    if(settings.noTranslationEnabled)ntScan();
  },10000);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);
else init();
})();