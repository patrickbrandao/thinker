import type * as express from 'express';
import { proxyPreAuth } from '../../common/middleware/body-parser-limits';
import { matchBedrock } from './bedrock';
import { matchCohere } from './cohere';
import { matchElevenLabs } from './elevenlabs';
import { matchGemini } from './gemini';
import { matchMistral } from './mistral';
import { matchLmStudio, matchOllama } from './ollama';
import {
  isRecord,
  UnsupportedRequest,
  type Json,
  type ModelListing,
  type ProtocolCall,
  type ProtocolMatcher,
  type ProtocolRequest,
} from './protocol';
import { ResponseTranslator } from './response-translator';
import { matchVertex } from './vertex';

const MATCHERS: readonly ProtocolMatcher[] = [
  matchGemini,
  matchVertex,
  matchOllama,
  matchLmStudio,
  matchCohere,
  matchElevenLabs,
  matchMistral,
  matchBedrock,
];

/**
 * A base URL per client (`/gemini`, `/anthropic`...), for tools that want one
 * address per vendor. `/openai` already is an Azure alias (proxy-path-aliases).
 */
const CLIENT_PREFIX =
  /^\/(anthropic|bedrock|cohere|elevenlabs|gemini|lmstudio|mistral|ollama|vertex)(\/.*)$/;

/** Paths where Google clients put the key in the query string. */
const GOOGLE_PATH =
  /^\/(?:(?:gemini|vertex)\/|v1beta1?\/|v1alpha\/|v1\/(?:models\/.+:|projects\/|publishers\/))/;

const CALL = Symbol('thinker.protocolCall');
interface Translated {
  call: ProtocolCall;
  translator: ResponseTranslator;
}
type WithCall = { [CALL]?: Translated };

export function resolveProtocol(
  req: Pick<ProtocolRequest, 'method' | 'pathname' | 'headers'> & { query?: URLSearchParams },
): { call: ProtocolCall | null; pathname: string } {
  const prefixed = CLIENT_PREFIX.exec(req.pathname);
  const pathname = prefixed ? prefixed[2]! : req.pathname;
  const request: ProtocolRequest = {
    method: req.method,
    pathname,
    query: req.query ?? new URLSearchParams(),
    headers: req.headers,
    client: prefixed ? prefixed[1]! : null,
  };
  for (const match of MATCHERS) {
    const call = match(request);
    if (call) return { call, pathname };
  }
  // A prefix reaches the proxy routes only, never the dashboard's under `/api`.
  const proxied = pathname.startsWith('/v1/') || pathname === '/v2/rerank';
  return { call: null, pathname: proxied ? pathname : req.pathname };
}

/**
 * Moves a `?key=` credential into a header and erases it from both URLs, so it
 * reaches neither the logs nor the recorded request. A key next to a header
 * one is kept apart, for the guard to refuse two that differ.
 */
function takeQueryKey(req: express.Request): void {
  const [path, search] = splitUrl(req.originalUrl);
  if (!search || !GOOGLE_PATH.test(path)) return;
  const params = new URLSearchParams(search);
  const key = params.get('key');
  if (key === null) return;
  params.delete('key');
  const rest = params.toString();
  req.url = req.originalUrl = rest ? `${path}?${rest}` : path;
  if (!key) return;
  const slot = req.headers['x-goog-api-key'] === undefined ? 'x-goog-api-key' : 'x-api-key';
  req.headers[slot] ??= key;
}

function splitUrl(url: string): [string, string] {
  const q = url.indexOf('?');
  return q < 0 ? [url, ''] : [url.slice(0, q), url.slice(q + 1)];
}

/**
 * Recognizes the foreign routes and turns each into its `/v1` route. Mount
 * before anything that logs, authenticates or reads a body: from here on the
 * request is one of that route, with its checks, limits and parsers.
 */
export function createProtocolRouteMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    takeQueryKey(req);
    const [path, search] = splitUrl(req.url);
    const { call, pathname } = resolveProtocol({
      method: req.method,
      pathname: path,
      query: new URLSearchParams(search),
      headers: req.headers,
    });
    if (call) {
      req.url = call.path;
      // A client that merely accepts SSE still gets errors with their real status.
      req.headers.accept = 'application/json';
      // Several of these clients (curl on Ollama) send JSON without saying so.
      if (req.method === 'POST' && !call.form) req.headers['content-type'] = 'application/json';
      (req as WithCall)[CALL] = { call, translator: new ResponseTranslator(res, call) };
    } else if (pathname !== path) {
      req.url = search ? `${pathname}?${search}` : pathname;
    }
    next();
  };
}

/** Translates the parsed body. Mount after the `/v1` body parsers. */
export function createProtocolRequestMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    const translated = (req as WithCall)[CALL];
    if (!translated) {
      next();
      return;
    }
    const { call, translator } = translated;
    const refused = proxyPreAuth(req)?.ok === false;
    if (call.prepare && !refused) {
      try {
        const body: unknown = call.form ? {} : req.body;
        if (!isRecord(body)) throw new UnsupportedRequest('The body must be a JSON object.');
        const prepared = call.prepare(body, req.headers);
        translator.prepared = prepared;
        if (prepared.reply !== undefined) {
          res.json(prepared.reply);
          return;
        }
        if (prepared.path) req.url = prepared.path;
        if (prepared.body) req.body = prepared.body;
        Object.assign(req.headers, prepared.headers);
      } catch (err) {
        if (!(err instanceof UnsupportedRequest)) {
          next(err);
          return;
        }
        res.status(err.status).json({ error: { message: err.message } });
        return;
      }
    }
    // Ollama asks about a model with a POST.
    if (call.path === '/v1/models') req.method = 'GET';
    next();
  };
}

/** How `GET /v1/models` answers a client that asked in its own protocol, if one did. */
export function nativeModelListing(req: object): ModelListing | undefined {
  return (req as WithCall)[CALL]?.call.listing;
}

/** Multipart fields under the names the route reads (their parser runs inside it). */
export function nativeFormFields(req: object, fields: Json): Json {
  return (req as WithCall)[CALL]?.call.form?.(fields) ?? fields;
}
