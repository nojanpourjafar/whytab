// Whytab — service worker.
// Watches how tabs come into being (which page, which link, which search)
// and keeps that story next to the tab. Nothing leaves the device: there is
// no fetch(), no analytics, no remote code anywhere in this extension.

import { detectSearch, sameQuery } from './lib/intent.js';
import { describe, hostOf, isBlankUrl, shortAge } from './lib/why.js';

const HOUR = 36e5, DAY = 864e5;
const DEFAULTS = { whisper: true, staleHours: 12, badge: true };
const CAPS = { hops: 10, closed: 150, shelf: 30, closedDays: 14 };
const LINE_COLORS = 7;
const USER_TYPES = new Set(['typed', 'generated', 'keyword', 'keyword_generated', 'auto_bookmark', 'start_page']);

let state = null;
let loading = null;
let chain = Promise.resolve();
const clicks = new Map();          // tabId -> { text, kind, at }   (seconds-lived)
const pendingWhispers = new Map(); // tabId -> { payload, at }      (seconds-lived)

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const stripHash = (u) => String(u || '').split('#')[0];
const blankState = () => ({ v: 1, tabs: {}, trails: {}, closed: [], shelf: [], settings: { ...DEFAULTS }, meta: { color: 0, active: {} } });

/* ------------------------------------------------------------------ state */

async function load() {
  if (state) return state;
  loading ??= (async () => {
    const got = await chrome.storage.local.get('state');
    const s = { ...blankState(), ...(got.state || {}) };
    s.settings = { ...DEFAULTS, ...(s.settings || {}) };
    s.meta = { color: 0, active: {}, ...(s.meta || {}) };

    // Tab ids only mean something within one browser session. When a new
    // session (or a reloaded extension) starts, park every record and let
    // the tabs that are really there re-adopt their story by URL.
    const sess = await chrome.storage.session.get('alive');
    if (!sess.alive) {
      const now = Date.now();
      for (const rec of Object.values(s.tabs)) s.closed.unshift({ ...rec, closedAt: now });
      s.tabs = {};
      s.meta.active = {};
      const open = await chrome.tabs.query({});
      for (const t of open) {
        if (t.incognito) continue;
        const old = adopt(s, t.url || t.pendingUrl || '');
        if (old) s.tabs[t.id] = revive(old, t);
      }
      trimClosed(s, now);
      await chrome.storage.session.set({ alive: true });
    }
    state = s;
    return s;
  })();
  return loading;
}

/** Serialise every change: read once, mutate in memory, write through. */
function mutate(fn) {
  const run = chain.then(async () => {
    const s = await load();
    const out = await fn(s);
    await chrome.storage.local.set({ state: s });
    return out;
  });
  chain = run.catch((e) => console.warn('[whytab]', e));
  return run;
}

/* ---------------------------------------------------------------- records */

function blank(tab, now) {
  return {
    key: uid(), tabId: tab.id, windowId: tab.windowId,
    url: tab.url || tab.pendingUrl || '', title: tab.title || '',
    createdAt: now, arrivedAt: now, lastActiveAt: now,
    seen: !!tab.active, fresh: true,
    origin: { type: 'unseen' }, opened: null,
    trailId: null, note: '', hops: [],
  };
}

/** A tab we never saw being created (open before install, or missed). */
function unseen(s, tab, now) {
  const old = adopt(s, tab.url || tab.pendingUrl || '');
  if (old) return revive(old, tab);
  const rec = blank(tab, now);
  rec.fresh = isBlankUrl(rec.url);
  rec.seen = true;
  return rec;
}

function adopt(s, url) {
  if (isBlankUrl(url)) return null;
  const i = s.closed.findIndex((r) => r.url === url);
  return i < 0 ? null : s.closed.splice(i, 1)[0];
}

function revive(old, tab) {
  const { closedAt, ...rec } = old;
  return { ...rec, tabId: tab.id, windowId: tab.windowId, fresh: false, revived: true };
}

