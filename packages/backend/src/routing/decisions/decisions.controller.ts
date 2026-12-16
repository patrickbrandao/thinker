import { Controller, Get, Post, Req, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { EgressAffinityInterceptor } from '../../proxy-servers/egress-affinity.interceptor';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { ProxyRateLimitGuard } from '../proxy/proxy-rate-limiter';
import type { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';
import type { SystemOneRequestWithParts } from '../../common/middleware/systemone-body.middleware';
import { classifyCaller } from '../proxy/caller-classifier';
import { DecisionHttpError, formatDecisionErrorResponse } from './decision-error-mapper';
import { parseSystemOneRequest } from './decision-dialects/systemone.codec';
import { parseOpenAiDecisionsRequest } from './decision-dialects/openai-decisions.codec';
import { parseVercelEvaluateRequest } from './decision-dialects/vercel-evaluate.codec';
import { DecisionProxyService } from './decision-proxy.service';
import type { DecisionIngressDialect } from './decision-ir.types';

type AuthenticatedDecisionRequest = SystemOneRequestWithParts & {
  ingestionContext: IngestionContext;
};

/**
 * First-class decision endpoints:
 * - `POST /v1/systemone` & `POST /typesafe/v1/systemone` (TypeSafe System One drop-in)
 * - `GET /typesafe/v1/models` & `GET /v1/systemone/models` (decision models catalog)
 * - `POST /v1/decisions` (OpenAI Decisions)
 * - `POST /v1/evaluate` (Vercel AI Gateway Evaluate)
 */
@Controller()
@Public()
@SkipThrottle()
@UseGuards(AgentKeyAuthGuard, ProxyRateLimitGuard)
@UseInterceptors(EgressAffinityInterceptor)
export class DecisionsController {
  constructor(private readonly decisionProxy: DecisionProxyService) {}

  @Post('v1/systemone')
  async systemOne(@Req() req: AuthenticatedDecisionRequest, @Res() res: Response): Promise<void> {
    await this.handleDecision(req, res, 'systemone');
  }

  @Post('typesafe/v1/systemone')
  async typesafeSystemOne(
    @Req() req: AuthenticatedDecisionRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.handleDecision(req, res, 'systemone');
  }

  /** `GET /v1/systemone/models`: the decision models this key can call. */
  @Get('v1/systemone/models')
  async systemOneModels(
    @Req() req: AuthenticatedDecisionRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.typesafeModels(req, res);
  }

  @Get('typesafe/v1/models')
  async typesafeModels(
    @Req() req: AuthenticatedDecisionRequest,
    @Res() res: Response,
  ): Promise<void> {
    const requestId = req.systemOneRequestId ?? randomUUID();
    res.setHeader('x-typesafe-request-id', requestId);
    const { tenantId, agentId } = req.ingestionContext;
    const payload = await this.decisionProxy.listTypeSafeModels(tenantId, agentId);
    res.status(200).json(payload);
  }

  @Post('v1/decisions')
  async openaiDecisions(
    @Req() req: AuthenticatedDecisionRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.handleDecision(req, res, 'openai_decisions');
  }

  @Post('v1/evaluate')
  async vercelEvaluate(
    @Req() req: AuthenticatedDecisionRequest,
    @Res() res: Response,
  ): Promise<void> {
    await this.handleDecision(req, res, 'vercel_evaluate');
  }

  private async handleDecision(
    req: AuthenticatedDecisionRequest,
    res: Response,
    dialect: DecisionIngressDialect,
  ): Promise<void> {
    const requestId = req.systemOneRequestId ?? randomUUID();
    res.setHeader('x-typesafe-request-id', requestId);

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    req.on('close', onClose);

    try {
      const ir =
        dialect === 'openai_decisions'
          ? parseOpenAiDecisionsRequest(req.body, req.headers)
          : dialect === 'vercel_evaluate'
            ? parseVercelEvaluateRequest(req.body, req.headers)
            : parseSystemOneRequest(req.body, req.headers, req.systemOneMultipartParts ?? []);

      const { tenantId, agentId, agentName, userId } = req.ingestionContext;
      const callerAttribution = classifyCaller(req.headers);

      const result = await this.decisionProxy.execute({
        requestId,
        tenantId,
        agentId,
        agentName,
        userId,
        ir,
        callerAttribution,
        signal: abortController.signal,
      });

      for (const [k, v] of Object.entries(result.headers)) {
        res.setHeader(k, v);
      }
      if (!res.writableEnded) {
        res.status(result.status).json(result.body);
      }
    } catch (err) {
      const httpErr =
        err instanceof DecisionHttpError
          ? err
          : new DecisionHttpError({
              status: 500,
              detail: (err as Error)?.message ?? 'Internal server error',
              code: 'M500',
            });
      const formatted = formatDecisionErrorResponse(dialect, httpErr);
      for (const [k, v] of Object.entries(formatted.headers)) {
        res.setHeader(k, v);
      }
      if (!res.writableEnded) {
        res.status(formatted.status).json(formatted.body);
      }
    } finally {
      req.removeListener('close', onClose);
    }
  }
}
