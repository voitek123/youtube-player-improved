# Youtube Player Improved (Firefox Addon)

**Version 1.4.15**

A Firefox extension for YouTube, controlled from one toolbar popup. The popup has a **light/dark theme** (sun/moon toggle next to "Active on YouTube", remembered), is **15% larger** with bigger text, brightened dark-mode descriptions, and description text that wraps beside (never under) the switches. **All feature toggles start OFF**; master switch stays on.

Features (each toggleable, off by default):
- **Preferred quality** – force a chosen quality (144p–4K or Auto) on every video; "Skip Premium quality options" hides upsells and picks the closest lower free tier.
- **Default volume** – applied once per video through YouTube's own player API via a page-context helper, so slider/icon/audio match; seeking/resuming no longer resets it; touching or scrolling the volume control hands control back.
- **Block volume scroll** – ON blocks wheel over the volume control; OFF leaves native wheel working.
- **Mute hover previews** – previews only, never the real player.
- **Prevent Shorts looping** – pause on the last frame.
- **Auto-expand player** – theater mode; waits for open menus, verifies/retries.
- **Auto-hide live chat (seamless)** – collapses live chat/replay with no flash; any language; chat usable afterwards.
- **Turn off captions & subtitles** – keep captions always off (or on).
- **Mini player** – floating corner window; optional "Appear early" detaches at 50% scrolled (re-dock 60% visible); off = wait until fully out.
- **Hide info cards & end screens**.
- **No translations (prevention, all pages)** – rewrites translated creator titles/descriptions/chapters in YouTube's data *before* render, on watch, search, home/suggestions, sidebar, Shorts and notifications, including first load. No DOM overwrite fight, so hover chapter names no longer flicker.
- **Prevent accidental Shorts scrolling**.

Popup also has "Reset to defaults" and "Report a bug".

## Install temporarily (testing)
1. `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → pick `manifest.json`.
2. Reload after replacing files; `content.js` logs its build tag to the Web Console.

## Performance
No whole-document polling; cheap per-node observers; the translation helper only touches data responses; 10 s heartbeat; mini player uses a thresholded IntersectionObserver. Idle when toggles are off.

## Folder contents
```
manifest.json  background.js  content.js  content.css
pagevolume.js  pagetranslation.js  inject.js
popup.html  popup.css  popup.js  icons/  LICENSE
```

## License
MIT – see LICENSE.