function trimClosed(s, now) {
  s.closed = s.closed.filter((r) => now - r.closedAt < CAPS.closedDays * DAY).slice(0, CAPS.closed);
}

function newTrail(s, fields, now) {
  const id = uid();
  s.trails[id] = { id, startedAt: now, color: s.meta.color++ % LINE_COLORS, ...fields };
  return id;
}

function gcTrails(s) {
  const used = new Set();
  for (const r of Object.values(s.tabs)) used.add(r.trailId);
  for (const r of s.closed) used.add(r.trailId);
  for (const id of Object.keys(s.trails)) if (!used.has(id)) delete s.trails[id];
}

function takeClick(tabId) {
  const c = clicks.get(tabId);
  if (!c) return '';
  clicks.delete(tabId);
  const window = c.kind === 'contextmenu' ? 20000 : 6000;
  return Date.now() - c.at < window ? c.text : '';
}

/* ------------------------------------------------------------ tab is born */

function created(s, tab) {
  if (tab.incognito || s.tabs[tab.id]) return;
  const now = Date.now();
  const url = tab.pendingUrl || tab.url || '';
  const opener = tab.openerTabId != null ? s.tabs[tab.openerTabId] : null;
  const fromPage = opener && !isBlankUrl(opener.url) && !isBlankUrl(url);

  if (!fromPage) {
    // session restore / "reopen closed tab": give the tab its old story back
    const old = adopt(s, url);
    if (old) { s.tabs[tab.id] = revive(old, tab); return; }
  }

  const rec = blank(tab, now);
  if (fromPage) {
    rec.openerTabId = tab.openerTabId;
    rec.origin = {
      type: 'link', newTab: true,
      fromUrl: opener.url, fromTitle: opener.title,
      fromQuery: detectSearch(opener.url),
      linkText: takeClick(tab.openerTabId),
    };
    rec.trailId = opener.trailId;
  }
  s.tabs[tab.id] = rec;
}

/** Chrome reports no opener for target=_blank links (they are implicitly
 *  noopener). webNavigation still knows which tab the navigation came from. */
async function spawned(s, d) {
  const source = s.tabs[d.sourceTabId];
  if (!source || isBlankUrl(source.url)) return;
  let rec = s.tabs[d.tabId];
  if (!rec) {
    const tab = await chrome.tabs.get(d.tabId).catch(() => null);
    if (!tab || tab.incognito) return;
    rec = s.tabs[d.tabId] = blank(tab, Date.now());
  }
  if (!rec.fresh || rec.origin.type === 'link') return;
  rec.openerTabId = d.sourceTabId;
  rec.origin = {
    type: 'link', newTab: true,
    fromUrl: source.url, fromTitle: source.title,
    fromQuery: detectSearch(source.url),
    linkText: takeClick(d.sourceTabId),
  };
  rec.trailId = source.trailId;
}

/* -------------------------------------------------------- a page commits */

