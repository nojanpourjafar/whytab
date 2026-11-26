// Whytab — content script.
// 1. Notes the words of the link you click, so the tab it opens can remember them.
// 2. Shows the "whisper": a small card when you come back to a tab you left long ago.
// It reads nothing else from the page and talks only to Whytab's own service worker.

(() => {
  if (globalThis.__whytab) return;
  globalThis.__whytab = true;

  const send = (msg) => {
    try { return chrome.runtime.sendMessage(msg).catch(() => undefined); }
    catch { return Promise.resolve(undefined); } // extension was reloaded; stay quiet
  };

  /* ------------------------------------------------------- link listening */

  const GENERIC = /^(read more|learn more|more|here|click here|link|view|open|details|continue|see more|view all|›|»|→)$/i;
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();

  function linkIn(ev) {
    const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
    for (const n of path) if (n && n.nodeType === 1 && n.matches && n.matches('a[href], area[href]')) return n;
    return ev.target && ev.target.closest ? ev.target.closest('a[href], area[href]') : null;
  }

  function labelOf(a) {
    let text = clean(a.innerText || a.textContent);
    if (!text) text = clean(a.getAttribute('aria-label') || a.getAttribute('title'));
    if (!text) { const img = a.querySelector('img[alt]'); if (img) text = clean(img.alt); }
    if (!text || GENERIC.test(text)) {
      const box = a.closest('article, li, section, [role="article"], .card');
      const head = box && box.querySelector('h1, h2, h3, h4, [role="heading"]');
      const better = head && clean(head.innerText || head.textContent);
      if (better) text = better;
    }
    return text.length > 110 ? text.slice(0, 108).trimEnd() + '…' : text;
  }

  function report(ev, kind) {
    const a = linkIn(ev);
    if (!a) return;
    const href = a.href || '';
    if (!/^https?:/i.test(href)) return;
    if (href.split('#')[0] === location.href.split('#')[0]) return; // same-page anchor
    send({ type: 'whytab:click', kind, text: labelOf(a) });
  }

  addEventListener('click', (e) => report(e, 'click'), true);
  addEventListener('auxclick', (e) => { if (e.button === 1) report(e, 'auxclick'); }, true);
  addEventListener('contextmenu', (e) => report(e, 'contextmenu'), true);
  addEventListener('keydown', (e) => { if (e.key === 'Enter') report(e, 'key'); }, true);

  /* -------------------------------------------------------------- whisper */

  const LINES = ['#2B5BFF', '#E8452C', '#0E9F6E', '#8B4DFF', '#E39A0B', '#0B9FB3', '#D6337F'];

  const CSS = `
    :host { all: initial; }
    .card {
      position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
      width: min(360px, calc(100vw - 40px)); box-sizing: border-box;
      display: grid; grid-template-columns: 22px 1fr; column-gap: 12px;
      padding: 16px 16px 14px 14px; border-radius: 14px;
      background: #FFFFFF; color: #1B2430;
      border: 1px solid rgba(27, 36, 48, .14);
      box-shadow: 0 18px 44px -12px rgba(16, 24, 40, .38), 0 2px 6px rgba(16, 24, 40, .1);
      font: 400 14px/1.45 "Avenir Next", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
      animation: in .5s cubic-bezier(.2, .9, .25, 1) both;
    }
    .card.out { animation: out .28s ease-in both; }
    .rail { position: relative; grid-row: 1 / span 3; }
    .rail::before {
      content: ""; position: absolute; left: 9px; top: 12px; bottom: 6px; width: 4px; border-radius: 2px;
      background: var(--line); transform-origin: top; animation: draw .7s .25s cubic-bezier(.3, .8, .3, 1) both;
    }
    .dot { position: absolute; left: 3px; width: 16px; height: 16px; border-radius: 50%; box-sizing: border-box; background: #fff; border: 4px solid var(--line); animation: pop .35s both; }
    .dot.a { top: 2px; animation-delay: .2s; }
    .dot.b { bottom: 0; background: var(--line); border-color: #fff; box-shadow: 0 0 0 3px var(--line); width: 12px; height: 12px; left: 5px; animation-delay: .85s; }
    .top { display: flex; align-items: center; gap: 8px; min-height: 20px; }
    .brand { font-weight: 700; font-size: 12.5px; letter-spacing: .01em; color: #566273; }
    .away { margin-left: auto; font-size: 12px; font-weight: 600; color: #8A5A00; background: #FFF1CC; padding: 1px 7px; border-radius: 999px; }
    .x { all: unset; cursor: pointer; width: 22px; height: 22px; display: grid; place-items: center; border-radius: 6px; color: #566273; }
    .x:hover { background: rgba(27, 36, 48, .08); }
    .x:focus-visible, .btn:focus-visible { outline: 2px solid #2B5BFF; outline-offset: 2px; }
    .why { margin: 6px 0 0; font-size: 14.5px; }
    .why b { font-weight: 650; }
    .note { margin: 8px 0 0; padding: 6px 9px; border-radius: 8px; background: #F1F4F8; font-size: 13px; }
    .acts { display: flex; gap: 8px; margin-top: 12px; }
    .btn { all: unset; cursor: pointer; padding: 6px 12px; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; }
    .keep { background: #1B2430; color: #fff; }
    .keep:hover { background: #2C3A4D; }
    .close { color: #1B2430; box-shadow: inset 0 0 0 1px rgba(27, 36, 48, .25); }
    .close:hover { background: rgba(27, 36, 48, .06); }
    .timer { grid-column: 1 / -1; height: 2px; margin: 12px -2px -4px; border-radius: 2px; background: rgba(27, 36, 48, .1); overflow: hidden; }
    .timer i { display: block; height: 100%; background: var(--line); transform-origin: left; animation: run 11s linear both; }
    .card:hover .timer i, .card:focus-within .timer i { animation-play-state: paused; }
    @media (prefers-color-scheme: dark) {
      .card { background: #1A212B; color: #EEF2F7; border-color: rgba(255, 255, 255, .12); }
      .dot { background: #1A212B; } .dot.b { border-color: #1A212B; }
      .brand, .x { color: #A3AFBF; } .x:hover { background: rgba(255, 255, 255, .1); }
      .away { color: #FFD98A; background: rgba(227, 154, 11, .2); }
      .note { background: rgba(255, 255, 255, .07); }
      .keep { background: #EEF2F7; color: #12171E; } .keep:hover { background: #fff; }
      .close { color: #EEF2F7; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .28); } .close:hover { background: rgba(255, 255, 255, .08); }
      .timer { background: rgba(255, 255, 255, .12); }
    }
    @keyframes in { from { opacity: 0; transform: translate3d(28px, 0, 0); } to { opacity: 1; transform: none; } }
    @keyframes out { to { opacity: 0; transform: translate3d(0, 12px, 0); } }
    @keyframes draw { from { transform: scaleY(0); } to { transform: scaleY(1); } }
    @keyframes pop { from { transform: scale(0); } 70% { transform: scale(1.2); } to { transform: scale(1); } }
    @keyframes run { from { transform: scaleX(1); } to { transform: scaleX(0); } }
    @media (prefers-reduced-motion: reduce) {
      .card, .card.out, .rail::before, .dot { animation: none; }
    }
  `;

  let host = null;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function dismiss() {
    if (!host) return;
    const h = host; host = null;
    const card = h.shadowRoot && h.shadowRoot.querySelector('.card');
    if (card) card.classList.add('out');
    setTimeout(() => h.remove(), 300);
  }

  function show(p) {
    if (host || !p || !document.documentElement) return;
    host = document.createElement('whytab-whisper');
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];

    const card = el('div', 'card');
    card.setAttribute('role', 'status');
    card.setAttribute('aria-live', 'polite');
    card.style.setProperty('--line', LINES[p.color % LINES.length] || LINES[0]);

    const rail = el('div', 'rail');
    rail.append(el('span', 'dot a'), el('span', 'dot b'));

    const top = el('div', 'top');
    top.append(el('span', 'brand', 'Whytab'));
    top.append(el('span', 'away', p.neverSeen ? `unopened for ${p.away}` : `away for ${p.away}`));
    const x = el('button', 'x', '✕');
    x.setAttribute('aria-label', 'Dismiss');
    x.addEventListener('click', dismiss);
    top.append(x);

    const why = el('p', 'why');
    for (const part of p.parts || []) why.append(part.k === 'text' ? document.createTextNode(part.v) : el('b', null, part.v));

    const body = el('div');
    body.append(top, why);
    if (p.note) body.append(el('p', 'note', `Your note: ${p.note}`));

    const acts = el('div', 'acts');
    const keep = el('button', 'btn keep', 'Keep tab');
    keep.addEventListener('click', dismiss);
    const close = el('button', 'btn close', 'Close tab');
    close.addEventListener('click', () => send({ type: 'whytab:whisper-close' }));
    acts.append(keep, close);
    body.append(acts);

    const timer = el('div', 'timer');
    const bar = el('i');
    bar.addEventListener('animationend', dismiss);
    timer.append(bar);

    card.append(rail, body, timer);
    root.append(card);
    document.documentElement.append(host);
    addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { dismiss(); removeEventListener('keydown', esc, true); } }, true);
  }

  const whenSettled = (fn) => {
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => setTimeout(fn, 500), { once: true });
    else setTimeout(fn, 250);
  };

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === 'whytab:whisper') { whenSettled(() => show(msg.payload)); reply(true); }
  });

  // A tab that Chrome put to sleep reloads when you return to it; ask whether
  // there is something to say once this fresh page is up.
  send({ type: 'whytab:ready' }).then((r) => { if (r && r.payload) whenSettled(() => show(r.payload)); });
})();
