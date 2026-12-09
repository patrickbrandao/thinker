import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  HttpCode,
  HttpStatus,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { once } from 'node:events';
import {
  MessagesExportQueryDto,
  MessagesQueryDto,
  type MessageTriggerFilter,
} from '../dto/messages-query.dto';
import {
  RequestsCsvExportService,
  csvExportFilename,
  type RequestExportFilters,
} from '../services/requests-csv-export.service';
import { MessageFeedbackDto } from '../dto/message-feedback.dto';
import { MessagesQueryService } from '../services/messages-query.service';
import { MessageDetailsService } from '../services/message-details.service';
import { MessageFeedbackService } from '../services/message-feedback.service';
import { SpecificityFeedbackService } from '../services/specificity-feedback.service';
import { TenantCtx, TenantContext } from '../../common/decorators/tenant-context.decorator';
import { hasRole } from '../../common/guards/roles.guard';

/** Comma-separated query value → a bounded list of trimmed, non-empty entries. */
function splitCsv(value: string | undefined, max = 50): string[] | undefined {
  if (!value) return undefined;
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, max);
}

/** The log's filters, shared by the JSON listing and the CSV export. */
function listFilters(query: MessagesQueryDto, ctx: TenantContext): RequestExportFilters {
  return {
    range: query.range,
    tenantId: ctx.tenantId,
    provider: query.provider,
    session: query.session,
    connections: splitCsv(query.connections),
    models: splitCsv(query.model),
    service_type: query.service_type,
    cost_min: query.cost_min,
    cost_max: query.cost_max,
    agent_name: query.agent_name,
    status: query.status,
    attemptStatus: query.attempts
      ? ([...new Set(query.attempts.split(','))] as ('has_failed' | 'has_succeeded')[])
      : undefined,
    triggers: query.trigger
      ? ([...new Set(query.trigger.split(','))] as MessageTriggerFilter[])
      : undefined,
    origin: query.origin,
    error_class: query.error_class,
    routing_tier: query.routing_tier,
    served_provider: query.served_provider,
    specificity_category: query.specificity_category,
    exclude_playground: query.exclude_playground,
  };
}

/**
 * Recorded request headers are for organization admins and owners (and the
 * instance administrator); members and viewers never receive them. Internal
 * contexts (`role` undefined) skip the role model, as in RolesGuard.
 */
export function canViewRequestHeaders(ctx: TenantContext): boolean {
  if (ctx.isInstanceAdmin || ctx.role === undefined) return true;
  return hasRole(ctx.role ?? (ctx.tenantId ? 'viewer' : 'owner'), 'admin');
}

@Controller('api/v1')
export class MessagesController {
  constructor(
    private readonly messagesQuery: MessagesQueryService,
    private readonly messageDetails: MessageDetailsService,
    private readonly messageFeedback: MessageFeedbackService,
    private readonly specificityFeedback: SpecificityFeedbackService,
    private readonly csvExport: RequestsCsvExportService,
  ) {}

  @Get('messages')
  async getMessages(@Query() query: MessagesQueryDto, @TenantCtx() ctx: TenantContext) {
    return this.messagesQuery.getMessages({
      ...listFilters(query, ctx),
      limit: Math.min(query.limit ?? 50, 200),
      cursor: query.cursor,
      include_total: query.include_total,
      cache_total: query.cache_total,
      include_filter_options: query.include_filter_options,
    });
  }

  /**
   * The Requests log as CSV: same filters and tenant scope as `GET messages`,
   * streamed page by page with backpressure, so the export never sits whole in
   * memory. Stops early when the client goes away.
   */
  @Get('messages/export')
  async exportMessages(
    @Query() query: MessagesExportQueryDto,
    @TenantCtx() ctx: TenantContext,
    @Res() res: Response,
  ): Promise<void> {
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csvExportFilename()}"`);
    res.setHeader('Cache-Control', 'no-store');
    let closed = false;
    res.once('close', () => {
      closed = true;
    });
    const lines = this.csvExport.lines(listFilters(query, ctx), query.max_rows);
    try {
      for await (const chunk of lines) {
        if (closed) break;
        if (!res.write(chunk)) await Promise.race([once(res, 'drain'), once(res, 'close')]);
      }
    } catch (err) {
      // Headers are gone by now: cut the body so the client sees a broken download.
      res.destroy(err as Error);
      return;
    }
    res.end();
  }

  @Get('messages/filter-options')
  async getMessageFilterOptions(@Query() query: MessagesQueryDto, @TenantCtx() ctx: TenantContext) {
    return this.messagesQuery.getMessageFilterOptions({
      range: query.range,
      tenantId: ctx.tenantId,
      agent_name: query.agent_name,
    });
  }

  @Get('messages/:id/details')
  async getMessageDetails(@Param('id') id: string, @TenantCtx() ctx: TenantContext) {
    return this.messageDetails.getDetails(id, ctx.tenantId, {
      includeHeaders: canViewRequestHeaders(ctx),
    });
  }

  @Patch('messages/:id/feedback')
  @HttpCode(HttpStatus.NO_CONTENT)
  async setFeedback(
    @Param('id') id: string,
    @Body() body: MessageFeedbackDto,
    @TenantCtx() ctx: TenantContext,
  ) {
    await this.messageFeedback.setFeedback(id, ctx.tenantId, body.rating, body.tags, body.details);
  }

  @Delete('messages/:id/feedback')
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearFeedback(@Param('id') id: string, @TenantCtx() ctx: TenantContext) {
    await this.messageFeedback.clearFeedback(id, ctx.tenantId);
  }

  @Patch('messages/:id/miscategorized')
  @HttpCode(HttpStatus.NO_CONTENT)
  async flagMiscategorized(@Param('id') id: string, @TenantCtx() ctx: TenantContext) {
    await this.specificityFeedback.flagMiscategorized(id, ctx.tenantId);
  }

  @Delete('messages/:id/miscategorized')
  @HttpCode(HttpStatus.NO_CONTENT)
  async clearMiscategorized(@Param('id') id: string, @TenantCtx() ctx: TenantContext) {
    await this.specificityFeedback.clearFlag(id, ctx.tenantId);
  }
}
