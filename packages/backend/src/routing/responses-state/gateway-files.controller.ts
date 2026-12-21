import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response as ExpressResponse } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import {
  isProviderProxyFailedError,
  runWithOutboundScope,
} from '../../common/outbound/outbound-proxy';
import { SsrfBlockedError } from '../../common/utils/ssrf-safe-fetch';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { anthropicWorkspaceHeaders } from '../anthropic-workspace';
import { fetchProviderUrl, ProviderUrlRefusedError } from '../provider-urls/provider-url-scope';
import { resolveProviderUrl } from '../provider-urls/provider-urls';
import { resolvePassthroughTarget } from '../proxy/passthrough';
import { PROVIDER_ENDPOINTS } from '../proxy/provider-endpoints';
import { PROVIDER_PROXY_FAILED_MESSAGE } from '../proxy/proxy-error-sanitizer';
import { ProxyExceptionFilter } from '../proxy/proxy-exception.filter';
import { PROVIDER_PROXY_FAILED_CODE } from '../proxy/proxy-transport';
import {
  isRateLimitChecked,
  ProxyRateLimiter,
  ProxyRateLimitGuard,
} from '../proxy/proxy-rate-limiter';
import { ProxyService } from '../proxy/proxy.service';
import { versionlessBase } from '../services/service-wire';
import { type FileRow, GatewayFilesStore } from './gateway-files.store';
import { isRecord, type Json } from './responses-items';
import { ownerOf, type ProxyRequest, sendError } from './responses-state.service';
import { type PageQuery, paginate } from './responses-store.service';

/** Providers with a `/v1/files` the gateway can hand an upload to, in order of preference. */
const FILE_PROVIDERS = ['openai', 'anthropic', 'mistral', 'xai'] as const;
const MAX_FILE_BYTES = 512 * 1024 * 1024;
const TIMEOUT_MS = 10 * 60_000;

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

interface Connection {
  provider: string;
  keyLabel: string | null;
  call(path: string, init: RequestInit, extraSignal?: AbortSignal): Promise<globalThis.Response>;
}

const speaksAnthropic = (req: ProxyRequest): boolean =>
  req.headers['anthropic-version'] !== undefined;

/** The file as the caller's SDK lists it, from what the gateway kept. */
function describe(file: FileRow, anthropic: boolean): Json & { id: string } {
  const bytes = file.bytes === null ? null : Number(file.bytes);
  return anthropic
    ? {
        id: file.id,
        type: 'file',
        filename: file.filename,
        mime_type: file.mime_type,
        size_bytes: bytes,
        created_at: file.created_at.toISOString(),
      }
    : {
        id: file.id,
        object: 'file',
        bytes,
        created_at: Math.floor(file.created_at.getTime() / 1000),
        filename: file.filename,
        purpose: file.purpose,
      };
}

/**
 * `/v1/files` in the OpenAI and Anthropic shapes (ADR 0021). The file goes to
 * one provider and stays there; requests that name it are then routed to the
 * connection that owns it. A harness only sees the files it uploaded.
 */
@Controller('v1/files')
@Public()
@UseGuards(AgentKeyAuthGuard, ProxyRateLimitGuard)
@UseFilters(ProxyExceptionFilter)
@SkipThrottle()
export class GatewayFilesController {
  constructor(
    private readonly files: GatewayFilesStore,
    private readonly proxy: ProxyService,
    @Optional() private readonly rateLimiter?: ProxyRateLimiter,
  ) {}

  private enforceRateLimit(req: ProxyRequest): void {
    if (!this.rateLimiter || isRateLimitChecked(req)) return;
    this.rateLimiter.checkLimit(req.ingestionContext.tenantId);
    this.rateLimiter.checkIpLimit(req.ip ?? '');
  }

  private acquireSlot(req: ProxyRequest): () => void {
    if (!this.rateLimiter) return () => undefined;
    const tenantId = req.ingestionContext.tenantId;
    this.rateLimiter.acquireSlot(tenantId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.rateLimiter?.releaseSlot(tenantId);
    };
  }

