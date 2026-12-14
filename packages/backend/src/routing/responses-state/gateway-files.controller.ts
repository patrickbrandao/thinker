import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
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
import { outboundFetch, runWithOutboundScope } from '../../common/outbound/outbound-proxy';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { anthropicWorkspaceHeaders } from '../anthropic-workspace';
import { resolvePassthroughTarget } from '../proxy/passthrough';
import { PROVIDER_ENDPOINTS } from '../proxy/provider-endpoints';
import { ProxyExceptionFilter } from '../proxy/proxy-exception.filter';
import { ProxyService } from '../proxy/proxy.service';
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
  call(path: string, init: RequestInit): Promise<globalThis.Response>;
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
@UseGuards(AgentKeyAuthGuard)
@UseFilters(ProxyExceptionFilter)
@SkipThrottle()
export class GatewayFilesController {
  constructor(
    private readonly files: GatewayFilesStore,
    private readonly proxy: ProxyService,
  ) {}

  @Post()
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  async upload(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @UploadedFile() file?: UploadedBlob,
  ): Promise<void> {
    if (!file) return sendError(res, 400, '`file` is required.', { param: 'file' });
    const { provider: named, model, ...fields } = (req.body ?? {}) as Record<string, unknown>;
    const connection = await this.choose(req, named ?? resolvePassthroughTarget(model)?.provider);
    if (!connection) {
      return sendError(
        res,
        400,
        `No API key connection can store files. Connect one of: ${FILE_PROVIDERS.join(', ')}.`,
      );
    }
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
    form.append(
      'file',
      new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
      Buffer.from(file.originalname, 'latin1').toString('utf8'),
    );
    const response = await connection.call('/v1/files', { method: 'POST', body: form });
    const body: unknown = await response.json().catch(() => null);
    if (response.ok && isRecord(body) && typeof body.id === 'string') {
      await this.files.add(ownerOf(req), {
        id: body.id,
        provider: connection.provider,
        key_label: connection.keyLabel,
        filename: typeof body.filename === 'string' ? body.filename : file.originalname,
        purpose: typeof fields.purpose === 'string' ? fields.purpose : null,
        bytes: file.size,
        mime_type: file.mimetype,
      });
    }
    res.setHeader('X-Thinker-Provider', connection.provider);
    res.status(response.status).json(body);
  }

  @Get()
  async list(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Query() query: PageQuery & { purpose?: string; after_id?: string },
  ): Promise<void> {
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
    const response = await this.callOwner(req, res, id, '', 'GET');
    if (response) res.status(response.status).json(await response.json().catch(() => null));
  }

  @Get(':id/content')
  async content(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    const response = await this.callOwner(req, res, id, '/content', 'GET');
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
    Readable.fromWeb(response.body as ReadableStream)
      .on('error', () => res.destroy())
      .pipe(res);
  }

  @Delete(':id')
  async remove(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    const response = await this.callOwner(req, res, id, '', 'DELETE');
    if (!response) return;
    // Already gone at the provider counts as deleted.
    if (response.ok || response.status === 404) await this.files.remove(ownerOf(req), id);
    res.status(response.status).json(await response.json().catch(() => null));
  }

  private async callOwner(
    req: ProxyRequest,
    res: ExpressResponse,
    id: string,
    suffix: string,
    method: string,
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
    return connection.call(`/v1/files/${encodeURIComponent(id)}${suffix}`, { method });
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
    return {
      provider,
      keyLabel: credentials.keyLabel ?? null,
      call: (path, init) =>
        runWithOutboundScope(credentials.egressScope, () =>
          outboundFetch(`${endpoint.baseUrl}${path}`, {
            ...init,
            headers,
            signal: AbortSignal.timeout(TIMEOUT_MS),
          }),
        ),
    };
  }
}
