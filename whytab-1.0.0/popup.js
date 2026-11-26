import { ago, shortAge, describe, route, originLabel, pageName, hostOf, isBlankUrl } from './lib/why.js';

// Whytab — popup. Talks to the service worker through `api`; the website demo
// swaps in an in-memory stand-in with the same messages.
const api = globalThis.__WHYTAB_DEMO__ || {
  demo: false,
  send: (msg) => chrome.runtime.sendMessage(msg),
  favicon: (url) => `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`,
  closePopup: () => window.close(),
};

const HOUR = 36e5;
const root = document.getElementById('wt-root');
const $ = (id) => root.querySelector('#wt-' + id);
const SVG = 'http://www.w3.org/2000/svg';

let S = null;
let openTrails = null;       // Set of expanded trail ids (null until first paint)
let noteTimer = 0, toastTimer = 0;

function h(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style') n.style.cssText = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid);
  return n;
}

function icon(name) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVG, 'use');
  u.setAttribute('href', '#wt-i-' + name);
  s.append(u);
  return s;
}

const lineVar = (trail) => `--line: var(--c${trail ? trail.color % 7 : 'x'})`;

function favicon(url, title) {
  const letter = h('span', { class: 'wt-fav', 'aria-hidden': 'true' }, (hostOf(url) || title || '?').slice(0, 1));
  const src = api.favicon && api.favicon(url);
  if (!src || isBlankUrl(url)) return letter;
  const img = h('img', { class: 'wt-fav', src, alt: '', width: 16, height: 16 });
  img.addEventListener('error', () => img.replaceWith(letter), { once: true });
  return img;
}

/* ------------------------------------------------------------------ data */

function groups() {
  const by = new Map();
  for (const t of S.tabs) {
    if (isBlankUrl(t.url)) continue;
    const id = t.trailId && S.trails[t.trailId] ? t.trailId : '_loose';
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(t);
  }
  const out = [];
  const loose = by.get('_loose') || [];
  for (const [id, tabs] of by) {
    if (id === '_loose') continue;
    const trail = S.trails[id];
    if (trail.kind !== 'search' && tabs.length < 2) loose.push(...tabs);
    else out.push({ id, trail, tabs });
  }
  const recent = (g) => Math.max(...g.tabs.map((t) => t.arrivedAt || 0));
  const hasActive = (g) => g.tabs.some((t) => t.tabId === S.activeTabId);
  out.sort((a, b) => (hasActive(b) - hasActive(a)) || (recent(b) - recent(a)));
  if (loose.length) out.push({ id: '_loose', trail: null, tabs: loose });
  for (const g of out) g.tabs.sort((a, b) => (a.arrivedAt || 0) - (b.arrivedAt || 0));
  return out;
}

const isOld = (ms) => ms >= S.settings.staleHours * HOUR;

/* ---------------------------------------------------------------- render */

function renderNow() {
  const rec = S.tabs.find((t) => t.tabId === S.activeTabId);
  const why = $('why'), rt = $('route'), noteBox = root.querySelector('.wt-note');
  why.replaceChildren(); rt.replaceChildren();

  if (!rec || isBlankUrl(rec.url)) {
    why.append(h('span', { class: 'wt-empty' }, 'A fresh tab, nothing to explain yet. Search, type an address or click a link and Whytab starts a trail for it.'));
    noteBox.hidden = true; rt.hidden = true;
    return;
  }
  const trail = S.trails[rec.trailId] || null;
  $('now').style.cssText = lineVar(trail);
  noteBox.hidden = false; rt.hidden = false;

  for (const p of describe(rec, trail, S.now)) {
    why.append(p.k === 'text' ? p.v : h('b', { class: p.k === 'query' ? 'wt-q' : null }, p.v));
  }

  const ICON = { search: 'search', typed: 'typed', bookmark: 'bookmark', external: 'external', page: 'page' };
  route(rec, trail, S.now).forEach((st, i) => {
    const label = h('span', null, st.title);
    const title = st.url
      ? h('a', { class: 'wt-st-link', href: st.url, title: 'Open this page again', onclick: (e) => { e.preventDefault(); api.send({ type: 'whytab:open', url: st.url }); } }, label)
      : label;
    rt.append(h('li', { class: 'wt-st', 'data-kind': st.kind, style: `--i:${i}` },
      h('span', { class: 'wt-dot' }),
      h('div', { class: 'wt-st-text' },
        h('div', { class: 'wt-st-title' }, ICON[st.kind] ? icon(ICON[st.kind]) : null, title),
        st.sub ? h('div', { class: 'wt-st-sub' }, st.sub) : null)));
  });

  const input = $('note');
  if (document.activeElement !== input) input.value = rec.note || '';
  input.oninput = () => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(async () => {
      await api.send({ type: 'whytab:note', tabId: rec.tabId, note: input.value.trim() });
      rec.note = input.value.trim();
      const saved = $('saved');
      saved.replaceChildren(icon('check'), 'Saved');
      saved.classList.add('on');
      setTimeout(() => saved.classList.remove('on'), 1400);
    }, 350);
  };
}

