import type { LookupAddress } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';
import { isCloudMetadataHostname, isCloudMetadataIp, isPrivateIp } from './url-validation';
import { outboundFetch } from '../outbound/outbound-proxy';

/**
 * Connection-time SSRF guard for requests to operator- or tenant-supplied URLs
 * (custom providers, user-chosen provider base URLs).
 *
 * `validatePublicUrl()` checks a URL before it is used, but `fetch` resolves the
 * hostname again on its own. A hostile resolver can answer a public address (or
 * fail) during validation and a cloud metadata address at connect time (DNS
 * rebinding). This module closes that gap: the dispatcher's `lookup` resolves
 * the name once, refuses the connection when ANY returned address is a cloud
 * metadata endpoint, and hands the socket only the addresses it validated, so
 * the address checked is the address connected to. A DNS failure fails the
 * request. Private and LAN addresses stay allowed by default: local models are
 * a feature. A destination registered by someone the private-URL policy did
 * not allow (THINKER_PROVIDER_PRIVATE_URLS, ADR 0006) passes
 * `allowPrivate: false`, and then private, LAN and loopback addresses are
 * refused at connect time too, so rebinding a public name onto the internal
 * network after registration gets nowhere.
 */

export interface SsrfFetchOptions {
  /** False: refuse private, LAN and loopback addresses as well. Default true. */
  allowPrivate?: boolean;
}

export class SsrfBlockedError extends Error {
  readonly code = 'ESSRFBLOCKED';

  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

function stripBrackets(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '');
}

function isLocalOnlyHostname(host: string): boolean {
  const lower = host.toLowerCase().replace(/\.$/, '');
  return (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower === 'host.docker.internal' ||
    lower === 'gateway.docker.internal' ||
    lower === 'host.containers.internal'
  );
}

/** Throws when the host is a metadata name or a metadata IP literal (or private, when refused). */
export function assertConnectableHost(hostname: string, opts: SsrfFetchOptions = {}): void {
  const host = stripBrackets(hostname);
  if (isCloudMetadataHostname(host)) {
    throw new SsrfBlockedError(`Refusing to connect to cloud metadata host ${host}`);
  }
  if (isIP(host) !== 0 && isCloudMetadataIp(host)) {
    throw new SsrfBlockedError(`Refusing to connect to cloud metadata address ${host}`);
  }
  if (opts.allowPrivate === false) {
    if (isLocalOnlyHostname(host)) {
      throw new SsrfBlockedError(`Refusing to connect to local host ${host}`);
    }
    if (isIP(host) !== 0 && isPrivateIp(host)) {
      throw new SsrfBlockedError(`Refusing to connect to private address ${host}`);
    }
  }
}

/**
 * Resolves a hostname and returns its addresses only when none of them is a
 * cloud metadata endpoint. One bad answer in a multi-address response blocks
 * the whole connection, so the socket cannot fall back onto it.
 */
