// Whytab — turns a tab record into words and into a route of stations.
// Pure functions: used by the service worker (whisper), the popup and the demo.

const MIN = 6e4, HOUR = 36e5, DAY = 864e5;

export function ago(ms) {
  if (ms < 45e3) return 'just now';
  if (ms < 90e3) return 'a minute ago';
  if (ms < HOUR) return `${Math.round(ms / MIN)} minutes ago`;
  if (ms < 1.5 * HOUR) return 'an hour ago';
  if (ms < 22 * HOUR) return `${Math.round(ms / HOUR)} hours ago`;
  if (ms < 1.5 * DAY) return 'yesterday';
  if (ms < 12 * DAY) return `${Math.round(ms / DAY)} days ago`;
  if (ms < 45 * DAY) return `${Math.round(ms / (7 * DAY))} weeks ago`;
  if (ms < 330 * DAY) return `${Math.round(ms / (30 * DAY))} months ago`;
  return 'over a year ago';
}

export function shortAge(ms) {
  if (ms < MIN) return 'now';
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  if (ms < 14 * DAY) return `${Math.floor(ms / DAY)}d`;
  if (ms < 60 * DAY) return `${Math.floor(ms / (7 * DAY))}w`;
  return `${Math.floor(ms / (30 * DAY))}mo`;
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function isBlankUrl(url) {
  return !url || /^(about:blank|about:newtab|about:home|chrome:\/\/new-?tab|chrome:\/\/newtab|edge:\/\/newtab|brave:\/\/newtab|opera:\/\/startpage|vivaldi:\/\/newtab|chrome-search:)/i.test(url);
}

export function pageName(title, url) {
  const t = (title || '').trim();
  if (t && t !== url) return t.length > 70 ? t.slice(0, 68).trimEnd() + '…' : t;
  const h = hostOf(url);
  if (!h) return url || 'a page';
  try {
    const p = new URL(url).pathname.replace(/\/$/, '');
    return p && p.length < 30 ? h + p : h;
  } catch { return h; }
}

const T = (v) => ({ k: 'text', v });
const B = (k, v) => ({ k, v });

/**
 * The one-sentence answer to "why is this tab open?".
 * Returns parts so every surface can style the variable pieces itself.
 * kinds: text | time | source | link | query | note
 */
export function describe(rec, trail, now = Date.now()) {
  const o = rec.origin || { type: 'unseen' };
  const when = ago(Math.max(0, now - (rec.arrivedAt || rec.createdAt || now)));
  const parts = [];
  const verb = o.newTab ? 'You opened this ' : 'You landed here ';

  switch (o.type) {
    case 'search':
      parts.push(T(`You searched ${o.engine || 'the web'} for `), B('query', `“${o.query || trail?.query || ''}”`), T(' '), B('time', when), T('.'));
      break;
    case 'link': {
      parts.push(T(verb), B('time', when));
      if (o.fromQuery) parts.push(T(` from your ${o.fromQuery.engine} results for `), B('query', `“${o.fromQuery.query}”`));
      else parts.push(T(' from '), B('source', pageName(o.fromTitle, o.fromUrl)));
      if (o.linkText) parts.push(T(' by clicking '), B('link', `“${o.linkText}”`));
      parts.push(T('.'));
      break;
    }
    case 'typed':
      parts.push(T('You typed this address yourself '), B('time', when), T('.'));
      break;
    case 'bookmark':
      parts.push(T('You opened this from a bookmark '), B('time', when), T('.'));
      break;
    case 'external':
      parts.push(T('This opened '), B('time', when), T(' without a source page, most likely from another app, a shortcut or an extension.'));
      break;
    case 'shelf':
      parts.push(T('You brought this back from your shelf '), B('time', when), T('.'));
      break;
    default:
      parts.push(T('Whytab wasn’t watching when this tab opened, so its origin wasn’t recorded. Tabs you open from now on will be.'));
  }

  if (trail?.kind === 'search' && o.type === 'link' && !(o.fromQuery && o.fromQuery.query === trail.query)) {
    parts.push(T(' It belongs to your search for '), B('query', `“${trail.query}”`), T('.'));
  }
  return parts;
}

/** Short origin label for tab rows. */
export function originLabel(rec) {
  const o = rec.origin || {};
  if (rec.note) return rec.note;
  if (o.type === 'link') return o.linkText ? `clicked “${o.linkText}”` : `from ${pageName(o.fromTitle, o.fromUrl)}`;
  if (o.type === 'search') return `${o.engine || 'Web'} search`;
  if (o.type === 'typed') return 'typed address';
  if (o.type === 'bookmark') return 'from a bookmark';
  if (o.type === 'external') return 'opened from outside the browser';
  if (o.type === 'shelf') return 'back from the shelf';
  return 'origin not recorded';
}

/**
 * The route: ordered stations from the first intent to this tab.
 * station: { kind: 'search'|'typed'|'bookmark'|'external'|'page'|'gap'|'here', title, sub, url }
 */
export function route(rec, trail, now = Date.now()) {
  const st = [];
  const opened = rec.opened || rec.origin || {};
  const o = rec.origin || {};
  const hops = rec.hops || [];

  if (trail?.kind === 'search') {
    st.push({ kind: 'search', title: trail.query, sub: `${trail.engine} search, ${ago(now - trail.startedAt)}`, url: null, queryOf: trail.query });
  } else if (opened.type === 'typed' || opened.type === 'bookmark' || opened.type === 'external') {
    const first = hops[0] || rec;
    st.push({
      kind: opened.type,
      title: opened.type === 'typed' ? 'Typed address' : opened.type === 'bookmark' ? 'Bookmark' : 'Outside the browser',
      sub: hostOf(first.url), url: null,
    });
  }

  const clickedOn = (station, text) => { if (text) station.sub = `clicked “${text}”`; };
  const pushPage = (url, title, fromQuery, clicked) => {
    const root = st[0];
    if (root && root.kind === 'search' && fromQuery && fromQuery.query === root.queryOf) {
      if (clicked) root.sub = `${trail.engine} search, clicked “${clicked}”`;
      return;
    }
    const last = st[st.length - 1];
    if (last && last.url && last.url === url) { clickedOn(last, clicked); return; }
    const s = { kind: fromQuery ? 'search' : 'page', title: fromQuery ? fromQuery.query : pageName(title, url), sub: fromQuery ? `${fromQuery.engine} search` : hostOf(url), url };
    clickedOn(s, clicked);
    st.push(s);
  };

  // the page this tab was spawned from
  if (opened.type === 'link' && opened.fromUrl) pushPage(opened.fromUrl, opened.fromTitle, opened.fromQuery, opened.linkText);
  // pages this tab went through
  for (const h of hops) pushPage(h.url, h.title, h.query || null, h.clicked);
  // the page right before this one
  if (o.type === 'link' && o.fromUrl) pushPage(o.fromUrl, o.fromTitle, o.fromQuery, o.linkText);

  // keep it readable: first, last two, and a gap marker
  if (st.length > 4) {
    const gap = st.length - 3;
    st.splice(1, gap, { kind: 'gap', title: `${gap} more ${gap === 1 ? 'page' : 'pages'} in between`, sub: '', url: null });
  }

  st.push({ kind: 'here', title: pageName(rec.title, rec.url), sub: `this tab, ${ago(now - (rec.arrivedAt || now))}`, url: null });
  return st;
}
