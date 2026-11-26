// Whytab — intent detection.
// Looks at a URL and says whether it is a results page for a search the
// person typed, and if so which engine and which words. Pure functions only.

const ENGINES = [
  { name: 'Google Scholar', host: /^scholar\.google\./, path: /^\/scholar/, param: 'q' },
  { name: 'Google', host: /(^|\.)google\.[a-z.]{2,6}$/, path: /^\/search/, param: 'q' },
  { name: 'Bing', host: /(^|\.)bing\.com$/, path: /^\/(search|images\/search|videos\/search)/, param: 'q' },
  { name: 'DuckDuckGo', host: /(^|\.)duckduckgo\.com$/, path: /^\/($|html|lite)/, param: 'q' },
  { name: 'Brave Search', host: /^search\.brave\.com$/, path: /^\/(search|images|news|videos)/, param: 'q' },
  { name: 'Yahoo', host: /(^|\.)search\.yahoo\.com$/, path: /^\/search/, param: 'p' },
  { name: 'Ecosia', host: /(^|\.)ecosia\.org$/, path: /^\/(search|images|news|videos)/, param: 'q' },
  { name: 'Startpage', host: /(^|\.)startpage\.com$/, path: /search/, param: 'query' },
  { name: 'Kagi', host: /^kagi\.com$/, path: /^\/search/, param: 'q' },
  { name: 'Perplexity', host: /(^|\.)perplexity\.ai$/, path: /^\/search/, param: 'q' },
  { name: 'Yandex', host: /(^|\.)yandex\.[a-z.]{2,6}$/, path: /^\/search/, param: 'text' },
  { name: 'Baidu', host: /(^|\.)baidu\.com$/, path: /^\/s$/, param: 'wd' },
  { name: 'YouTube', host: /(^|\.)youtube\.com$/, path: /^\/results/, param: 'search_query' },
  { name: 'Reddit', host: /(^|\.)reddit\.com$/, path: /\/search\/?$/, param: 'q' },
  { name: 'Amazon', host: /(^|\.)amazon\.[a-z.]{2,6}$/, path: /^\/s\/?$/, param: 'k' },
  { name: 'GitHub', host: /^github\.com$/, path: /^\/search/, param: 'q' },
  { name: 'Stack Overflow', host: /^stackoverflow\.com$/, path: /^\/search/, param: 'q' },
  { name: 'Wikipedia', host: /(^|\.)wikipedia\.org$/, path: /^\/w\/index\.php/, param: 'search' },
  { name: 'MDN', host: /^developer\.mozilla\.org$/, path: /\/search$/, param: 'q' },
  { name: 'npm', host: /^www\.npmjs\.com$/, path: /^\/search/, param: 'q' },
  { name: 'arXiv', host: /^arxiv\.org$/, path: /^\/search/, param: 'query' },
];

/** @returns {{engine:string, query:string}|null} */
export function detectSearch(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  for (const e of ENGINES) {
    if (!e.host.test(host) || !e.path.test(u.pathname)) continue;
    const raw = u.searchParams.get(e.param);
    const query = raw ? raw.replace(/\s+/g, ' ').trim() : '';
    if (query) return { engine: e.name, query: query.slice(0, 160) };
  }
  return null;
}

export const sameQuery = (a, b) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
