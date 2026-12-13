import { All, Controller, Req, Res, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response as ExpressResponse } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import type { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';
import { EgressAffinityInterceptor } from '../../proxy-servers/egress-affinity.interceptor';
import { classifyCaller } from '../proxy/caller-classifier';
import { ProxyExceptionFilter } from '../proxy/proxy-exception.filter';
import { ProxyRateLimiter } from '../proxy/proxy-rate-limiter';
import { parsePassthroughUrl, PassthroughRefusal } from './passthrough-request';
import { PassthroughService } from './passthrough.service';

/** Long enough for a big upload or a slow batch of images. */
const PASSTHROUGH_TIMEOUT_MS = 600_000;
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

@Controller('passthrough')
@Public()
@UseGuards(AgentKeyAuthGuard)
@UseInterceptors(EgressAffinityInterceptor)
@UseFilters(ProxyExceptionFilter)
@SkipThrottle()
export class PassthroughController {
  constructor(
    private readonly passthrough: PassthroughService,
    private readonly rateLimiter: ProxyRateLimiter,
  ) {}

  @All('*path')
  async forward(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    const refuse = (status: number, message: string) =>
      void res
        .status(status)
        .json({ error: { message, type: 'invalid_request_error', code: null } });
    if (!METHODS.has(req.method)) return refuse(405, 'Method not allowed.');
    let target;
    try {
      target = parsePassthroughUrl(req.originalUrl);
    } catch (err) {
      if (err instanceof PassthroughRefusal) return refuse(err.status, err.message);
      throw err;
    }

    const { tenantId, agentId, agentName, userId } = req.ingestionContext;
    this.rateLimiter.checkLimit(tenantId);
    this.rateLimiter.checkIpLimit(req.ip ?? '');
    this.rateLimiter.acquireSlot(tenantId);
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) controller.abort();
    };
    res.once('close', onClose);
    const timer = setTimeout(() => controller.abort(), PASSTHROUGH_TIMEOUT_MS);
    timer.unref?.();
    try {
      await this.passthrough.execute(
        {
          tenantId,
          agentId,
          agentName,
          userId: userId ?? null,
          callerAttribution: classifyCaller(req.headers),
          target,
          signal: controller.signal,
        },
        req,
        res,
      );
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      this.rateLimiter.releaseSlot(tenantId);
    }
  }
}