function tabRow(t, i) {
  const age = S.now - (t.arrivedAt || S.now);
  const unseen = !t.seen && !t.active;
  const row = h('li', {
    class: 'wt-tab', role: 'button', tabindex: 0, style: `--i:${i}`,
    'data-active': String(t.tabId === S.activeTabId), 'data-unseen': String(unseen), 'data-tab': t.tabId,
    title: t.url,
  },
  h('span', { class: 'wt-tab-dot' }),
  favicon(t.url, t.title),
  h('div', { class: 'wt-tab-text' },
    h('div', { class: 'wt-tab-title' }, pageName(t.title, t.url)),
    h('div', { class: 'wt-tab-why' }, unseen ? `not looked at yet, ${originLabel(t)}` : originLabel(t))),
  h('span', { class: 'wt-age' + (isOld(age) ? ' wt-old' : ''), title: `Here since ${ago(age)}` }, shortAge(age)),
  h('button', { class: 'wt-tab-x', type: 'button', 'aria-label': 'Close tab', onclick: (e) => { e.stopPropagation(); closeTab(t, row); } }, icon('close')));

  const go = async () => { await api.send({ type: 'whytab:focus', tabId: t.tabId }); api.closePopup ? api.closePopup() : refresh(); };
  row.addEventListener('click', go);
  row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  return row;
}

function renderTrails() {
  const list = $('trails');
  const gs = groups();
  const count = S.tabs.filter((t) => !isBlankUrl(t.url)).length;
  $('total').textContent = count ? `${count} ${count === 1 ? 'tab' : 'tabs'} open` : '';

  if (openTrails === null) {
    openTrails = new Set();
    const mine = gs.find((g) => g.tabs.some((t) => t.tabId === S.activeTabId));
    if (mine) openTrails.add(mine.id); else if (gs[0]) openTrails.add(gs[0].id);
  }

  list.replaceChildren();
  if (!gs.length) { list.append(h('li', { class: 'wt-empty' }, 'No trails yet. They appear as you browse.')); return; }

  for (const g of gs) {
    const oldest = Math.max(...g.tabs.map((t) => S.now - (t.arrivedAt || S.now)));
    const isOpen = openTrails.has(g.id);
    const label = g.trail ? g.trail.label : 'Loose tabs';
    const kind = g.trail ? (g.trail.kind === 'search' ? `${g.trail.engine} search` : 'Started from this site') : 'Opened on their own';

    const item = h('li', { class: 'wt-trail', 'data-open': String(isOpen), style: lineVar(g.trail) });
    const head = h('button', { class: 'wt-trail-head', type: 'button', 'aria-expanded': String(isOpen) },
      h('span', { class: 'wt-bullet' }),
      h('span', { class: 'wt-trail-label' }, label, h('span', { class: 'wt-trail-kind' }, kind)),
      h('span', { class: 'wt-count', title: `${g.tabs.length} open tabs` }, String(g.tabs.length)),
      h('span', { class: 'wt-age' + (isOld(oldest) ? ' wt-old' : ''), title: `Oldest tab: ${ago(oldest)}` }, shortAge(oldest)),
      (() => { const c = icon('chev'); c.classList.add('wt-chev'); return c; })());
    head.addEventListener('click', () => {
      const now = item.dataset.open !== 'true';
      item.dataset.open = String(now); head.setAttribute('aria-expanded', String(now));
      now ? openTrails.add(g.id) : openTrails.delete(g.id);
      inner.inert = !now;
    });

    const inner = h('div', { class: 'wt-trail-inner' },
      h('ol', { class: 'wt-tabs' }, g.tabs.map(tabRow)),
      g.trail ? h('div', { class: 'wt-trail-foot' },
        h('button', { class: 'wt-btn', type: 'button', onclick: () => shelve(g, item) }, icon('shelf'), `Shelve ${g.tabs.length} ${g.tabs.length === 1 ? 'tab' : 'tabs'}`)) : null);
    inner.inert = !isOpen;
    item.append(head, h('div', { class: 'wt-trail-body' }, inner));
    list.append(item);
  }
}

