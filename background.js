// background.js
// Sets sensible defaults the first time the addon is installed,
// and migrates/fills in any missing keys on updates.
// All feature toggles start OFF; the master switch stays ON.
const DEFAULT_SETTINGS = {
  enabled: true,
  resolutionEnabled: false,
  preferredResolution: "hd1080",
  blockPremiumPromos: true,
  fixedVolumeEnabled: false,
  fixedVolume: 50,
  disableVolumeWheel: false,
  muteHoverPreviews: false,
  stopShortsLoop: false,
  autoExpandEnabled: false,
  autoHideLiveChat: false,
  captionsControlEnabled: false,
  captionsMode: "off",
  miniplayerEnabled: false,
  miniplayerCorner: "bottom-right",
  miniplayerSize: "400x225",
  miniplayerEarly: false,
  hideCardsEndscreens: false,
  // Hide watched videos (needs YouTube watch history enabled + signed in)
  hideWatchedEnabled: false,
  hideWatchedThreshold: 90,
  hideWatchedScope: "channels-search",
  noTranslationEnabled: false,
  disableShortsWheelScroll: false,
  popupTheme: "dark",
};

async function initSettings() {
  const current = await browser.storage.local.get(null);
  const merged = { ...DEFAULT_SETTINGS, ...current };
  await browser.storage.local.set(merged);
}

browser.runtime.onInstalled.addListener(() => { initSettings(); });
initSettings();