async function committed(s, d, spa) {
  const tab = await chrome.tabs.get(d.tabId).catch(() => null);
  if (!tab || tab.incognito) return;
  const now = Date.now();
  const rec = s.tabs[d.tabId] || (s.tabs[d.tabId] = unseen(s, tab, now));

  if (isBlankUrl(d.url)) { rec.url = d.url; return; }

  const tt = d.transitionType || 'link';
  const quals = d.transitionQualifiers || [];
  const prev = { url: rec.url, title: rec.title };
  const same = stripHash(prev.url) === stripHash(d.url);

  if (rec.revived) {               // restored tab loading itself again
    rec.revived = false; rec.url = d.url; syncBadge(s, d.tabId); return;
  }
  if (spa && same) { rec.url = d.url; return; }

  const historyNav = tt === 'reload' || quals.includes('forward_back');
  const bounce = !rec.fresh && quals.includes('client_redirect') && now - rec.arrivedAt < 4000;
  if (historyNav || bounce || (same && !rec.fresh)) { rec.url = d.url; syncBadge(s, d.tabId); return; }

  const typed = USER_TYPES.has(tt) || quals.includes('from_address_bar');
  const q = detectSearch(d.url);
  const typedOrigin = () => (tt === 'auto_bookmark' ? { type: 'bookmark' } : { type: 'typed' });

  if (rec.fresh) {
    if (typed) { rec.origin = typedOrigin(); rec.trailId = null; }
    else if (rec.origin.type !== 'link') rec.origin = { type: 'external' };
    else if (!rec.origin.linkText) rec.origin.linkText = takeClick(rec.openerTabId);
    rec.fresh = false;
  } else if (typed) {
    // a new intention typed into an old tab: the story starts over
    rec.origin = typedOrigin(); rec.trailId = null; rec.hops = []; rec.opened = null;
  } else {
    const clicked = takeClick(d.tabId);
    if (!isBlankUrl(prev.url)) {
      rec.hops.push({ url: prev.url, title: prev.title, at: rec.arrivedAt, clicked, query: detectSearch(prev.url) });
      if (rec.hops.length > CAPS.hops) rec.hops.splice(0, rec.hops.length - CAPS.hops);
    }
    rec.origin = { type: 'link', fromUrl: prev.url, fromTitle: prev.title, fromQuery: detectSearch(prev.url), linkText: clicked };
  }

  if (q) rec.origin = { ...rec.origin, type: 'search', engine: q.engine, query: q.query };
  if (!rec.opened) rec.opened = { ...rec.origin };

  // which trail does this belong to?
  if (q) {
    const cur = s.trails[rec.trailId];
    if (!(cur && cur.kind === 'search' && sameQuery(cur.query, q.query))) {
      rec.trailId = newTrail(s, { kind: 'search', label: q.query, query: q.query, engine: q.engine }, now);
    }
  } else if (!rec.trailId || !s.trails[rec.trailId]) {
    rec.trailId = newTrail(s, { kind: 'direct', label: hostOf(d.url) || 'Direct visit' }, now);
  }

  rec.url = d.url;
  rec.title = tab.url === d.url && tab.title ? tab.title : '';
  rec.arrivedAt = now;
  rec.note = rec.note || '';
  syncBadge(s, d.tabId);
}

/* ---------------------------------------------------------------- whisper */

function whisperPayload(s, rec, away, neverSeen) {
  const trail = s.trails[rec.trailId] || null;
  return {
    parts: describe(rec, trail, Date.now()),
    note: rec.note || '',
    neverSeen,
    away: shortAge(away),
    color: trail ? trail.color : 0,
    trailLabel: trail && trail.kind === 'search' ? trail.label : '',
  };
}

function whisper(tabId, payload) {
  pendingWhispers.set(tabId, { payload, at: Date.now() });
  chrome.tabs.sendMessage(tabId, { type: 'whytab:whisper', payload })
    .then((ok) => { if (ok) pendingWhispers.delete(tabId); })
    .catch(() => { /* page is still (re)loading; it will ask when ready */ });
}

function activated(s, tabId, windowId) {
  const now = Date.now();
  const prevId = s.meta.active[windowId];
  if (prevId != null && prevId !== tabId && s.tabs[prevId]) s.tabs[prevId].lastActiveAt = now;
  s.meta.active[windowId] = tabId;

  const rec = s.tabs[tabId];
  if (!rec) return;
  const away = now - (rec.lastActiveAt || rec.createdAt);
  const neverSeen = !rec.seen;
  rec.seen = true;
  rec.lastActiveAt = now;
  syncBadge(s, tabId);

  const worthSaying = rec.origin.type !== 'unseen' || rec.note;
  if (s.settings.whisper && worthSaying && !isBlankUrl(rec.url) && away >= s.settings.staleHours * HOUR) {
    whisper(tabId, whisperPayload(s, rec, away, neverSeen));
  }
}

function syncBadge(s, tabId) {
  const r = s.tabs[tabId];
  const age = r ? Date.now() - r.arrivedAt : 0;
  const text = s.settings.badge && r && !isBlankUrl(r.url) && age >= DAY ? shortAge(age) : '';
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
}

