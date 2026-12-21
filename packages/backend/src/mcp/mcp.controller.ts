import { Controller, Delete, Get, Optional, Post, Req, Res, Logger } from '@nestjs/common';
import { createMcpProtectedRequestHandler } from '@better-auth/mcp';
import { createDpopReplayStore } from 'better-auth/oauth2';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { fromNodeHeaders } from 'better-auth/node';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { DataSource, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { auth, authIssuer, mcpResource, MCP_READ_SCOPE } from '../auth/auth.instance';
import { Public } from '../common/decorators/public.decorator';
import { TenantCacheService } from '../common/services/tenant-cache.service';
import { AgentListCacheService } from '../common/services/agent-list-cache.service';
import { IngestEventBusService } from '../common/services/ingest-event-bus.service';
import { AgentRecordingConfigService } from '../common/services/agent-recording-config.service';
import { TimeseriesQueriesService } from '../analytics/services/timeseries-queries.service';
import { AgentLifecycleService } from '../analytics/services/agent-lifecycle.service';
import { MessagesQueryService } from '../analytics/services/messages-query.service';
import { ApiKeyGeneratorService } from '../otlp/services/api-key.service';
import { ProviderService } from '../routing/routing-core/provider.service';
import { TierService } from '../routing/routing-core/tier.service';
import { ResolveAgentService } from '../routing/routing-core/resolve-agent.service';
import { CustomProviderService } from '../routing/custom-provider/custom-provider.service';
import { ModelDiscoveryService } from '../model-discovery/model-discovery.service';
import { PricingSyncService } from '../database/pricing-sync.service';
import { ModelPricesService } from '../model-prices/model-prices.service';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { AgentEnabledProvider } from '../entities/agent-enabled-provider.entity';
import { Agent } from '../entities/agent.entity';
import { resolveMcpOperator, McpOperator, MCP_WRITE_SCOPE } from './mcp-auth';
import { ApiKeyAuthService, ADMIN_KEY_PREFIX } from '../common/services/api-key-auth.service';
import { logManagementRequest } from '../common/guards/api-key.guard';
import { SystemEventsService } from '../common/services/system-events.service';
import { TriggerSignalService } from '../common/services/trigger-signal.service';
import { clientIpInfo, clientIpLogFields } from '../common/utils/client-ip';
import { redactQuery } from '../common/utils/redact-query';
import { ROOT_TOKEN_PREFIX } from '../common/utils/root-token';
import { buildMcpServer } from './mcp-server.factory';
import { McpToolDeps } from './tool-deps';
import { RouteModelParamsService } from '../routing/model-params/route-model-params.service';
import { VirtualModelService } from '../routing/virtual-models/virtual-model.service';
import { GlobalVirtualModelService } from '../routing/virtual-models/global-virtual-model.service';

/**
 * The remote MCP endpoint.
 *
 * `@Public()` bypasses the session/API-key guards because MCP carries its own
 * credential: an OAuth 2.1 bearer token minted by the Better Auth MCP plugin.
 * The protected-request handler below verifies that credential — the route is not open.
 *
 * A missing or dead token answers 401 with `WWW-Authenticate`
 * `resource_metadata=…`, which is how an MCP client discovers it must run the
 * OAuth flow at all.
 *
 * The transport is stateless: a fresh server per POST, closed when the request
 * ends. Nothing is kept between calls, so no session affinity is needed.
 */
@Controller('api/v1/mcp')
export class McpController {
  private readonly logger = new Logger(McpController.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly tenantCache: TenantCacheService,
    private readonly agentListCache: AgentListCacheService,
    private readonly eventBus: IngestEventBusService,
    private readonly recording: AgentRecordingConfigService,
    private readonly timeseries: TimeseriesQueriesService,
    private readonly lifecycle: AgentLifecycleService,
    private readonly apiKeys: ApiKeyGeneratorService,
    private readonly messages: MessagesQueryService,
    private readonly providers: ProviderService,
    private readonly tiers: TierService,
    private readonly resolveAgentService: ResolveAgentService,
    private readonly virtualModels: VirtualModelService,
    private readonly globalVirtualModels: GlobalVirtualModelService,
    private readonly customProviders: CustomProviderService,
    private readonly routeModelParams: RouteModelParamsService,
    private readonly modelDiscovery: ModelDiscoveryService,
    private readonly pricingSync: PricingSyncService,
    private readonly modelPrices: ModelPricesService,
    @InjectRepository(TenantProvider)
    private readonly tenantProviderRepo: Repository<TenantProvider>,
    @InjectRepository(AgentEnabledProvider)
    private readonly agentEnabledProviderRepo: Repository<AgentEnabledProvider>,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
    private readonly keyAuth: ApiKeyAuthService,
    @Optional()
    private readonly systemEvents?: SystemEventsService,
    @Optional()
    private readonly triggerSignals?: TriggerSignalService,
  ) {}

  private readonly auditLogger = new Logger('ManagementAudit');

  /**
   * A Thinker API key (or CLI/root token) instead of an OAuth token: sent in
   * `X-API-Key`, or as `Authorization: Bearer thk_adm_…|thk_pat_…|thk_root_v1…`.
   * Returns null when the request carries no such credential.
   */
  private managementCredential(req: Request): string | null {
    const header = req.headers['x-api-key'];
    if (typeof header === 'string' && header) return header;
    const authz = req.headers.authorization;
    if (typeof authz !== 'string') return null;
    const match = /^Bearer\s+(\S+)$/i.exec(authz);
    const token = match?.[1];
    if (!token) return null;
    return token.startsWith(ADMIN_KEY_PREFIX) ||
      token.startsWith('thk_pat_') ||
      token.startsWith(ROOT_TOKEN_PREFIX)
      ? token
      : null;
  }

  private async operatorFromKey(
    req: Request,
    res: Response,
    raw: string,
  ): Promise<McpOperator | null> {
    const org = req.headers['x-thinker-organization'];
    try {
      const auth = await this.keyAuth.authenticate(
        raw,
        typeof org === 'string' && org ? org : null,
      );
      if (!auth || !auth.ctx.tenantId || !auth.ctx.userId) return null;
      logManagementRequest(this.auditLogger, req, res, auth, 'MCP');
      const ua = req.headers['user-agent'];
      return {
        userId: auth.ctx.userId,
        tenantId: auth.ctx.tenantId,
        scopes: new Set([MCP_READ_SCOPE, MCP_WRITE_SCOPE]),
        role: auth.ctx.role ?? 'viewer',
        actorIp: clientIpInfo(req).clientIp,
        actorUserAgent: typeof ua === 'string' ? ua : null,
        credential: auth.kind,
        keyId: auth.keyId,
        keyName: auth.keyName,
      };
    } catch (err) {
      this.logger.warn(`MCP API key rejected: ${err instanceof Error ? err.message : err}`);
      return null;
    }
  }

  private deps(): McpToolDeps {
    return {
      dataSource: this.dataSource,
      tenantCache: this.tenantCache,
      agentListCache: this.agentListCache,
      eventBus: this.eventBus,
      recording: this.recording,
      timeseries: this.timeseries,
      lifecycle: this.lifecycle,
      apiKeys: this.apiKeys,
      messages: this.messages,
      providers: this.providers,
      tiers: this.tiers,
      resolveAgent: this.resolveAgentService,
      virtualModels: this.virtualModels,
      globalVirtualModels: this.globalVirtualModels,
      customProviders: this.customProviders,
      routeModelParams: this.routeModelParams,
      modelDiscovery: this.modelDiscovery,
      pricingSync: this.pricingSync,
      modelPrices: this.modelPrices,
      tenantProviderRepo: this.tenantProviderRepo,
      agentEnabledProviderRepo: this.agentEnabledProviderRepo,
      agentRepo: this.agentRepo,
      systemEvents: this.systemEvents,
      triggerSignals: this.triggerSignals,
    };
  }

  /**
   * Streamable HTTP clients open a GET for the optional server-push stream
   * right after `initialize`, and send DELETE to end a session. This transport
   * is stateless JSON-only and offers neither, and the spec says such a server
   * MUST answer 405 — the JSON 404 the `/api/` prefix otherwise produces reads
   * to clients as a broken endpoint and is logged on every connect.
   */
  @Get()
  @Public()
  async rejectGet(@Res() res: Response): Promise<void> {
    await sendWebResponse(methodNotAllowedResponse(), res, this.logger);
  }

  @Delete()
  @Public()
  async rejectDelete(@Res() res: Response): Promise<void> {
    await sendWebResponse(methodNotAllowedResponse(), res, this.logger);
  }

  @Post()
  @Public()
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const deps = this.deps();
    const resource = mcpResource;
    const issuer = authIssuer;
    const rawKey = this.managementCredential(req);
    if (rawKey) {
      try {
        const operator = await this.operatorFromKey(req, res, rawKey);
        if (!operator) {
          await sendWebResponse(unauthorizedResponse(resource), res, this.logger);
          return;
        }
        const webReq = new globalThis.Request(resource, {
          method: req.method,
          headers: fromNodeHeaders(req.headers),
        });
        const handler = createMcpHandler(() => buildMcpServer(deps, operator), {
          responseMode: 'json',
        });
        await sendWebResponse(
          await handler.fetch(webReq, { parsedBody: req.body }),
          res,
          this.logger,
        );
      } catch (error) {
        this.logger.error(
          `MCP request failed: ${error instanceof Error ? error.stack : String(error)}`,
        );
        await sendWebResponse(internalErrorResponse(), res, this.logger);
      }
      return;
    }
    const webRequest = new globalThis.Request(resource, {
      method: req.method,
      headers: fromNodeHeaders(req.headers),
    });
    try {
      // Dynamic auth base URLs leave the global context's baseURL empty, so
      // requireMcpAuth cannot infer verification settings from that context.
      const { internalAdapter } = await auth.$context;
      const verify = createMcpProtectedRequestHandler(
        {
          issuer,
          audience: resource,
          jwksUrl: `${issuer}/jwks`,
          requiredScopes: [MCP_READ_SCOPE],
          dpop: { replayStore: createDpopReplayStore(internalAdapter) },
        },
        async (request, claims) => {
          const orgHeader = req.headers['x-thinker-organization'];
          const requestedOrg =
            typeof orgHeader === 'string' && orgHeader.trim() ? orgHeader.trim() : null;
          const operator = await resolveMcpOperator(this.tenantCache, claims, requestedOrg);
          if (!operator) return unauthorizedResponse(resource);
          const ua = req.headers['user-agent'];
          const auditedOperator: McpOperator = {
            ...operator,
            actorIp: clientIpInfo(req).clientIp,
            actorUserAgent: typeof ua === 'string' ? ua : null,
            credential: 'oauth_mcp',
          };
          const url = redactQuery(req.originalUrl ?? req.url ?? '/api/v1/mcp');
          this.auditLogger.log(
            `MCP request: ${req.method} ${url} credential=oauth_mcp user=${auditedOperator.userId} tenant=${auditedOperator.tenantId} ${clientIpLogFields(req)}`,
          );
          // A fresh handler per request keeps the operator closure un-forgeable:
          // no caller-supplied field can change whose tenant a tool acts on.
          const handler = createMcpHandler(() => buildMcpServer(deps, auditedOperator), {
            responseMode: 'json',
          });
          return handler.fetch(request, { parsedBody: req.body });
        },
      );
      const response = await verify(webRequest);
      await sendWebResponse(response, res, this.logger);
    } catch (error) {
      // Log the detail server-side; the OAuth caller gets a constant message so
      // database or infrastructure errors cannot leak through the response.
      this.logger.error(
        `MCP request failed: ${error instanceof Error ? error.stack : String(error)}`,
      );
      await sendWebResponse(internalErrorResponse(), res, this.logger);
    }
  }
}

