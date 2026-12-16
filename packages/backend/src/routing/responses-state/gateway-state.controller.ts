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
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response as ExpressResponse } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { ProxyExceptionFilter } from '../proxy/proxy-exception.filter';
import {
  isRateLimitChecked,
  ProxyRateLimiter,
  ProxyRateLimitGuard,
} from '../proxy/proxy-rate-limiter';
import { AsyncJobsService } from './async-jobs.service';
import { inputItems, isRecord, type Json } from './responses-items';
import {
  ownerOf,
  type ProxyRequest,
  ResponsesStateService,
  sendError,
} from './responses-state.service';
import {
  MAX_CONVERSATION_ITEMS,
  type PageQuery,
  paginate,
  ResponsesStoreService,
} from './responses-store.service';

/** Most items one call may add to a conversation, as in the OpenAI API. */
const MAX_ITEMS_PER_CALL = 20;
/** Maximum serialized byte size for a single stored conversation item. */
export const MAX_CONVERSATION_ITEM_BYTES = 256 * 1024;

const bodyOf = (req: ProxyRequest): Json => (isRecord(req.body) ? req.body : {});

const notFound = (res: ExpressResponse, what: string, id: string): void =>
  sendError(res, 404, `${what} with id '${id}' not found.`);

/**
 * Everything the gateway stores, read back by id (ADR 0021): responses,
 * conversations, chat completions and async jobs. Only the harness that
 * created an object can see it.
 */
@Controller('v1')
@Public()
@UseGuards(AgentKeyAuthGuard, ProxyRateLimitGuard)
@UseFilters(ProxyExceptionFilter)
@SkipThrottle()
export class GatewayStateController {
  constructor(
    private readonly store: ResponsesStoreService,
    private readonly state: ResponsesStateService,
    private readonly jobs: AsyncJobsService,
    @Optional() private readonly rateLimiter?: ProxyRateLimiter,
  ) {}

  private enforceRateLimit(req: ProxyRequest): void {
    if (!this.rateLimiter || isRateLimitChecked(req)) return;
    this.rateLimiter.checkLimit(req.ingestionContext.tenantId);
    this.rateLimiter.checkIpLimit(req.ip ?? '');
  }

  // --- Responses -----------------------------------------------------------

  @Get('responses/:id')
  async retrieveResponse(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Query('stream') stream?: string,
    @Query('starting_after') after?: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const row = await this.store.get(ownerOf(req), 'response', id);
    if (!row) return notFound(res, 'Response', id);
    if (stream !== 'true') {
      res.json(row.response);
      return;
    }
    const from = after === undefined ? null : Number(after);
    if (this.state.resumeStream(ownerOf(req), id, res, Number.isInteger(from) ? from : null))
      return;
    sendError(res, 400, 'This response can no longer be streamed. Retrieve it without `stream`.');
  }

