import { Injectable } from '@nestjs/common';
import { MessagesQueryService } from './messages-query.service';
import { SUCCESS_MESSAGE_STATUSES } from './query-helpers';

/** Hard ceiling on exported rows; `max_rows` may only lower it. */
export const CSV_EXPORT_MAX_ROWS = 1_000_000;
/** Rows read per keyset page. Each page is one bounded query. */
export const CSV_EXPORT_PAGE_SIZE = 1_000;

/** Listing filters as the Requests log passes them to `MessagesQueryService.getMessages`. */
export type RequestExportFilters = Omit<
  Parameters<MessagesQueryService['getMessages']>[0],
  'limit' | 'cursor' | 'include_total' | 'cache_total' | 'include_filter_options' | 'export_fields'
>;

type Row = Record<string, unknown>;

const COLUMNS: Array<[header: string, value: (row: Row) => unknown]> = [
  ['timestamp', (r) => isoTimestamp(r['timestamp'])],
  ['request_id', (r) => r['id']],
  ['harness', (r) => r['agent_name']],
  ['virtual_model', (r) => r['virtual_model_name']],
  ['provider', (r) => r['custom_provider_name'] ?? r['provider']],
  ['connection', (r) => r['provider_key_label'] ?? (r['provider'] ? 'Default' : null)],
  ['model', (r) => r['model']],
  ['auth_type', (r) => r['auth_type']],
  ['status', (r) => r['status']],
  ['http_status', (r) => httpStatus(r)],
  ['input_tokens', (r) => r['input_tokens']],
  ['output_tokens', (r) => r['output_tokens']],
  ['cache_read_tokens', (r) => r['cache_read_tokens']],
  ['cache_write_tokens', (r) => r['cache_creation_tokens']],
  ['cost_usd', (r) => r['cost']],
  ['duration_ms', (r) => r['duration_ms']],
  ['ttft_ms', (r) => r['ttft_ms']],
  ['tokens_per_second', (r) => r['tokens_per_second']],
  ['attempts', (r) => r['attempt_count']],
  ['routing_tier', (r) => r['routing_tier']],
  ['routing_reason', (r) => r['routing_reason']],
  ['fallback_from_model', (r) => r['fallback_from_model']],
  ['api_mode', (r) => r['api_mode']],
  ['client_ip', (r) => r['client_ip']],
  ['session_id', (r) => r['session_id']],
  ['session_key', (r) => r['session_key']],
  ['trace_id', (r) => r['trace_id']],
  ['error_class', (r) => r['error_class']],
  ['error_origin', (r) => r['error_origin']],
  ['error_message', (r) => r['error_message']],
  ['feedback', (r) => r['feedback_rating']],
];

/** One RFC 4180 field: quoted when it holds a comma, quote, CR or LF. */
export function csvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** One CSV record, CRLF-terminated as RFC 4180 asks. */
export function csvRecord(values: unknown[]): string {
  return values.map(csvField).join(',') + '\r\n';
}

function isoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  // Postgres `timestamp` columns (UTC by convention) come back without a zone.
  const text = String(value);
  const parsed = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString();
}

function httpStatus(row: Row): unknown {
  if (row['error_http_status'] !== null && row['error_http_status'] !== undefined)
    return row['error_http_status'];
  return (SUCCESS_MESSAGE_STATUSES as readonly unknown[]).includes(row['status']) ? 200 : null;
}

/**
 * CSV export of the Requests log. It walks the very query the log runs
 * (`MessagesQueryService.getMessages`, same filters, same tenant and harness
 * scoping) page by page on its keyset cursor, so memory stays bounded by one
 * page whatever the size of the export.
 */
@Injectable()
export class RequestsCsvExportService {
  constructor(private readonly messagesQuery: MessagesQueryService) {}

  async *lines(
    filters: RequestExportFilters,
    maxRows = CSV_EXPORT_MAX_ROWS,
  ): AsyncGenerator<string> {
    yield csvRecord(COLUMNS.map(([header]) => header));
    // No tenant, no rows: never fall through to an unscoped read.
    if (!filters.tenantId) return;
    const cap = Math.max(0, Math.min(maxRows, CSV_EXPORT_MAX_ROWS));
    let written = 0;
    let cursor: string | undefined;
    while (written < cap) {
      const page = await this.messagesQuery.getMessages({
        ...filters,
        limit: Math.min(CSV_EXPORT_PAGE_SIZE, cap - written),
        cursor,
        include_total: false,
        include_filter_options: false,
        export_fields: true,
      });
      const items = page.items as Row[];
      if (items.length === 0) break;
      let chunk = '';
      for (const row of items) chunk += csvRecord(COLUMNS.map(([, value]) => value(row)));
      written += items.length;
      yield chunk;
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
  }
}

/** `thinker-requests-YYYY-MM-DD.csv`, dated in UTC. */
export function csvExportFilename(now = new Date()): string {
  return `thinker-requests-${now.toISOString().slice(0, 10)}.csv`;
}
