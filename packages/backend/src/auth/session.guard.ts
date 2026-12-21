import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { createHash } from 'crypto';
import { auth } from './auth.instance';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { TenantCacheService } from '../common/services/tenant-cache.service';
import { RequestWithTenantContext } from '../common/decorators/tenant-context.decorator';

/** Dashboard header that picks the active organization (ADR 0006). */
export const ORGANIZATION_HEADER = 'x-thinker-organization';
/** Query twin of the header, for EventSource routes (ORGANIZATION_QUERY_ROUTES). */
export const ORGANIZATION_QUERY = 'organization';
const ORGANIZATION_QUERY_ROUTES = [
  /^\/api\/v1\/events$/,
  /^\/api\/v1\/sessions\/[^/]+\/live$/,
  // The Requests log's CSV download is a plain link, so it cannot send headers either.
  /^\/api\/v1\/messages\/export$/,
];

/**
 * While an account still has its temporary password, only these session
 * routes answer; everything else is a 403 the dashboard turns into the
 * change-password screen.
 */
const PASSWORD_CHANGE_ALLOWED = [/^\/api\/v1\/me\/?$/, /^\/api\/v1\/me\/password\/?$/];
const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function normalizeHttpOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function buildSessionTrustedOrigins(env: NodeJS.ProcessEnv): {
  origins: Set<string>;
  hasPublicUrl: boolean;
} {
  const origins = new Set<string>();
  const add = (value: string | undefined) => {
    const normalized = normalizeHttpOrigin(value);
    if (normalized) origins.add(normalized);
  };

  const publicOrigin = normalizeHttpOrigin(env['BETTER_AUTH_URL']);
  if (publicOrigin) origins.add(publicOrigin);
  add(env['CORS_ORIGIN']);

  const extra = env['THINKER_CORS_ORIGINS'];
  if (extra) {
    for (const entry of extra.split(',')) add(entry);
  }

  if (env['NODE_ENV'] !== 'production') {
    const port = env['PORT'] || '2099';
    add('http://localhost:3000');
    add('http://127.0.0.1:3000');
    add(`http://localhost:${port}`);
    add(`http://127.0.0.1:${port}`);
    if (env['FRONTEND_PORT']) {
      add(`http://localhost:${env['FRONTEND_PORT']}`);
      add(`http://127.0.0.1:${env['FRONTEND_PORT']}`);
    }
  }

  return { origins, hasPublicUrl: publicOrigin !== null };
}

/**
 * Defense-in-depth CSRF check for cookie-authenticated mutations: SameSite=Lax
 * does not block sibling-subdomain POSTs, so verify Origin (and Sec-Fetch-Site
 * / Referer when Origin is absent) against the instance's trusted origins.
 */
export function assertTrustedSessionOrigin(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const method = (request.method ?? 'GET').toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) return;

  const { origins, hasPublicUrl } = buildSessionTrustedOrigins(env);
  const hostHeader =
    typeof request.headers['host'] === 'string'
      ? request.headers['host'].trim().toLowerCase()
      : null;

  const isTrusted = (candidate: string): boolean => {
    const normalized = normalizeHttpOrigin(candidate);
    if (!normalized) return false;
    if (origins.has(normalized)) return true;
    if (!hasPublicUrl && hostHeader) {
      try {
        return new URL(normalized).host.toLowerCase() === hostHeader;
      } catch {
        return false;
      }
    }
    return false;
  };

  const originHeader = request.headers['origin'];
  if (typeof originHeader === 'string' && originHeader.trim().length > 0) {
    if (!isTrusted(originHeader)) {
      throw new ForbiddenException({
        message: 'Cross-origin session mutation rejected.',
        code: 'csrf_origin_mismatch',
      });
    }
    return;
  }

  const secFetchSite = request.headers['sec-fetch-site'];
  if (typeof secFetchSite === 'string' && secFetchSite.trim().length > 0) {
    const site = secFetchSite.trim().toLowerCase();
    if (site !== 'same-origin' && site !== 'none') {
      throw new ForbiddenException({
        message: 'Cross-origin session mutation rejected.',
        code: 'csrf_origin_mismatch',
      });
    }
  }

  const refererHeader = request.headers['referer'];
  if (typeof refererHeader === 'string' && refererHeader.trim().length > 0) {
    if (!isTrusted(refererHeader)) {
      throw new ForbiddenException({
        message: 'Cross-origin session mutation rejected.',
        code: 'csrf_origin_mismatch',
      });
    }
  }
}

interface CachedSession {
  user: unknown;
  session: unknown;
  expiresAt: number;
}