  @Post()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  async upload(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @UploadedFile() file?: UploadedBlob,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!file) return sendError(res, 400, '`file` is required.', { param: 'file' });
    const releaseSlot = this.acquireSlot(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const { provider: named, model, ...fields } = (req.body ?? {}) as Record<string, unknown>;
      const connection = await this.choose(req, named ?? resolvePassthroughTarget(model)?.provider);
      if (!connection) {
        return sendError(
          res,
          400,
          `No API key connection can store files. Connect one of: ${FILE_PROVIDERS.join(', ')}.`,
        );
      }
      const fileSize = file.size;
      const originalName = file.originalname;
      const mimeType = file.mimetype;
      const encoded = buildMultipartUpload(fields, file);

      let response: globalThis.Response;
      try {
        const init: RequestInit & { duplex?: 'half' } = {
          method: 'POST',
          headers: { 'Content-Type': encoded.contentType },
          body: encoded.body,
          duplex: 'half',
        };
        response = await connection.call('/v1/files', init, abortController.signal);
      } catch (err) {
        if (abortController.signal.aborted) return;
        if (isProviderProxyFailedError(err)) {
          return sendError(res, 502, PROVIDER_PROXY_FAILED_MESSAGE, {
            code: PROVIDER_PROXY_FAILED_CODE,
          });
        }
        if (isBlockedUrlError(err)) {
          return sendError(res, 400, blockedUrlMessage(err));
        }
        throw err;
      }
      const body: unknown = await response.json().catch(() => null);
      if (response.ok && isRecord(body) && typeof body.id === 'string') {
        await this.files.add(ownerOf(req), {
          id: body.id,
          provider: connection.provider,
          key_label: connection.keyLabel,
          filename: typeof body.filename === 'string' ? body.filename : originalName,
          purpose: typeof fields.purpose === 'string' ? fields.purpose : null,
          bytes: fileSize,
          mime_type: mimeType,
        });
      }
      res.setHeader('X-Thinker-Provider', connection.provider);
      res.status(response.status).json(body);
    } finally {
      res.off('close', onClose);
      releaseSlot();
    }
  }

  @Get()
  async list(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Query() query: PageQuery & { purpose?: string; after_id?: string },
  ): Promise<void> {
    this.enforceRateLimit(req);
    const anthropic = speaksAnthropic(req);
    const rows = await this.files.list(ownerOf(req), anthropic ? 'anthropic' : undefined);
    const wanted = query.purpose ? rows.filter((row) => row.purpose === query.purpose) : rows;
    res.json(
      paginate(
        wanted.map((row) => describe(row, anthropic)),
        { ...query, after: query.after ?? query.after_id },
      ),
    );
  }

  @Get(':id')
  async retrieve(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const releaseSlot = this.acquireSlot(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const response = await this.callOwner(req, res, id, '', 'GET', abortController.signal);
      if (response) res.status(response.status).json(await response.json().catch(() => null));
    } finally {
      res.off('close', onClose);
      releaseSlot();
    }
  }

  @Get(':id/content')
  async content(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const releaseSlot = this.acquireSlot(req);
    const abortController = new AbortController();
    let stream: Readable | null = null;
    const onClose = () => {
      releaseSlot();
      if (!res.writableEnded) {
        abortController.abort();
        stream?.destroy();
      }
    };
    res.once('close', onClose);
    let streaming = false;
    try {
      const response = await this.callOwner(
        req,
        res,
        id,
        '/content',
        'GET',
        abortController.signal,
      );
      if (!response) return;
      res.status(response.status);
      res.setHeader(
        'Content-Type',
        response.headers.get('content-type') ?? 'application/octet-stream',
      );
      const disposition = response.headers.get('content-disposition');
      if (disposition) res.setHeader('Content-Disposition', disposition);
      if (!response.body) {
        res.end();
        return;
      }
      if (abortController.signal.aborted || res.destroyed) {
        void response.body.cancel().catch(() => undefined);
        return;
      }
      stream = Readable.fromWeb(response.body as ReadableStream);
      streaming = true;
      stream.on('error', () => {
        releaseSlot();
        if (!res.writableEnded) res.destroy();
      });
      stream.on('end', () => releaseSlot());
      stream.pipe(res);
    } finally {
      if (!streaming) {
        res.off('close', onClose);
        releaseSlot();
      }
    }
  }

  @Delete(':id')
  async remove(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const releaseSlot = this.acquireSlot(req);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.once('close', onClose);
    try {
      const response = await this.callOwner(req, res, id, '', 'DELETE', abortController.signal);
      if (!response) return;
      // Already gone at the provider counts as deleted.
      if (response.ok || response.status === 404) await this.files.remove(ownerOf(req), id);
      res.status(response.status).json(await response.json().catch(() => null));
    } finally {
      res.off('close', onClose);
      releaseSlot();
    }
  }

  private async callOwner(
    req: ProxyRequest,
    res: ExpressResponse,
    id: string,
    suffix: string,
    method: string,
    signal?: AbortSignal,
  ): Promise<globalThis.Response | null> {
    const [file] = await this.files.find(ownerOf(req), [id]);
    if (!file) {
      sendError(res, 404, `No such File object: ${id}`, { param: 'id' });
      return null;
    }
    const connection = await this.connect(req, file.provider, file.key_label);
    if (!connection) {
      sendError(res, 400, `The ${file.provider} connection that holds this file is gone.`);
      return null;
    }
    try {
      return await connection.call(
        `/v1/files/${encodeURIComponent(id)}${suffix}`,
        { method },
        signal,
      );
    } catch (err) {
      if (signal?.aborted) return null;
      if (isProviderProxyFailedError(err)) {
        sendError(res, 502, PROVIDER_PROXY_FAILED_MESSAGE, {
          code: PROVIDER_PROXY_FAILED_CODE,
        });
        return null;
      }
      if (isBlockedUrlError(err)) {
        sendError(res, 400, blockedUrlMessage(err));
        return null;
      }
      throw err;
    }
  }

  private async choose(req: ProxyRequest, named: unknown): Promise<Connection | null> {
    if (typeof named === 'string' && named) return this.connect(req, named.toLowerCase(), null);
    const order = speaksAnthropic(req) ? ['anthropic'] : FILE_PROVIDERS;
    for (const provider of order) {
      const connection = await this.connect(req, provider, null);
      if (connection) return connection;
    }
    return null;
  }

  private async connect(
    req: ProxyRequest,
    provider: string,
    keyLabel: string | null,
  ): Promise<Connection | null> {
    const endpoint = PROVIDER_ENDPOINTS[provider];
    if (!endpoint || !(FILE_PROVIDERS as readonly string[]).includes(provider)) return null;
    const { agentId, tenantId } = req.ingestionContext;
    const credentials = await this.proxy.resolveRouteCredentialsFor(agentId, tenantId, {
      provider,
      authType: 'api_key',
      model: '',
      keyLabel,
    });
    if (!credentials.ok) return null;
    const headers: Record<string, string> = {
      ...endpoint.buildHeaders(credentials.apiKey, 'api_key'),
      ...anthropicWorkspaceHeaders(provider, 'api_key', credentials.providerRegion),
      ...(provider === 'anthropic' ? { 'anthropic-beta': 'files-api-2025-04-14' } : {}),
    };
    for (const name of Object.keys(headers)) {
      if (name.toLowerCase() === 'content-type') delete headers[name];
    }
    const resolved = resolveProviderUrl(
      {
        provider,
        authType: 'api_key',
        region: credentials.providerRegion ?? null,
        urlOverrides: credentials.providerUrlOverrides ?? null,
        urlOverridesPrivate: credentials.providerUrlOverridesPrivate ?? null,
        baseUrl: credentials.providerBaseUrl ?? null,
        allowPrivate: credentials.providerBaseUrlAllowsPrivate,
      },
      'inference',
    ) ?? { url: endpoint.baseUrl, overridden: false, allowPrivate: true };
    const base = versionlessBase(resolved.url);
    return {
      provider,
      keyLabel: credentials.keyLabel ?? null,
      call: (path, init, extraSignal) => {
        const timeout = AbortSignal.timeout(TIMEOUT_MS);
        const signal = extraSignal ? AbortSignal.any([timeout, extraSignal]) : timeout;
        const mergedHeaders: Record<string, string> = {
          ...headers,
          ...((init.headers as Record<string, string> | undefined) ?? {}),
        };
        return runWithOutboundScope(credentials.egressScope, () =>
          fetchProviderUrl(resolved, { ...init, headers: mergedHeaders, signal }, `${base}${path}`),
        );
      },
    };
  }
}

