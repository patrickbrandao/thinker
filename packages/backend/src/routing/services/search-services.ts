import type {
  ServiceDefinition,
  ServiceOutcome,
  ServiceParseResult,
  ServiceRequest,
} from './service-types';
import { isPlainObject, round10, stringField } from './service-wire';

/**
 * Web search and page extraction (docs/externos/api/api-tavily.md,
 * docs/externos/local/local-searxng.md). The caller's side follows Perplexity's
 * Search API, the shape LiteLLM serves on the same path.
 */

/** Tavily bills in credits: pay-as-you-go price of one (docs.tavily.com, 2026-12-13). */
const TAVILY_USD_PER_CREDIT = 0.008;
/** Characters per token assumed by `max_tokens_per_page`. */
const CHARS_PER_TOKEN = 4;

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim())
    : [];
}

/* ------------------------------------------------------------------ */
/* POST /v1/search                                                     */
/* ------------------------------------------------------------------ */

const RECENCY = ['hour', 'day', 'week', 'month', 'year'] as const;
type Recency = (typeof RECENCY)[number];
const TOPICS = ['general', 'news', 'finance'];

export interface SearchRequest extends ServiceRequest {
  query: string;
  maxResults: number;
  maxCharacters?: number;
  includeDomains: string[];
  excludeDomains: string[];
  recency?: Recency;
  /** `YYYY-MM-DD`. */
  after?: string;
  before?: string;
  /** ISO 3166-1 alpha-2, upper case. */
  country?: string;
  /** ISO 639-1, lower case. */
  language?: string;
  topic?: string;
}

/** `MM/DD/YYYY` (Perplexity) or `YYYY-MM-DD` as `YYYY-MM-DD`; null when it is neither. */
function isoDate(value: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const iso = us ? `${us[3]}-${us[1]!.padStart(2, '0')}-${us[2]!.padStart(2, '0')}` : value;
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso)) ? iso : null;
}

/** A filter entry as a bare host: `https://docs.x.com/a` and `docs.x.com` name the same site. */
function domainOf(entry: string): string {
  return entry
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .toLowerCase();
}

export function parseSearchRequest(raw: unknown): ServiceParseResult<SearchRequest> {
  const refuse = (message: string) => ({ ok: false as const, message });
  if (!isPlainObject(raw)) return refuse('The request body must be a JSON object.');
  const queries = Array.isArray(raw.query) ? strings(raw.query) : [stringField(raw.query)];
  if (queries.length > 1) return refuse('`query` takes one query per request.');
  const query = queries[0];
  if (!query) return refuse('`query` is required (a non-empty string).');

  const max = raw.max_results ?? 10;
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > 20) {
    return refuse('`max_results` must be an integer from 1 to 20.');
  }
  const perPage = raw.max_tokens_per_page;
  if (perPage !== undefined && (typeof perPage !== 'number' || !(perPage >= 1))) {
    return refuse('`max_tokens_per_page` must be a positive number.');
  }
  const recency = stringField(raw.search_recency_filter);
  if (recency && !(RECENCY as readonly string[]).includes(recency)) {
    return refuse(`\`search_recency_filter\` must be one of: ${RECENCY.join(', ')}.`);
  }
  const topic = stringField(raw.topic);
  if (topic && !TOPICS.includes(topic)) {
    return refuse(`\`topic\` must be one of: ${TOPICS.join(', ')}.`);
  }
  const dates: { after?: string; before?: string } = {};
  for (const bound of ['after', 'before'] as const) {
    const field = `search_${bound}_date_filter`;
    if (raw[field] === undefined || raw[field] === null) continue;
    const date = typeof raw[field] === 'string' ? isoDate(raw[field].trim()) : null;
    if (!date) return refuse(`\`${field}\` must be a date (MM/DD/YYYY or YYYY-MM-DD).`);
    dates[bound] = date;
  }
  const country = stringField(raw.country);
  if (country && !/^[a-z]{2}$/i.test(country)) {
    return refuse('`country` must be a two-letter ISO 3166-1 code.');
  }
  const language = strings(raw.search_language_filter)[0]?.toLowerCase();
  if (language && !/^[a-z]{2}$/.test(language)) {
    return refuse('`search_language_filter` takes two-letter ISO 639-1 codes.');
  }
  const domains = strings(raw.search_domain_filter);
  const includeDomains = domains.filter((d) => !d.startsWith('-')).map(domainOf);
  const excludeDomains = domains.filter((d) => d.startsWith('-')).map((d) => domainOf(d.slice(1)));

  return {
    ok: true,
    request: {
      model: stringField(raw.model) ?? '',
      stream: false,
      query,
      maxResults: max,
      ...(perPage !== undefined ? { maxCharacters: perPage * CHARS_PER_TOKEN } : {}),
      includeDomains,
      excludeDomains,
      ...(recency ? { recency: recency as Recency } : {}),
      ...dates,
      ...(country ? { country: country.toUpperCase() } : {}),
      ...(language ? { language } : {}),
      ...(topic ? { topic } : {}),
      params: {
        max_results: max,
        ...(recency ? { search_recency_filter: recency } : {}),
        ...(domains.length > 0 ? { domains: domains.length } : {}),
        ...(country ? { country: country.toUpperCase() } : {}),
        ...(language ? { language } : {}),
        ...(topic ? { topic } : {}),
      },
    },
  };
}