/* --------------------------------------------------------- popup requests */

async function snapshot(s) {
  const now = Date.now();
  const open = (await chrome.tabs.query({})).filter((t) => !t.incognito);
  const live = new Set(open.map((t) => t.id));

  for (const t of open) {
    if (!s.tabs[t.id]) s.tabs[t.id] = unseen(s, t, now);
    const r = s.tabs[t.id];
    r.windowId = t.windowId;
    if (t.title && t.status === 'complete') r.title = t.title;
    if (!r.url && t.url) r.url = t.url;
  }
  for (const id of Object.keys(s.tabs)) {
    if (live.has(Number(id))) continue;
    const r = s.tabs[id];
    delete s.tabs[id];
    if (!isBlankUrl(r.url)) s.closed.unshift({ ...r, closedAt: now });
  }
  trimClosed(s, now);

  const [cur] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return {
    now,
    activeTabId: cur ? cur.id : null,
    tabs: open.map((t) => ({ ...s.tabs[t.id], url: t.url || s.tabs[t.id].url, title: t.title || s.tabs[t.id].title, active: t.active, pinned: t.pinned, index: t.index })),
    trails: s.trails,
    shelf: s.shelf,
    settings: s.settings,
  };
}

async function shelveTrail(s, trailId) {
  const recs = Object.values(s.tabs).filter((r) => r.trailId === trailId);
  if (!recs.length || !s.trails[trailId]) return { count: 0 };
  const now = Date.now();
  const entry = {
    id: uid(), shelvedAt: now, trail: { ...s.trails[trailId] },
    items: recs.map((r) => ({ url: r.url, title: r.title, origin: r.origin, opened: r.opened, note: r.note, hops: r.hops, arrivedAt: r.arrivedAt, createdAt: r.createdAt })),
  };
  s.shelf.unshift(entry);
  s.shelf = s.shelf.slice(0, CAPS.shelf);

  // never close the last tab of a window out from under someone
  const ids = new Set(recs.map((r) => r.tabId));
  const all = await chrome.tabs.query({});
  const byWindow = new Map();
  for (const t of all) byWindow.set(t.windowId, (byWindow.get(t.windowId) || 0) + (ids.has(t.id) ? 0 : 1));
  for (const [windowId, left] of byWindow) if (left === 0) await chrome.tabs.create({ windowId, active: true });

  for (const r of recs) delete s.tabs[r.tabId];
  await chrome.tabs.remove([...ids]).catch(() => {});
  return { count: recs.length, shelfId: entry.id };
}

async function reopenShelf(s, shelfId) {
  const i = s.shelf.findIndex((e) => e.id === shelfId);
  if (i < 0) return { count: 0 };
  const [entry] = s.shelf.splice(i, 1);
  const now = Date.now();
  s.trails[entry.trail.id] = entry.trail;
  for (const item of entry.items) {
    const t = await chrome.tabs.create({ url: item.url, active: false });
    s.tabs[t.id] = { ...blank(t, now), ...item, url: item.url, trailId: entry.trail.id, fresh: false, revived: true, seen: false, lastActiveAt: now };
  }
  return { count: entry.items.length };
}