function internalErrorResponse(): globalThis.Response {
  return new globalThis.Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32603, message: 'Internal error' },
      id: null,
    }),
    { status: 500, headers: { 'Content-Type': 'application/json' } },
  );
}

function methodNotAllowedResponse(): globalThis.Response {
  return new globalThis.Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed' },
      id: null,
    }),
    { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST' } },
  );
}

function unauthorizedResponse(resource: string): globalThis.Response {
  const url = new URL(resource);
  const metadata = `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
  return new globalThis.Response(
    JSON.stringify({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Unauthorized: operator no longer exists' },
      id: null,
    }),
    {
      status: 401,
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': `Bearer error="invalid_token", resource_metadata="${metadata}"`,
      },
    },
  );
}

/** Does this response carry an SSE stream rather than one buffered body? */
function isEventStream(response: globalThis.Response): boolean {
  return (response.headers.get('content-type') ?? '').includes('text/event-stream');
}

/** Pipe failures that only mean the client went away mid-stream. */
const CLIENT_HANGUP_CODES = new Set([
  'ERR_STREAM_PREMATURE_CLOSE',
  'ERR_STREAM_DESTROYED',
  'ECONNRESET',
  'EPIPE',
]);

function isClientHangUp(error: unknown): boolean {
  // `pipeline` always rejects with a value, so reading the property is safe
  // even when a stream errored with something that is not an Error.
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && CLIENT_HANGUP_CODES.has(code);
}

/**
 * Write a web Response onto the Express response.
 *
 * Nearly every MCP exchange here is a single JSON body, which is buffered.
 * `subscriptions/listen` is the exception: the MCP server serves listen-class
 * streams over SSE *regardless* of `responseMode: 'json'`, and the first frame
 * it writes is the `notifications/subscriptions/acknowledged` the client blocks
 * on before it considers the connection healthy. Buffering that body with
 * `response.text()` never resolves — the stream is meant to stay open — so the
 * ack never reached the client: every listen attempt hung until the client's
 * ~30s ack timeout, the connect handshake stalled ~25s behind the first one,
 * and the client retried the listen forever. Stream those responses through
 * chunk by chunk instead, and let a client hang-up end the pipe quietly.
 */
async function sendWebResponse(
  response: globalThis.Response,
  res: Response,
  logger: Logger,
): Promise<void> {
  response.headers.forEach((value, key) => res.set(key, value));
  res.status(response.status);
  if (!isEventStream(response) || !response.body) {
    res.send(await response.text());
    return;
  }
  res.flushHeaders();
  try {
    await pipeline(Readable.fromWeb(response.body as NodeReadableStream), res);
  } catch (error) {
    // A client closing a listen stream is how one normally ends, so that is not
    // worth a line. Anything else is a real failure, and the status and headers
    // are already committed, so the log is the only place it can surface.
    if (!isClientHangUp(error)) {
      logger.error(`MCP stream failed: ${error instanceof Error ? error.stack : String(error)}`);
    }
  }
}