  @Delete('responses/:id')
  async deleteResponse(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.remove(ownerOf(req), 'response', id))) {
      return notFound(res, 'Response', id);
    }
    res.json({ id, object: 'response.deleted', deleted: true });
  }

  @Post('responses/:id/cancel')
  @HttpCode(200)
  async cancelResponse(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const row = await this.store.get(ownerOf(req), 'response', id);
    if (!row) return notFound(res, 'Response', id);
    if (!row.background) return sendError(res, 400, 'Cannot cancel a synchronous response.');
    res.json(this.state.cancel(ownerOf(req), id) ?? row.response);
  }

  @Get('responses/:id/input_items')
  async inputItems(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Query() query: PageQuery,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const chain = await this.store.chain(ownerOf(req), id);
    if (chain.length === 0) return notFound(res, 'Response', id);
    const own = chain[chain.length - 1]!;
    // OpenAI lists the items the model saw, earlier turns included.
    const items = chain.flatMap((row) => [
      ...(row.input ?? []),
      ...(row !== own && isRecord(row.response) && Array.isArray(row.response.output)
        ? row.response.output.filter(isRecord)
        : []),
    ]);
    res.json(paginate(items as Array<Json & { id: string }>, query));
  }

  // --- Conversations -------------------------------------------------------

  @Post('conversations')
  @HttpCode(200)
  async createConversation(@Req() req: ProxyRequest, @Res() res: ExpressResponse): Promise<void> {
    this.enforceRateLimit(req);
    const body = bodyOf(req);
    const items = inputItems(body.items);
    if (items.length > MAX_ITEMS_PER_CALL) return tooManyItems(res);
    if (hasOversizedItem(items)) return itemTooLarge(res);
    res.json(await this.store.createConversation(ownerOf(req), body.metadata, items));
  }

  @Get('conversations/:id')
  async retrieveConversation(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const conversation = await this.store.conversation(ownerOf(req), id);
    if (!conversation) return notFound(res, 'Conversation', id);
    res.json(conversation);
  }

  @Post('conversations/:id')
  @HttpCode(200)
  async updateConversation(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.conversation(ownerOf(req), id))) {
      return notFound(res, 'Conversation', id);
    }
    await this.store.updateConversation(ownerOf(req), id, bodyOf(req).metadata);
    res.json(await this.store.conversation(ownerOf(req), id));
  }

  @Delete('conversations/:id')
  async deleteConversation(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.conversation(ownerOf(req), id))) {
      return notFound(res, 'Conversation', id);
    }
    await this.store.removeConversation(ownerOf(req), id);
    res.json({ id, object: 'conversation.deleted', deleted: true });
  }

  @Get('conversations/:id/items')
  async listItems(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Query() query: PageQuery,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.conversation(ownerOf(req), id))) {
      return notFound(res, 'Conversation', id);
    }
    res.json(await this.store.listConversationItems(id, query));
  }

  @Post('conversations/:id/items')
  @HttpCode(200)
  async createItems(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.conversation(ownerOf(req), id))) {
      return notFound(res, 'Conversation', id);
    }
    const items = inputItems(bodyOf(req).items);
    if (items.length === 0) return sendError(res, 400, '`items` is required.', { param: 'items' });
    if (items.length > MAX_ITEMS_PER_CALL) return tooManyItems(res);
    if (hasOversizedItem(items)) return itemTooLarge(res);
    const existing = await this.store.conversationItemCount(id);
    if (existing + items.length > MAX_CONVERSATION_ITEMS) {
      return sendError(
        res,
        400,
        `Conversation cannot exceed ${MAX_CONVERSATION_ITEMS} stored items.`,
        { param: 'items' },
      );
    }
    const added = (await this.store.appendItems(id, items)) as Array<Json & { id: string }>;
    res.json(paginate(added, { order: 'asc', limit: MAX_ITEMS_PER_CALL }));
  }

  @Get('conversations/:id/items/:itemId')
  async retrieveItem(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const item =
      (await this.store.conversation(ownerOf(req), id)) &&
      (await this.store.conversationItem(id, itemId));
    if (!item) return notFound(res, 'Conversation item', itemId);
    res.json(item);
  }

  @Delete('conversations/:id/items/:itemId')
  async deleteItem(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const conversation = await this.store.conversation(ownerOf(req), id);
    if (!conversation) return notFound(res, 'Conversation', id);
    await this.store.removeItem(id, itemId);
    res.json(conversation);
  }

  // --- Stored chat completions ---------------------------------------------

  @Get('chat/completions')
  async listCompletions(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Query() query: PageQuery & { model?: string; metadata?: Record<string, string> },
  ): Promise<void> {
    this.enforceRateLimit(req);
    const { rows, hasMore } = await this.store.list(ownerOf(req), 'chat', {
      ...query,
      metadata: isRecord(query.metadata) ? query.metadata : undefined,
    });
    res.json({
      object: 'list',
      data: rows.map((row) => row.response),
      first_id: rows[0]?.id ?? null,
      last_id: rows[rows.length - 1]?.id ?? null,
      has_more: hasMore,
    });
  }

  @Get('chat/completions/:id')
  async retrieveCompletion(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const row = await this.store.get(ownerOf(req), 'chat', id);
    if (!row) return notFound(res, 'Chat completion', id);
    res.json(row.response);
  }

  @Post('chat/completions/:id')
  @HttpCode(200)
  async updateCompletion(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const { metadata } = bodyOf(req);
    if (!isRecord(metadata)) {
      return sendError(res, 400, '`metadata` is required.', { param: 'metadata' });
    }
    if (!(await this.store.get(ownerOf(req), 'chat', id))) {
      return notFound(res, 'Chat completion', id);
    }
    await this.store.setMetadata(ownerOf(req), 'chat', id, metadata);
    res.json((await this.store.get(ownerOf(req), 'chat', id))?.response);
  }

  @Delete('chat/completions/:id')
  async deleteCompletion(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    this.enforceRateLimit(req);
    if (!(await this.store.remove(ownerOf(req), 'chat', id))) {
      return notFound(res, 'Chat completion', id);
    }
    res.json({ id, object: 'chat.completion.deleted', deleted: true });
  }

  @Get('chat/completions/:id/messages')
  async completionMessages(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('id') id: string,
    @Query() query: PageQuery,
  ): Promise<void> {
    this.enforceRateLimit(req);
    const row = await this.store.get(ownerOf(req), 'chat', id);
    if (!row) return notFound(res, 'Chat completion', id);
    const messages = (row.input ?? []).map((message, i) => ({ id: `${id}-${i}`, ...message }));
    res.json(paginate(messages, { ...query, order: query.order ?? 'asc' }));
  }

  // --- Async jobs ----------------------------------------------------------

  @Get('async/*path')
  async readJob(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('path') path: string[],
  ): Promise<void> {
    this.enforceRateLimit(req);
    const id = String(path[path.length - 1]);
    const found = await this.jobs.read(ownerOf(req), id);
    if (!found) return notFound(res, 'Async job', id);
    res.status(found.status).json(found.job);
  }

  @Delete('async/*path')
  async cancelJob(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('path') path: string[],
  ): Promise<void> {
    this.enforceRateLimit(req);
    const id = String(path[path.length - 1]);
    const job = await this.jobs.cancel(ownerOf(req), id);
    if (!job) return notFound(res, 'Async job', id);
    res.json(job);
  }
}

const tooManyItems = (res: ExpressResponse): void =>
  sendError(res, 400, `At most ${MAX_ITEMS_PER_CALL} items per call.`, { param: 'items' });

const hasOversizedItem = (items: Json[]): boolean =>
  items.some(
    (item) => Buffer.byteLength(JSON.stringify(item), 'utf8') > MAX_CONVERSATION_ITEM_BYTES,
  );

const itemTooLarge = (res: ExpressResponse): void =>
  sendError(
    res,
    413,
    `Each conversation item must be at most ${MAX_CONVERSATION_ITEM_BYTES} bytes.`,
    { param: 'items' },
  );