async function handle(msg, sender) {
  const tabId = sender.tab ? sender.tab.id : null;
  switch (msg.type) {
    case 'whytab:click':
      if (tabId != null && !sender.tab.incognito) clicks.set(tabId, { text: String(msg.text || '').slice(0, 140), kind: msg.kind, at: Date.now() });
      return { ok: true };

    case 'whytab:ready': {
      const p = tabId != null ? pendingWhispers.get(tabId) : null;
      if (!p) return {};
      pendingWhispers.delete(tabId);
      return Date.now() - p.at < 60000 && sender.tab.active ? { payload: p.payload } : {};
    }

    case 'whytab:whisper-close':
      if (tabId != null) await chrome.tabs.remove(tabId).catch(() => {});
      return { ok: true };

    case 'whytab:get':
      return mutate((s) => snapshot(s));

    case 'whytab:note':
      return mutate((s) => { const r = s.tabs[msg.tabId]; if (r) r.note = String(msg.note || '').slice(0, 200); return { ok: !!r }; });

    case 'whytab:focus':
      await chrome.tabs.update(msg.tabId, { active: true }).then((t) => chrome.windows.update(t.windowId, { focused: true })).catch(() => {});
      return { ok: true };

    case 'whytab:close':
      await chrome.tabs.remove(msg.tabId).catch(() => {});
      return { ok: true };

    case 'whytab:open':
      if (/^https?:/i.test(msg.url)) await chrome.tabs.create({ url: msg.url, active: true });
      return { ok: true };

    case 'whytab:shelve':
      return mutate((s) => shelveTrail(s, msg.trailId));

    case 'whytab:reopen':
      return mutate((s) => reopenShelf(s, msg.shelfId));

    case 'whytab:shelf-delete':
      return mutate((s) => { s.shelf = s.shelf.filter((e) => e.id !== msg.shelfId); return { ok: true }; });

    case 'whytab:settings':
      return mutate((s) => {
        const next = { ...s.settings };
        if (typeof msg.settings?.whisper === 'boolean') next.whisper = msg.settings.whisper;
        if (typeof msg.settings?.badge === 'boolean') next.badge = msg.settings.badge;
        if (Number.isFinite(msg.settings?.staleHours) && msg.settings.staleHours > 0) next.staleHours = msg.settings.staleHours;
        s.settings = next;
        for (const id of Object.keys(s.tabs)) syncBadge(s, Number(id));
        return next;
      });

    case 'whytab:forget':
      return mutate((s) => {
        const keep = s.settings;
        Object.assign(s, blankState(), { settings: keep });
        return { ok: true };
      });
  }
  return {};
}

/* ----------------------------------------------------------------- wiring */

chrome.tabs.onCreated.addListener((tab) => mutate((s) => created(s, tab)));

chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => mutate((s) => spawned(s, d)));
chrome.webNavigation.onCommitted.addListener((d) => { if (d.frameId === 0) mutate((s) => committed(s, d, false)); });
chrome.webNavigation.onHistoryStateUpdated.addListener((d) => { if (d.frameId === 0) mutate((s) => committed(s, d, true)); });

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (!change.title) return;
  mutate((s) => { const r = s.tabs[tabId]; if (r) r.title = change.title; });
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => mutate((s) => activated(s, tabId, windowId)));

chrome.tabs.onRemoved.addListener((tabId) => mutate((s) => {
  const r = s.tabs[tabId];
  clicks.delete(tabId); pendingWhispers.delete(tabId);
  if (!r) return;
  const now = Date.now();
  delete s.tabs[tabId];
  if (!isBlankUrl(r.url)) s.closed.unshift({ ...r, closedAt: now });
  trimClosed(s, now);
  gcTrails(s);
}));

chrome.tabs.onReplaced.addListener((addedId, removedId) => mutate((s) => {
  const r = s.tabs[removedId];
  if (!r) return;
  delete s.tabs[removedId];
  s.tabs[addedId] = { ...r, tabId: addedId };
}));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('whytab:')) return false;
  handle(msg, sender).then(reply, (e) => reply({ error: String(e) }));
  return true;
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'whytab:prune') mutate((s) => { trimClosed(s, Date.now()); gcTrails(s); });
});

chrome.runtime.onInstalled.addListener(async () => {
  chrome.action.setBadgeBackgroundColor({ color: '#1B2430' });
  chrome.action.setBadgeTextColor?.({ color: '#FFFFFF' });
  chrome.alarms.create('whytab:prune', { periodInMinutes: 360 });
  await mutate((s) => snapshot(s));
  // pages that were already open get the link listener without a reload
  const open = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  for (const t of open) {
    if (t.incognito || t.discarded) continue;
    chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['content.js'] }).catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(() => {
  chrome.action.setBadgeBackgroundColor({ color: '#1B2430' });
  mutate(() => {});
});