function renderShelf() {
  const list = $('shelf');
  $('shelf-block').hidden = !S.shelf.length;
  list.replaceChildren();
  for (const e of S.shelf) {
    const n = e.items.length;
    list.append(h('li', { class: 'wt-shelf-item', style: lineVar(e.trail) },
      h('span', { class: 'wt-bullet' }),
      h('div', { class: 'wt-shelf-name' }, h('b', null, e.trail.label), h('small', null, `${n} ${n === 1 ? 'tab' : 'tabs'}, shelved ${ago(S.now - e.shelvedAt)}`)),
      h('button', { class: 'wt-btn wt-btn-ghost', type: 'button', onclick: () => reopen(e) }, icon('reopen'), 'Reopen'),
      h('button', { class: 'wt-iconbtn', type: 'button', 'aria-label': `Delete ${e.trail.label} from the shelf`, onclick: async () => { await api.send({ type: 'whytab:shelf-delete', shelfId: e.id }); refresh(); } }, icon('trash'))));
  }
}

function renderSettings() {
  $('set-whisper').checked = !!S.settings.whisper;
  $('set-badge').checked = !!S.settings.badge;
  const sel = $('set-stale');
  const v = String(S.settings.staleHours);
  if (![...sel.options].some((o) => o.value === v)) sel.append(h('option', { value: v }, `${S.settings.staleHours} hours`));
  sel.value = v;
}

function render() { renderNow(); renderTrails(); renderShelf(); renderSettings(); }

async function refresh() {
  S = await api.send({ type: 'whytab:get' });
  // popup.html?tab=<id> explains a specific tab (handy when the popup is opened as a page)
  const asked = Number(new URLSearchParams(location.search).get('tab'));
  if (S && asked && S.tabs.some((t) => t.tabId === asked)) S.activeTabId = asked;
  if (!S || S.error) { $('why').textContent = 'Whytab is starting up. Open this again in a moment.'; return; }
  render();
}

/* --------------------------------------------------------------- actions */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function toast(text, actionLabel, action) {
  const t = $('toast');
  clearTimeout(toastTimer);
  t.replaceChildren(text);
  if (actionLabel) t.append(h('button', { type: 'button', onclick: () => { t.classList.remove('wt-on'); action(); } }, actionLabel));
  t.classList.add('wt-on');
  toastTimer = setTimeout(() => t.classList.remove('wt-on'), 5200);
}

async function closeTab(t, row) {
  row.classList.add('wt-leaving');
  await wait(calm() ? 0 : 420);
  await api.send({ type: 'whytab:close', tabId: t.tabId });
  await refresh();
}

async function shelve(g, item) {
  item.querySelectorAll('.wt-tab').forEach((r) => r.classList.add('wt-leaving'));
  await wait(calm() ? 0 : 420 + g.tabs.length * 45);
  const res = await api.send({ type: 'whytab:shelve', trailId: g.id });
  openTrails.delete(g.id);
  await refresh();
  const n = res && res.count ? res.count : g.tabs.length;
  toast(`Shelved ${n} ${n === 1 ? 'tab' : 'tabs'}`, 'Undo', async () => { await api.send({ type: 'whytab:reopen', shelfId: res.shelfId }); openTrails.add(g.id); refresh(); });
}

async function reopen(entry) {
  const res = await api.send({ type: 'whytab:reopen', shelfId: entry.id });
  openTrails.add(entry.trail.id);
  await refresh();
  const n = res && res.count ? res.count : entry.items.length;
  toast(`Reopened ${n} ${n === 1 ? 'tab' : 'tabs'}`);
}

function settingsPanel(on) {
  const p = $('settings');
  p.classList.toggle('wt-on', on);
  p.inert = !on;
  $('main').inert = on;
  (on ? $('close-settings') : $('open-settings')).focus();
}

$('open-settings').addEventListener('click', () => settingsPanel(true));
$('close-settings').addEventListener('click', () => settingsPanel(false));
const pushSettings = async (patch) => { S.settings = await api.send({ type: 'whytab:settings', settings: patch }); renderTrails(); };
$('set-whisper').addEventListener('change', (e) => pushSettings({ whisper: e.target.checked }));
$('set-badge').addEventListener('change', (e) => pushSettings({ badge: e.target.checked }));
$('set-stale').addEventListener('change', (e) => pushSettings({ staleHours: Number(e.target.value) }));

let armed = false;
$('forget').addEventListener('click', async (e) => {
  if (!armed) { armed = true; e.target.textContent = 'Really forget?'; setTimeout(() => { armed = false; e.target.textContent = 'Forget'; }, 3000); return; }
  armed = false; e.target.textContent = 'Forget';
  await api.send({ type: 'whytab:forget' });
  openTrails = null;
  settingsPanel(false);
  await refresh();
  toast('Forgot everything');
});

refresh();
