# Whytab privacy policy

Whytab does not collect, transmit, sell or share any data. It contains no analytics,
no remote code and makes no network requests of any kind.

**What is stored, locally only (`chrome.storage.local`):** for each open tab, its URL
and title, the URL and title of the page it was opened from, the visible text of the
link that was clicked, any search query that started the trail, timestamps, and notes
you type yourself. Records of closed tabs are kept for 14 days so a restored tab can
get its story back, then deleted. The shelf keeps what you put on it until you remove it.

**What is never read:** page content, form input, passwords, cookies, browsing history.
The content script only looks at the link element you click. Incognito tabs are ignored.

**Permissions:** `tabs` and `webNavigation` to see how a tab was opened; access to
sites so the link listener and whisper card can run; `storage` to keep records;
`favicon` to show site icons from the browser's own cache; `scripting` to attach to
tabs that were open at install time; `alarms` for the periodic clean-up.

**Deleting everything:** Settings → Forget everything, or remove the extension.
