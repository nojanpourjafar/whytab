# Whytab

Every tab remembers why you opened it.

Whytab quietly records how each tab came to exist: the search you ran, the page you
were on, and the words of the link you clicked. When you come back to a tab hours or
days later, a small card on the page tells you. The toolbar popup shows the full route,
groups your open tabs into *trails* (everything that grew out of one search rides one
coloured line), and lets you *shelve* a whole trail in one click and reopen it later
with every tab's story intact.

## Install (Chrome, Edge, Brave, Arc, Opera, Vivaldi)

1. Unzip this folder somewhere permanent.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose this folder.
5. Pin Whytab to the toolbar. Shortcut: **Alt+Shift+Y**.

Tabs that were already open show "origin wasn't recorded"; everything you open from
then on is tracked.

## Files

| File | Job |
| --- | --- |
| `manifest.json` | Manifest V3 declaration |
| `background.js` | Service worker: records provenance, trails, shelf, whisper timing |
| `content.js` | Notes the text of clicked links; draws the whisper card (shadow DOM) |
| `lib/intent.js` | Recognises search-result URLs from 21 engines and sites |
| `lib/why.js` | Turns a record into a sentence and a route of stations |
| `popup.*` | Toolbar popup |
| `icons/`, `fonts/` | Hand-drawn SVG logo + rendered PNGs; Overpass (SIL OFL) |

No build step. No dependencies. No network requests.

## Privacy

See `PRIVACY.md`. Short version: everything stays in `chrome.storage.local` on your
device, incognito tabs are ignored, and Settings → Forget erases it all.
