export interface ParsedTabFeatures {
  tabId: number;
  url: string;
  title: string;
  protocol: string;
  hostname: string;
  rootDomain: string;
  brandName: string;
  subdomain: string;
  pathname: string;
  searchText: string;
  normalizedTitle: string;
  titleTokens: string[];
  pathTokens: string[];
  allTokens: string[];
  isInternalUtility: boolean;
  isSearchEngine: boolean;
}

const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'edu.au',
  'com.br',
  'com.mx',
  'com.ar',
  'com.co',
  'com.pe',
  'com.es',
  'com.tr',
  'co.jp',
  'co.kr',
  'co.in',
  'edu.co',
  'edu.mx',
  'edu.ar',
  'edu.pe',
  'edu.es',
  'edu.br',
  'gob.mx',
  'gob.pe',
  'gov.co',
]);

const SEARCH_ENGINE_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'bing.com',
  'www.bing.com',
  'duckduckgo.com',
  'search.brave.com',
  'search.yahoo.com',
  'ecosia.org',
  'www.ecosia.org',
]);

const STOP_WORDS = new Set([
  // English
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'you', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'all', 'can', 'will', 'just', 'more', 'most', 'how',
  'what', 'when', 'where', 'why', 'who', 'which', 'about', 'into', 'over', 'after', 'before',
  'new', 'home', 'page', 'site', 'web', 'www', 'http', 'https', 'com', 'org', 'net', 'html',
  'php', 'index', 'view', 'tab', 'tabs', 'untitled', 'official', 'online', 'free', 'best',
  'top', 'guide', 'login', 'sign', 'signin', 'signup', 'account', 'profile', 'settings',
  'search', 'results', 'google', 'bing', 'duckduckgo', 'brave',
  // Spanish
  'los', 'las', 'una', 'uno', 'unos', 'unas', 'por', 'para', 'con', 'sin', 'sobre', 'entre',
  'como', 'cuando', 'donde', 'quien', 'que', 'cual', 'del', 'desde', 'hasta', 'hacia', 'este',
  'esta', 'estos', 'estas', 'ese', 'esa', 'eso', 'mas', 'muy', 'todo', 'todos', 'todas',
  'inicio', 'pagina', 'sitio', 'buscar', 'busqueda', 'resultados', 'ver', 'gratis', 'mejor',
  'mejores', 'oficial', 'cuenta', 'perfil', 'sesion', 'iniciar',
]);

const INTERNAL_EXACT_URLS = new Set([
  'chrome://newtab/',
  'chrome://newtab',
  'chrome://new-tab-page/',
  'chrome://new-tab-page',
  'about:blank',
  'about:newtab',
  'edge://newtab/',
]);

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s./_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(input: string): string[] {
  const normalized = normalizeText(input)
    .replace(/[./_-]+/g, ' ');
  const parts = normalized.split(/\s+/);
  const result: string[] = [];

  for (const part of parts) {
    if (part.length < 2) continue;
    if (/^\d+$/.test(part)) continue;
    if (STOP_WORDS.has(part)) continue;
    result.push(part);
  }

  return result;
}

export function extractRootDomain(hostname: string): { rootDomain: string; subdomain: string; brandName: string } {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  if (!clean) {
    return { rootDomain: '', subdomain: '', brandName: '' };
  }

  if (clean === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean.startsWith('[')) {
    return { rootDomain: clean, subdomain: '', brandName: 'localhost' };
  }

  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 1) {
    return { rootDomain: clean, subdomain: '', brandName: clean };
  }

  const lastTwo = parts.slice(-2).join('.');
  let rootPartsCount = 2;
  if (parts.length >= 3 && MULTI_PART_TLDS.has(lastTwo)) {
    rootPartsCount = 3;
  }

  const rootDomain = parts.slice(-rootPartsCount).join('.');
  const subdomain = parts.slice(0, parts.length - rootPartsCount).join('.');
  const brandName = parts[parts.length - rootPartsCount] ?? clean;

  return { rootDomain, subdomain, brandName };
}

export function parseTabFeatures(tabId: number, rawUrl: string, rawTitle: string): ParsedTabFeatures {
  const url = (rawUrl || '').trim();
  const title = (rawTitle || '').trim();
  const lowerUrl = url.toLowerCase();

  let protocol = '';
  let hostname = '';
  let pathname = '';
  let searchText = '';

  try {
    const parsed = new URL(url);
    protocol = parsed.protocol.toLowerCase();
    hostname = parsed.hostname.toLowerCase();
    pathname = decodeURIComponent(parsed.pathname || '').toLowerCase();

    const queryKeys = ['q', 'query', 'search_query', 'k', 'text', 'p', 's', 'keyword'];
    const queryParts: string[] = [];
    for (const key of queryKeys) {
      const value = parsed.searchParams.get(key);
      if (value) queryParts.push(value);
    }
    searchText = queryParts.join(' ');
  } catch {
    protocol = '';
    hostname = '';
    pathname = '';
    searchText = '';
  }

  const { rootDomain, subdomain, brandName } = extractRootDomain(hostname);
  const isInternalUtility =
    !url ||
    INTERNAL_EXACT_URLS.has(lowerUrl) ||
    protocol === 'chrome:' ||
    protocol === 'chrome-extension:' ||
    protocol === 'edge:' ||
    protocol === 'about:' ||
    protocol === 'devtools:';

  const cleanHost = hostname.replace(/^www\./, '');
  const isSearchEngine =
    (SEARCH_ENGINE_HOSTS.has(cleanHost) || /^google\.[a-z.]+$/.test(cleanHost)) &&
    (pathname.startsWith('/search') || searchText.length > 0);

  const normalizedTitle = normalizeText(title);
  const titleTokens = tokenize(`${title} ${searchText}`);
  const pathTokens = tokenize(pathname);
  const allTokens = Array.from(new Set([...titleTokens, ...pathTokens]));

  return {
    tabId,
    url,
    title,
    protocol,
    hostname,
    rootDomain,
    brandName,
    subdomain,
    pathname,
    searchText: normalizeText(searchText),
    normalizedTitle,
    titleTokens,
    pathTokens,
    allTokens,
    isInternalUtility,
    isSearchEngine,
  };
}
