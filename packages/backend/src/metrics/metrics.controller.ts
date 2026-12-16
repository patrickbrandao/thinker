import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { Public } from '../common/decorators/public.decorator';
import { auth } from '../auth/auth.instance';
import { ApiKeyAuthService } from '../common/services/api-key-auth.service';
import { TenantCacheService } from '../common/services/tenant-cache.service';
import { MetricsService } from './metrics.service';

export function isMetricsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const token = env['THINKER_METRICS_TOKEN']?.trim();
  if (token && token.length > 0) return true;
  return env['THINKER_METRICS_ENABLED']?.trim().toLowerCase() === 'true';
}

function tokensEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Optional local Prometheus scrape endpoint (`GET /metrics`).
 *
 * Disabled by default (answers 404). Enabled when `THINKER_METRICS_ENABLED=true`
 * or when `THINKER_METRICS_TOKEN` is set. Performs its own strict authorization
 * so Prometheus scrapers can present `Authorization: Bearer <THINKER_METRICS_TOKEN>`
 * while instance administrators can also inspect it via session cookie or
 * management API key / root token.
 */
@Public()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly apiKeyAuth: ApiKeyAuthService,
    private readonly tenantCache: TenantCacheService,
  ) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async getMetrics(@Req() req: Request): Promise<string> {
    if (!isMetricsEnabled()) {
      throw new NotFoundException('Metrics endpoint is disabled');
    }

    await this.assertAuthorized(req);
    return this.metrics.renderPrometheus();
  }

  private async assertAuthorized(req: Request): Promise<void> {
    // 1. Dedicated scrape bearer token (when configured).
    const configuredToken = process.env['THINKER_METRICS_TOKEN']?.trim();
    const authHeader = req.headers['authorization'];
    if (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader)) {
      const provided = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (configuredToken && provided.length > 0 && tokensEqual(provided, configuredToken)) {
        return;
      }
      throw new UnauthorizedException('Invalid metrics token');
    }

    // 2. Management API key / CLI PAT / root token (must be instance admin).
    const apiKey = req.headers['x-api-key'];
    if (typeof apiKey === 'string' && apiKey.trim().length > 0) {
      const mgmt = await this.apiKeyAuth.authenticate(apiKey, null);
      if (!mgmt) {
        throw new UnauthorizedException('Invalid API key');
      }
      if (!mgmt.ctx.isInstanceAdmin) {
        throw new ForbiddenException('Instance administrator access required');
      }
      return;
    }

    // 3. Dashboard session cookie (must be instance admin).
    const cookieHeader = req.headers['cookie'];
    if (auth && typeof cookieHeader === 'string' && cookieHeader.length > 0) {
      let session: { user?: { id?: unknown } } | null = null;
      try {
        session = (await auth.api.getSession({
          headers: fromNodeHeaders(req.headers),
        })) as { user?: { id?: unknown } } | null;
      } catch {
        session = null;
      }
      const userId = session?.user?.id;
      if (typeof userId === 'string' && userId.length > 0) {
        const access = await this.tenantCache.resolveAccess(userId, null);
        if (!access.isInstanceAdmin) {
          throw new ForbiddenException('Instance administrator access required');
        }
        return;
      }
    }

    throw new UnauthorizedException('Authentication required for /metrics');
  }
}
