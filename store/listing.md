# Chrome Web Store — listing content

Copy-paste source for the Developer Dashboard (item `cjonhbhcncimkbafmkjdkngnomfmjnok`).

## Package
Upload `dist\youtube-live-checker-<version>.zip` (build: `pwsh -File build.ps1`). The version must be higher than the one on the store.

## Store listing

**Description**
```
Never miss a stream: YouTube Live Checker keeps an eye on your favourite channels and tells you who is live right now.

LIVE LIST
• One compact list: Live now, Upcoming and Offline, with stream title, duration and viewer count
• Sort live channels by viewers, search, fold sections, drag to reorder, rename
• Add a channel in one click from the channel or video you are watching, or right-click any YouTube page → "Add to Live Checker"
• Checks automatically at the interval you choose (from 30 seconds); "Check now" anytime
• Desktop notification when a channel goes live

FLYING CHAT
• Live chat messages fly across the video, also in fullscreen and even with the chat panel closed
• Lanes that never overlap; Super Chat, members, moderators and the channel owner in their own colours
• Choose speed, text size, opacity, display area (top 1/4, 1/3, 1/2 or full) and whether to show names
• One button in the player turns it on or off

MORE
• Light and dark mode, adjustable popup width
• 6 languages: English, Tiếng Việt, 繁體中文, 한국어, 日本語, Deutsch
• Import / export your channel list as a text file

PRIVACY
No account, no server, no tracking. Your channel list and settings stay in your browser. Channel pages are checked without your YouTube cookies.

YouTube Live Checker is an independent extension and is not affiliated with or endorsed by YouTube or Google.
```

- Category: Entertainment
- Language: English (name and summary in 6 languages come from `_locales`)
- Store icon: `images/icon128.png`
- Screenshots (1280×800, in this order): `store/screenshot-1.png` … `screenshot-4.png`
- Homepage URL: https://github.com/tntuyen/youtube-live-checker
- Support URL: https://github.com/tntuyen/youtube-live-checker/issues

## Privacy

**Single purpose**
```
Follow YouTube live streams: show which of the user's saved YouTube channels are live, notify the user when one goes live, and optionally show the live chat of the stream being watched across the video.
```

**Permission justifications**

| Permission | Justification |
|---|---|
| storage | Saves the user's channel list, last live status and settings locally in the browser. |
| alarms | Checks the saved channels for live streams at the interval the user chooses. |
| notifications | Shows a desktop notification when a saved channel goes live, and a test notification on request. |
| downloads | Exports the user's channel list as a text file to a folder the user chooses (Save As dialog). |
| contextMenus | Adds "Add to Live Checker" to the right-click menu on YouTube pages to add that channel to the list. |
| declarativeNetRequestWithHostAccess | Adds YouTube's "reject all" cookie-consent value to the extension's own requests to youtube.com, so channel pages can be checked in regions where YouTube shows a consent page instead. It does not modify any other requests. |
| Host permission (youtube.com) | Reads public YouTube channel pages to detect live streams (without the user's cookies), adds the right-click menu on YouTube, and shows the live chat across the player on YouTube live streams. |

- Remote code: **No, I am not using remote code**
- Data usage: no data type collected (nothing leaves the device; chat is only drawn on the page). If a reviewer asks, declare "Website content".
- Certifications: tick all three.
- Privacy policy URL: https://tntuyen.github.io/youtube-live-checker/privacy.html

## Distribution
Free · Public · All regions.