/** Where Tavily's country names differ from the English names of `Intl`. */
const TAVILY_COUNTRY: Readonly<Record<string, string>> = {
  BA: 'bosnia and herzegovina',
  CD: 'congo',
  CG: 'congo',
  CZ: 'czech republic',
  MM: 'myanmar',
  TR: 'turkey',
  TT: 'trinidad and tobago',
};
/** Countries Tavily refuses with a 400: the boost is dropped, the search still runs. */
const NOT_IN_TAVILY = new Set(
  (
    'AC AG AI AQ AS AW AX BL BM BQ BV CC CI CK CP CQ CW CX DG DM EA EH EU EZ FK FM FO GD GF GG GI ' +
    'GL GP GS GU GW GY HK HM IC IM IO JE KI KN KY LA LC MF MH MO MP MQ MS NC NF NR NU PF PM PN PR ' +
    'PS PW QO RE SB SC SH SJ SL SM SR ST SX SZ TA TC TF TK TL TO TP TV UM UN VA VC VG VI VU WF WS ' +
    'XA XB XK YT ZZ'
  ).split(' '),
);
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

function tavilyCountry(code: string): string | undefined {
  if (TAVILY_COUNTRY[code]) return TAVILY_COUNTRY[code];
  if (NOT_IN_TAVILY.has(code)) return undefined;
  const name = countryNames.of(code);
  return name && name !== code ? name.toLowerCase() : undefined;
}

const TAVILY_DEPTH: Readonly<Record<string, string>> = {
  search: 'basic',
  'search-fast': 'fast',
  'search-ultra-fast': 'ultra-fast',
  'search-advanced': 'advanced',
};

function tavilySearchBody(request: SearchRequest, depth: string): Record<string, unknown> {
  const country =
    request.country && (request.topic ?? 'general') === 'general'
      ? tavilyCountry(request.country)
      : undefined;
  return {
    query: request.query,
    search_depth: depth,
    max_results: request.maxResults,
    include_published_date: true,
    include_usage: true,
    ...(request.topic ? { topic: request.topic } : {}),
    // Its shortest window is a day.
    ...(request.recency
      ? { time_range: request.recency === 'hour' ? 'day' : request.recency }
      : {}),
    ...(request.after ? { start_date: request.after } : {}),
    ...(request.before ? { end_date: request.before } : {}),
    ...(request.includeDomains.length ? { include_domains: request.includeDomains } : {}),
    ...(request.excludeDomains.length ? { exclude_domains: request.excludeDomains } : {}),
    ...(country ? { country } : {}),
    ...(request.language ? { language: request.language, filter_by_language: true } : {}),
  };
}

/**
 * SearXNG has no domain, date or result-count parameters. Domains go in the
 * query, with the operators most engines know, and are enforced on the answer.
 */
function searxngForm(request: SearchRequest): string {
  const sites = request.includeDomains.map((d) => `site:${d}`);
  const query = [
    request.query,
    ...(sites.length > 1 ? [`(${sites.join(' OR ')})`] : sites),
    ...request.excludeDomains.map((d) => `-site:${d}`),
  ].join(' ');
  const language = request.language
    ? request.country
      ? `${request.language}-${request.country}`
      : request.language
    : undefined;
  return new URLSearchParams({
    q: query,
    format: 'json',
    ...(request.recency
      ? { time_range: request.recency === 'hour' ? 'day' : request.recency }
      : {}),
    ...(language ? { language } : {}),
    ...(request.topic === 'news' ? { categories: 'news' } : {}),
  }).toString();
}

interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  date: string | null;
  last_updated: null;
}

function onDomain(url: string, domains: readonly string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** The day of a provider date (ISO or RFC 1123), or null. */
function dayOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  if (iso) return iso;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
}

function searchResults(
  json: unknown,
  dateField: string,
  request: SearchRequest,
  enforce: boolean,
): SearchResult[] {
  const raw = (json as { results?: unknown } | null)?.results;
  const out: SearchResult[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!isPlainObject(item) || typeof item.url !== 'string') continue;
    const date = dayOf(item[dateField]);
    if (enforce) {
      const { includeDomains, excludeDomains, after, before } = request;
      if (includeDomains.length && !onDomain(item.url, includeDomains)) continue;
      if (excludeDomains.length && onDomain(item.url, excludeDomains)) continue;
      // An undated page can't be shown to be inside the window asked for.
      if (after && (!date || date < after)) continue;
      if (before && (!date || date > before)) continue;
    }
    const text = typeof item.content === 'string' ? item.content : '';
    out.push({
      title: typeof item.title === 'string' ? item.title : '',
      url: item.url,
      snippet: request.maxCharacters ? text.slice(0, request.maxCharacters) : text,
      date,
      last_updated: null,
    });
    if (out.length === request.maxResults) break;
  }
  return out;
}

function tavilyCredits(json: unknown): number | undefined {
  const credits = (json as { usage?: { credits?: unknown } } | null)?.usage?.credits;
  return typeof credits === 'number' && credits >= 0 ? credits : undefined;
}

function tavilyId(json: unknown): string | undefined {
  const id = (json as { request_id?: unknown } | null)?.request_id;
  return typeof id === 'string' ? id : undefined;
}

/** Names of the engines that gave SearXNG no answer (`[["brave", "timeout"], ...]`). */
function unresponsiveEngines(json: unknown): string[] {
  const raw = (json as { unresponsive_engines?: unknown } | null)?.unresponsive_engines;
  return (Array.isArray(raw) ? raw : []).flatMap((e) =>
    Array.isArray(e) && typeof e[0] === 'string'
      ? [typeof e[1] === 'string' ? `${e[0]} (${e[1]})` : e[0]]
      : [],
  );
}

export const searchService: ServiceDefinition<SearchRequest> = {
  kind: 'search',
  label: 'web search',
  defaultOutput: 'search',
  timeoutMs: 60_000,
  upstream(target, request) {
    if (target.endpointKey === 'tavily') {
      const depth = TAVILY_DEPTH[target.model];
      if (!depth) return null;
      return {
        url: `${target.base}/search`,
        body: JSON.stringify(tavilySearchBody(request, depth)),
        dialect: 'tavily',
      };
    }
    if (target.custom?.local_type === 'searxng') {
      return {
        url: `${target.base}/search`,
        body: searxngForm(request),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        dialect: 'searxng',
      };
    }
    return null;
  },
  read(json, { upstream, request }): ServiceOutcome {
    const tavily = upstream.dialect === 'tavily';
    const results = searchResults(
      json,
      tavily ? 'published_date' : 'publishedDate',
      request,
      !tavily,
    );
    if (!tavily && results.length === 0) {
      // No engine answered: that is an outage, not an empty result page.
      const down = unresponsiveEngines(json);
      if (down.length > 0) {
        return {
          failure: { status: 502, message: `SearXNG engines did not answer: ${down.join(', ')}.` },
        };
      }
    }
    const id = tavily ? tavilyId(json) : undefined;
    const credits = tavily ? tavilyCredits(json) : undefined;
    return {
      ...(id ? { upstreamId: id } : {}),
      ...(credits !== undefined ? { units: credits } : {}),
      description: `${results.length} result(s)`,
      clientBody: { object: 'search', ...(id ? { id } : {}), results },
    };
  },
  cost(ctx) {
    if (ctx.target.endpointKey !== 'tavily') return undefined;
    const credits = ctx.outcome.units ?? (ctx.target.model === 'search-advanced' ? 2 : 1);
    return round10(credits * TAVILY_USD_PER_CREDIT);
  },
};

/* ------------------------------------------------------------------ */
/* POST /v1/web/fetch                                                  */
/* ------------------------------------------------------------------ */