export async function resolveConnectableAddresses(
  hostname: string,
  opts: SsrfFetchOptions = {},
): Promise<LookupAddress[]> {
  const host = stripBrackets(hostname);
  assertConnectableHost(host, opts);
  const family = isIP(host);
  if (family !== 0) return [{ address: host, family }];

  const addresses = await dnsLookup(host, { all: true, verbatim: true });
  if (addresses.length === 0) {
    throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  }
  for (const { address } of addresses) {
    if (isCloudMetadataIp(address)) {
      throw new SsrfBlockedError(
        `Refusing to connect: ${host} resolved to a cloud metadata address`,
      );
    }
    if (opts.allowPrivate === false && isPrivateIp(address)) {
      throw new SsrfBlockedError(
        `Refusing to connect: ${host} resolved to a private address, which this destination may not use`,
      );
    }
  }
  return addresses;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

function requestedFamily(options: unknown): 4 | 6 | 0 {
  const family = (options as { family?: unknown } | undefined)?.family;
  if (family === 4 || family === 'IPv4') return 4;
  if (family === 6 || family === 'IPv6') return 6;
  return 0;
}

function makeSsrfSafeLookup(opts: SsrfFetchOptions): LookupFunction {
  return (hostname, options, callback) => {
    const done = callback as unknown as LookupCallback;
    resolveConnectableAddresses(hostname, opts).then(
      (addresses) => {
        const family = requestedFamily(options);
        const matching = family ? addresses.filter((entry) => entry.family === family) : addresses;
        if (matching.length === 0) {
          const err = Object.assign(new Error(`getaddrinfo ENOTFOUND ${hostname}`), {
            code: 'ENOTFOUND',
          });
          done(err, '', 0);
          return;
        }
        if ((options as { all?: boolean } | undefined)?.all) {
          done(null, matching);
          return;
        }
        done(null, matching[0]!.address, matching[0]!.family);
      },
      (error: unknown) => done(error instanceof Error ? error : new Error(String(error)), '', 0),
    );
  };
}

/** `net.connect`-compatible lookup that only ever yields validated addresses. */
export const ssrfSafeLookup: LookupFunction = makeSsrfSafeLookup({});

/** `net.connect`-compatible lookup that refuses private, LAN, loopback and metadata addresses. */
export const publicOnlyLookup: LookupFunction = makeSsrfSafeLookup({ allowPrivate: false });

let dispatcher: Agent | undefined;
let publicOnlyDispatcher: Agent | undefined;

/** Shared keep-alive pool whose every connection goes through `ssrfSafeLookup`. */
export function getSsrfSafeDispatcher(opts: SsrfFetchOptions = {}): Agent {
  if (opts.allowPrivate === false) {
    publicOnlyDispatcher ??= new Agent({ connect: { lookup: publicOnlyLookup } });
    return publicOnlyDispatcher;
  }
  dispatcher ??= new Agent({ connect: { lookup: ssrfSafeLookup } });
  return dispatcher;
}

/**
 * Direct `fetch` for operator- or tenant-supplied URLs. Uses undici's own
 * `fetch` with the pinned dispatcher: Node's built-in `fetch` bundles a
 * different undici major whose dispatcher interface is not stable across Node
 * versions. Metadata literals and names are refused before any socket is
 * opened. Callers use {@link ssrfSafeFetch}, which also honors outbound proxies.
 */
export async function pinnedDirectFetch(
  url: string,
  init: RequestInit = {},
  opts: SsrfFetchOptions = {},
): Promise<Response> {
  assertConnectableHost(new URL(url).hostname, opts);
  const safeRedirect: 'error' | 'manual' = init.redirect === 'manual' ? 'manual' : 'error';
  const response = await undiciFetch(url, {
    ...(init as unknown as UndiciRequestInit),
    redirect: safeRedirect,
    dispatcher: getSsrfSafeDispatcher(opts),
  });
  // undici's Response is not the global `Response` class (`instanceof Response`
  // is false), but it implements the same interface: status, headers, body
  // stream, json()/text(). Callers only use that interface, never instanceof.
  return response as unknown as Response;
}

/**
 * `fetch` for operator- or tenant-supplied URLs. Goes out through the active
 * outbound proxy chain or the global proxy (common/outbound/outbound-proxy.ts);
 * direct connections are pinned to validated addresses. Redirects are refused by
 * default so a 3xx cannot pivot onto an internal or cloud-metadata address.
 */
export async function ssrfSafeFetch(
  url: string,
  init: RequestInit = {},
  opts: SsrfFetchOptions = {},
): Promise<Response> {
  assertConnectableHost(new URL(url).hostname, opts);
  const safeRedirect: 'error' | 'manual' = init.redirect === 'manual' ? 'manual' : 'error';
  const safeInit: RequestInit = { ...init, redirect: safeRedirect };
  return outboundFetch(url, safeInit, {
    pinDestination: true,
    ...(opts.allowPrivate === false ? { allowPrivateDestination: false } : {}),
  });
}