/**
 * Encodes a multipart upload into a `ReadableStream` + explicit boundary header
 * so npm `undici` (used by `ssrfSafeFetch` and proxied `outboundFetch`) does
 * not stringify global `FormData` as `"[object FormData]"`, while also avoiding
 * a second 512 MiB full-buffer copy in RAM.
 */
function buildMultipartUpload(
  fields: Record<string, unknown>,
  file: UploadedBlob,
): { body: BodyInit; contentType: string } {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value === 'string') form.append(name, value);
  }
  // `expires_after[anchor]` style fields arrive nested.
  if (isRecord(fields.expires_after)) {
    for (const [name, value] of Object.entries(fields.expires_after)) {
      form.append(`expires_after[${name}]`, String(value));
    }
  }
  const view =
    file.buffer.buffer instanceof ArrayBuffer
      ? new Uint8Array(file.buffer.buffer, file.buffer.byteOffset, file.buffer.byteLength)
      : new Uint8Array(file.buffer);
  form.append(
    'file',
    new Blob([view], { type: file.mimetype }),
    Buffer.from(file.originalname, 'latin1').toString('utf8'),
  );
  // Drop reference to the raw multer Buffer once copied into Blob; `view`
  // goes out of scope immediately when this helper returns.
  (file as { buffer?: Buffer }).buffer = undefined;
  const encoded = new Response(form);
  return {
    body: encoded.body as unknown as BodyInit,
    contentType: encoded.headers.get('content-type') ?? 'multipart/form-data',
  };
}

function isBlockedUrlError(err: unknown): boolean {
  if (err instanceof ProviderUrlRefusedError || err instanceof SsrfBlockedError) return true;
  return err instanceof Error && err.cause instanceof SsrfBlockedError;
}

function blockedUrlMessage(err: unknown): string {
  if (err instanceof Error && err.cause instanceof SsrfBlockedError) return err.cause.message;
  return err instanceof Error ? err.message : 'Provider URL is not allowed.';
}
