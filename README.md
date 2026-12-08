# <img src="images/icon128.png" width="40" align="top"> YouTube Live Checker (v2.0)

Chrome extension (Manifest V3) that shows which saved YouTube channels are live, notifies you when one goes live, and flies the live chat across the video.

- Chrome Web Store: https://tntuyen.github.io/youtube-live-checker/store
- Privacy policy: https://tntuyen.github.io/youtube-live-checker/privacy.html
- Issues / support: https://github.com/tntuyen/youtube-live-checker/issues

![YouTube Live Checker](store/screenshot-1.png)

| | | |
|---|---|---|
| ![Flying chat](store/screenshot-2.png) | ![Flying chat settings](store/screenshot-3.png) | ![Languages and dark mode](store/screenshot-4.png) |

## Install / update
`chrome://extensions` → Developer mode → **Load unpacked** → this folder (or press ⟳ on the existing card).
The `key` in `manifest.json` keeps the extension ID fixed, so the saved channel list survives updates. Do not remove it.

## Files
| File | Role |
|---|---|
| `i18n.js` | UI strings (vi, en, zh-TW, ko, ja, de), `t()`, `translateDom()`; language in `chrome.storage.sync.lang`; missing keys fall back to English |
| `yt.js` | Shared module: storage, v1.0 data migration, URL normalisation, YouTube page parsing |
| `background.js` | Service worker: alarm-based checks (4 parallel), badge, "went live" notifications |
| `popup.html/js`, `style.css` | UI: list, add, edit (rename, delete, drag order), settings, import/export |
| `chat-frame.js` | Content script in the `live_chat` iframe: watches new chat items, posts them to the top page |
| `danmaku.js`, `danmaku.css` | Content script on watch pages: flies chat over the player in lanes, player toggle button |

## Flying chat (danmaku)
- Messages are read from the live chat iframe (nothing is fetched by hand). If the user closes the chat panel (YouTube unloads it to about:blank), a hidden off-screen `live_chat?v=` iframe takes over on live streams and is removed when the panel is back; message ids prevent duplicates.
- The first 2 s of chat backlog is skipped; lanes never overlap; overflow and messages older than 3 s are dropped.
- Super Chat / Sticker = pill in the tier colour, new member = green pill; owner (yellow), moderator (blue) and member (green) messages take their name colour.
- Chat bots (`BOTS` in `chat-frame.js`, currently Nightbot) never fly.
- DOM is built without `innerHTML` (YouTube enforces Trusted Types).

## How live detection works
Fetch `<channel url>/live` (fallback `/channel/<UC id>/live` on 404).
- Canonical link is a `watch?v=` URL **and** the player's `videoDetails` has `"isLive":true` → live.
- Same but `"isUpcoming":true` → scheduled.
- Otherwise (channel page, or a finished stream) → offline.
EU cookie consent: a dynamic DNR rule adds `SOCS=CAI` (reject all) to the extension's own youtube.com requests; a redirect to `consent.youtube.com` is still reported as `ERR_CONSENT`, never as offline.
Start time = `startTimestamp` (only on the handle page), viewers = `originalViewCount`.

## Storage (`chrome.storage.local`)
- `channels`: `[{ id, url, name, channelId, avatar }]` — written only by the popup.
- `status`: `{ [id]: { state, videoId, title, startedAt, viewers, checkedAt, error? } }` — written only by the worker.
- `collapsed`: `{ secLive?, secUpcoming?, secOffline? }` — folded list sections (popup only).
- `settings`: `{ intervalSec (≥30), notify, size: s|m|l|xl, width? }` (width = dragged from the left/right edge grips; null = preset); `lastCheck`, `checking`.
- `danmaku`: `{ enabled, speed: s|m|l, size: s|m|l, opacity (0.3–1), area: q|t|h|f (top 1/4, 1/3, 1/2, full), author }` — written by the popup and the player button.
- Dark mode: `chrome.storage.sync.darkMode` (unchanged from v1.0).

Import/export format: one channel per line, `name,url` (v1.0 compatible; a line may also be just a URL or `@handle`).

## Chrome Web Store package
- `pwsh -File build.ps1` → `dist\youtube-live-checker-<version>.zip`: only the extension's own files (whitelist in the script), `key` removed from `manifest.json`. Bump `version` in `manifest.json` before each upload.
- Name / description are localised in `_locales/<locale>/messages.json` (en default; vi, zh_TW, ko, ja, de). Store description max 132 characters.
- Privacy policy: `PRIVACY.md` (source) and `docs/privacy.html`, served by GitHub Pages from `docs/` (`docs/index.html` redirects to it). Keep both in step with any new permission or data use.
- First run without a saved language uses the browser's UI language (`detectLang()` in `i18n.js`).
- Store screenshots: `store/screenshot-1..4.png` (1280×800). Regenerate with `pwsh -File store\render.ps1` after UI changes: it runs the real popup with sample data (`store/src/mock.js`) in headless Chrome; channels, chat names and the video scene are invented.
