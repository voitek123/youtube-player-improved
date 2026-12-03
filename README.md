# Youtube Player Improved (Firefox Addon)

**Version 1.4.6**

A Firefox extension for YouTube, controlled from one toolbar popup. The popup has a **light/dark theme** (sun/moon toggle next to "Active on YouTube", remembered), is **15% larger** with bigger text, brightened dark-mode descriptions, and description text that wraps beside (never under) the switches. **All feature toggles start OFF**; master switch stays on.

Features (each toggleable, off by default):
- **Preferred quality** – force a quality (144p–4K/Auto) incl. embeds; "Skip Premium quality options" hides upsells.
- **Default volume** – applied at start and on every video change, guarded ~5 s.
- **Block volume scroll**.
- **Mute hover previews** – previews only, never the real player.
- **Prevent Shorts looping**.
- **Auto-expand player** – theater mode; waits for open menus, verifies/retries.
- **Auto-hide live chat (seamless)** – a temporary CSS cover hides the chat before it can paint (no flash), then YouTube's real hide toggle collapses it and the cover is removed; safety timeout always clears the cover. Works on live + replays, any language; chat usable afterwards.
- **Turn off captions & subtitles**.
- **Mini player**.
- **Hide info cards & end screens**.
- **No translations** – original titles/descriptions/chapters; Shorts title matches the address-bar video.
- **Prevent accidental Shorts scrolling**.

Popup also has "Reset to defaults" and "Report a bug".

## Install temporarily (testing)
1. `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → pick `manifest.json`.
2. Reload after replacing files; `content.js` logs its build tag to the Web Console.

## Performance
No whole-document polling; cheap per-node observers; deferred + cached translation scans; 10 s heartbeat; chat hide is a few bounded retries. Idle when toggles are off.

## Folder contents
```
manifest.json  background.js  content.js  content.css
popup.html  popup.css  popup.js  icons/  LICENSE
```

## License
MIT – see LICENSE. No-translation approach modeled on "YouTube No Translation" (AGPL-3.0). Chat-hide mechanism follows the proven "Hide Live Chat" userscript approach.