const FETCH_FORMATS = ['markdown', 'text'];
const MAX_FETCH_URLS = 20;

export interface WebFetchRequest extends ServiceRequest {
  urls: string[];
  format: string;
  query?: string;
  maxCharacters?: number;
}

function isWebUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function parseWebFetchRequest(raw: unknown): ServiceParseResult<WebFetchRequest> {
  const refuse = (message: string) => ({ ok: false as const, message });
  if (!isPlainObject(raw)) return refuse('The request body must be a JSON object.');
  const single = stringField(raw.url);
  const urls = single ? [single] : strings(raw.urls);
  if (urls.length === 0) return refuse('`url` (or `urls`, an array) is required.');
  if (urls.length > MAX_FETCH_URLS) return refuse(`\`urls\` takes at most ${MAX_FETCH_URLS}.`);
  const bad = urls.find((u) => !isWebUrl(u));
  if (bad) return refuse('Every URL must start with http:// or https://.');
  const format = stringField(raw.format) ?? 'markdown';
  if (!FETCH_FORMATS.includes(format)) {
    return refuse(`\`format\` must be one of: ${FETCH_FORMATS.join(', ')}.`);
  }
  const max = raw.max_characters;
  if (max !== undefined && (typeof max !== 'number' || !(max >= 1))) {
    return refuse('`max_characters` must be a positive number.');
  }
  const query = stringField(raw.query);
  return {
    ok: true,
    request: {
      model: stringField(raw.model) ?? '',
      stream: false,
      urls,
      format,
      ...(query ? { query } : {}),
      ...(max !== undefined ? { maxCharacters: max } : {}),
      params: { urls: urls.length, format, ...(query ? { query: true } : {}) },
    },
  };
}

const TAVILY_EXTRACT_DEPTH: Readonly<Record<string, string>> = {
  extract: 'basic',
  'extract-advanced': 'advanced',
};

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isPlainObject) : [];
}

/**
 * Page extraction, always done by the provider: Thinker never opens a
 * caller's URL itself.
 */
export const webFetchService: ServiceDefinition<WebFetchRequest> = {
  kind: 'web_fetch',
  label: 'web fetch',
  defaultOutput: 'web_fetch',
  timeoutMs: 90_000,
  upstream(target, request) {
    const depth = TAVILY_EXTRACT_DEPTH[target.model];
    if (target.endpointKey !== 'tavily' || !depth) return null;
    return {
      url: `${target.base}/extract`,
      body: JSON.stringify({
        urls: request.urls,
        extract_depth: depth,
        format: request.format,
        include_published_date: true,
        include_usage: true,
        ...(request.query ? { query: request.query } : {}),
      }),
      dialect: 'tavily',
    };
  },
  read(json, { request }): ServiceOutcome {
    const body = json as { results?: unknown; failed_results?: unknown } | null;
    const results = records(body?.results).map((r) => {
      const text = typeof r.raw_content === 'string' ? r.raw_content : '';
      return {
        url: typeof r.url === 'string' ? r.url : '',
        content: request.maxCharacters ? text.slice(0, request.maxCharacters) : text,
        date: dayOf(r.published_date),
      };
    });
    const failed = records(body?.failed_results).map((r) => ({
      url: typeof r.url === 'string' ? r.url : '',
      error: typeof r.error === 'string' ? r.error : 'The page could not be read.',
    }));
    if (results.length === 0) {
      const reason = failed[0] ? `: ${failed[0].error}` : '.';
      return { failure: { status: 502, message: `No page could be read${reason}` } };
    }
    const id = tavilyId(json);
    const credits = tavilyCredits(json);
    return {
      ...(id ? { upstreamId: id } : {}),
      ...(credits !== undefined ? { units: credits } : {}),
      description: `${results.length} page(s)`,
      clientBody: {
        object: 'web_fetch',
        ...(id ? { id } : {}),
        // One page: its fields also at the top, the shape OmniRoute answers.
        ...(request.urls.length === 1
          ? { url: results[0]!.url, content: results[0]!.content }
          : {}),
        results,
        failed_results: failed,
      },
    };
  },
  cost(ctx) {
    // Billed per five pages read; the answer says 0 until a block completes.
    const credits = ctx.outcome.units;
    return credits === undefined ? null : round10(credits * TAVILY_USD_PER_CREDIT);
  },
};