@Injectable()
export class SessionGuard implements CanActivate, OnModuleDestroy {
  private readonly logger = new Logger(SessionGuard.name);
  private readonly cache = new Map<string, CachedSession>();
  private readonly CACHE_TTL_MS = 60_000;
  private readonly MAX_CACHE_SIZE = 5_000;
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(
    private readonly reflector: Reflector,
    private readonly tenantCache: TenantCacheService,
  ) {
    this.cleanupTimer = setInterval(() => this.evictExpired(), 60_000);
    if (typeof this.cleanupTimer === 'object' && 'unref' in this.cleanupTimer) {
      this.cleanupTimer.unref();
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.cleanupTimer);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();

    // Let API-key authenticated requests be handled by ApiKeyGuard
    if (request.headers['x-api-key']) return true;

    // In the self-hosted version without Better Auth, skip session lookup
    if (!auth) return true;

    const cookieHeader = request.headers['cookie'];
    const cacheKey =
      typeof cookieHeader === 'string' && cookieHeader.length > 0
        ? this.hashCookie(cookieHeader)
        : null;

    if (cacheKey) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        // LRU touch — re-insert to move to tail of insertion order
        this.cache.delete(cacheKey);
        this.cache.set(cacheKey, cached);
        (request as Request & { user: unknown }).user = cached.user;
        (request as Request & { session: unknown }).session = cached.session;
        (request as Request & { authMethod: string }).authMethod = 'session';
        assertTrustedSessionOrigin(request);
        await this.attachTenantContext(request, cached.user);
        return true;
      }
    }

    let session: { user: unknown; session: unknown } | null = null;
    try {
      session = await auth.api.getSession({
        headers: fromNodeHeaders(request.headers),
      });
    } catch (err) {
      this.logger.warn(`Session lookup failed: ${(err as Error).message}`);
    }

    if (session) {
      (request as Request & { user: unknown }).user = session.user;
      (request as Request & { session: unknown }).session = session.session;
      (request as Request & { authMethod: string }).authMethod = 'session';
      if (cacheKey) this.storeInCache(cacheKey, session.user, session.session);
      assertTrustedSessionOrigin(request);
      await this.attachTenantContext(request, session.user);
      return true;
    }

    // Always pass — let ApiKeyGuard handle unauthenticated requests
    return true;
  }

  /**
   * Resolve the user's tenant once at the auth boundary so controllers can
   * scope by tenantId without ever touching the user id. Resolution is
   * cached (TtlFifoCache) so this adds no per-request DB cost in steady state.
   */
  private async attachTenantContext(request: Request, user: unknown): Promise<void> {
    const userId = (user as { id?: unknown } | null)?.id;
    if (typeof userId !== 'string' || userId.length === 0) return;
    const header = request.headers[ORGANIZATION_HEADER];
    const fromQuery = this.organizationQuery(request);
    const requested = typeof header === 'string' && header.trim() ? header.trim() : fromQuery;
    try {
      const access = await this.tenantCache.resolveAccess(userId, requested);
      (request as RequestWithTenantContext).tenantContext = { userId, ...access };
      if (access.mustChangePassword && !this.isPasswordChangeRoute(request)) {
        throw new ForbiddenException({
          message: 'Change your temporary password before continuing.',
          code: 'password_change_required',
        });
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // Fail soft: a transient resolution failure (e.g. DB hiccup) must not
      // crash every authenticated request — especially the cached-session
      // fast path, which never touched the DB before tenant scoping. A null
      // tenant means read endpoints return empty and mutations 404.
      this.logger.warn(`Tenant resolution failed for session user: ${(err as Error).message}`);
      // Least privilege until resolution works again.
      (request as RequestWithTenantContext).tenantContext = {
        tenantId: null,
        userId,
        role: 'viewer',
      };
    }
  }

  /**
   * `?organization=<id>` stands in for the header on the routes an
   * `EventSource` or download link opens (they cannot send headers): dashboard
   * events, live session feeds, and CSV export. It goes through the same
   * membership check as the header.
   */
  private organizationQuery(request: Request): string | null {
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0] ?? '';
    if (!ORGANIZATION_QUERY_ROUTES.some((re) => re.test(path))) return null;
    const value = (request.query as Record<string, unknown> | undefined)?.[ORGANIZATION_QUERY];
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  private isPasswordChangeRoute(request: Request): boolean {
    const path = (request.originalUrl ?? request.url ?? '').split('?')[0] ?? '';
    return PASSWORD_CHANGE_ALLOWED.some((re) => re.test(path));
  }

  invalidateCache(cookieHeader?: string): void {
    if (cookieHeader) {
      this.cache.delete(this.hashCookie(cookieHeader));
      return;
    }
    this.cache.clear();
  }

  private hashCookie(cookieHeader: string): string {
    return createHash('sha256').update(cookieHeader).digest('hex');
  }

  private storeInCache(key: string, user: unknown, session: unknown): void {
    this.evictExpired();
    while (this.cache.size >= this.MAX_CACHE_SIZE) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey === undefined) break;
      this.cache.delete(firstKey);
    }
    this.cache.set(key, {
      user,
      session,
      expiresAt: Date.now() + this.CACHE_TTL_MS,
    });
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
  }
}
