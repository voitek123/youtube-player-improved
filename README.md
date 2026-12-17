# Youtube Player Improved

A Firefox extension that puts the YouTube player back under your control. Thirteen independent features live in a single toolbar popup — pick only the ones you want. Every feature is **off by default**, so the extension changes nothing until you enable it.

No account, no tracking, no external services. All requests go to youtube.com only.

## Features

| Feature | What it does |
| --- | --- |
| **Preferred quality** | Forces a chosen resolution (144p–4K or Auto) on every video. If the exact tier is unavailable or Premium-locked, it picks the closest lower free tier. The settings menu is driven invisibly. |
| **Default volume** | Sets your volume when a video starts. Seeking or resuming does not reset it, and the on-screen slider, mute icon and audio stay in sync. Touching or scrolling the volume control hands control straight back to you. |
| **Block volume scroll** | Stops the mouse wheel over the volume control from changing the volume. When disabled, native wheel behaviour is untouched. |
| **Mute hover previews** | Silences videos that autoplay when hovering a thumbnail. The real player is never affected. |
| **Prevent Shorts looping** | Pauses a Short on its last frame instead of replaying it forever. |
| **Auto-expand player** | Switches videos into theater mode automatically, waiting for open menus and verifying the switch. |
| **Auto-hide live chat** | Collapses live chat and chat replay so the player starts expanded. A temporary cover prevents any flash, and chat remains usable afterwards. Works in every YouTube interface language. |
| **Turn off captions & subtitles** | Keeps captions permanently off (or permanently on), overriding YouTube's automatic preference. |
| **Mini player** | Floats the video into a resizable corner window when you scroll down to the comments. Size 320×180–1280×720, any corner. Optional early trigger detaches once half the frame is scrolled away. Scroll back or press ✕ to restore. |
| **Hide info cards & end screens** | Removes the "i" card teasers during playback and the suggestion grid at the end of videos. |
| **Hide watched videos** | Hides videos you have already watched, using YouTube's own thumbnail progress bar. Threshold 1–100% (default 90%). Scope: channel pages only, channels + search results (default), or everywhere including home and suggestions. |
| **No translations** | Keeps creator titles, descriptions and chapter names in their original language across watch pages, search, home, suggestions, Shorts and notifications. |
| **Prevent accidental Shorts scrolling** | Requires a deliberate scroll to switch Shorts, so small wheel bumps and light trackpad swipes no longer skip videos. |

The popup also includes a **light/dark theme** toggle (remembered between sessions), **Reset to defaults**, and a **Report a bug** link.

## Requirements and limitations

- **Firefox 142 or later.**
- **Hide watched videos** requires a YouTube account with **watch history enabled** and being signed in. Without watch history YouTube renders no progress bar, so there is nothing to detect and nothing can be hidden.
- **No translations** needs to look up the original text of a video, so a small number of requests to youtube.com are made while browsing. Titles it cannot resolve are left untouched rather than guessed.
- YouTube changes its internal markup regularly. If a feature stops working, please open an issue with the page URL and Firefox version.

## Installation

### From Firefox Add-ons
Install from the listing on addons.mozilla.org, then click the toolbar icon to choose your features.

### Load temporarily (for development)
1. Clone or download this repository.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `manifest.json`.
4. Open YouTube. After replacing files, reload the extension and refresh any open YouTube tabs — already-open tabs keep running the previously injected script.

The content script logs its build tag to the Web Console, which is the quickest way to confirm which version is running.

## Privacy

- No analytics, no telemetry, no data collection.
- Settings are stored locally in the browser (`storage.local`).
- Network requests are limited to youtube.com (page data, public oEmbed metadata).
- Nothing is sent to any third-party server.

## How it works

Most features run in a content script and manipulate the page directly. Two small helpers run in the page's own context because Firefox content scripts are isolated from YouTube's player API:

- `pagevolume.js` — applies volume through YouTube's real player API so the slider, mute icon and audio never disagree.
- `pagetranslation.js` — replaces translated creator text inside YouTube's data responses before they are rendered, which avoids the flicker caused by overwriting text after the fact.

`inject.js` is a few lines that load the translation helper early enough to cover the first paint of a page. All three files are bundled with the extension; no remote code is ever loaded.

Observers watch `childList` only — never attributes — because attribute observation fires on every frame YouTube renders and can interfere with playback.

## Project structure

```
manifest.json        Extension manifest
background.js        Default settings and migration on install/update
content.js           Main content script (all page features)
content.css          Styles injected into YouTube
inject.js            Early loader for the page-context translation helper
pagevolume.js        Page-context volume helper
pagetranslation.js   Page-context translation prevention
popup.html/css/js    Toolbar popup
icons/               Toolbar and store icons
LICENSE              MIT
```

## Contributing

Issues and pull requests are welcome. When reporting a bug, include the Firefox version (`about:support`), the page URL, which features were enabled, and any console output.

## License

MIT — see [LICENSE](LICENSE).