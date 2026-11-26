# Chrome Web Store / Edge Add-ons listing copy

**Name:** Whytab: why is this tab open?
**Summary (119/132):** Every tab remembers why you opened it: the search, the page and the link that led there. Automatic and fully on-device.
**Category:** Workflow & Planning (Productivity)
**Language:** English

## Description
You have 40 tabs open. You click one from three days ago. Why was this open?

Whytab answers that, without you ever writing anything down.

• It notes how each tab was born: the search you ran, the page you were on, and the words of the link you clicked.
• Come back to a tab after hours or days and a small card on the page tells you where it came from. Keep it or close it right there.
• The popup draws the route from your first search to the tab in front of you, like a line on a transit map. Click any station to go back to it.
• Tabs that grew out of the same search are grouped into a trail, however many clicks deep.
• Finished researching? Shelve the trail: every tab on it closes in one click and waits on a shelf, stories intact, until you reopen it.
• Add your own reason to any tab if you like. Optional, never required.
• The toolbar icon shows how long a tab has been sitting there once it passes a day.

Private by construction: no account, no analytics, no network requests. Everything stays in your browser profile. Incognito tabs are ignored.

## Single purpose
Records and shows the origin of each browser tab (source page, clicked link, originating search) so the user can recall why it is open.

## Permission justifications
- tabs: read tab URL/title and opener to record where a tab came from; close/reopen tabs for the shelf.
- webNavigation: learn how a navigation happened (link, typed, bookmark) and which tab spawned a new one.
- host permissions (all sites): run the small content script that notes the text of the clicked link and draws the reminder card.
- storage: keep records locally.
- scripting: attach the content script to tabs already open at install time.
- favicon: show site icons from the browser's local cache.
- alarms: periodic clean-up of records for closed tabs.
- Remote code: none.

## Data usage disclosures
Collects: nothing leaves the device. "Web history" is processed locally only; not sold, not transferred, not used for unrelated purposes.
Privacy policy: host PRIVACY.md at a public URL (a GitHub repo page works) and paste the link.

## Assets in this folder
- screenshot-1…3 (1280×800), promo-tile-440x280.png, icon128 is inside the extension.
