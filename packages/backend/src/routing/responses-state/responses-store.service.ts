import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { jsonbText } from '../../common/services/request-recording-storage.service';
import { isRecord, itemIds, type Json, newId, withId } from './responses-items';

/** The harness that owns the state: nothing is ever read across harnesses. */
export interface StateOwner {
  tenantId: string;
  agentId: string;
}

export type StoredKind = 'response' | 'chat' | 'async';

export interface StoredRow {
  id: string;
  kind: StoredKind;
  status: string;
  model: string | null;
  previous_response_id: string | null;
  conversation_id: string | null;
  background: boolean;
  metadata: Record<string, string> | null;
  input: Json[] | null;
  response: unknown;
  created_at: Date;
}

export interface SaveInput {
  id: string;
  kind: StoredKind;
  status: string;
  model?: string | null;
  previousResponseId?: string | null;
  conversationId?: string | null;
  background?: boolean;
  metadata?: unknown;
  input?: Json[];
  response?: unknown;
}

export interface PageQuery {
  after?: string;
  limit?: string | number;
  order?: string;
}

export interface Page<T> {
  object: 'list';
  data: T[];
  first_id: string | null;
  last_id: string | null;
  has_more: boolean;
}

const COLUMN_NAMES = [
  'id',
  'kind',
  'status',
  'model',
  'previous_response_id',
  'conversation_id',
  'background',
  'metadata',
  'input',
  'response',
  'created_at',
];
const COLUMNS = COLUMN_NAMES.join(', ');
const S_COLUMNS = COLUMN_NAMES.map((name) => `s.${name}`).join(', ');

/** A chain longer than this is cut at its oldest end. */
const MAX_CHAIN = 1000;
/** Hard cap on items read or kept in a single conversation. */
export const MAX_CONVERSATION_ITEMS = 10_000;
/** A running job whose heartbeat stopped this long ago died with its process. */
const STALE_JOB_SECONDS = 120;

const pageLimit = (limit: PageQuery['limit'], fallback = 20): number => {
  const n = Number(limit);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 100) : fallback;
};

/** Cuts rows kept oldest first into the page `after`/`limit`/`order` ask for. */
export function paginate<T extends { id: string }>(rows: T[], query: PageQuery): Page<T> {
  const ordered = query.order === 'asc' ? rows : [...rows].reverse();
  const from = query.after ? ordered.findIndex((r) => r.id === query.after) + 1 : 0;
  const limit = pageLimit(query.limit);
  const data = ordered.slice(from, from + limit);
  return {
    object: 'list',
    data,
    first_id: data[0]?.id ?? null,
    last_id: data[data.length - 1]?.id ?? null,
    has_more: from + limit < ordered.length,
  };
}

@Injectable()
export class ResponsesStoreService {
  private readonly logger = new Logger(ResponsesStoreService.name);
  /**
   * Writes still on their way. A client may continue from a response the
   * moment it sees the last event, before the insert finished.
   */
  private readonly writing = new Map<string, Promise<void>>();

  constructor(private readonly db: DataSource) {}

  /** Stores (or replaces) a row of this owner. Never rejects. */
  save(owner: StateOwner, row: SaveInput): Promise<void> {
    return this.queue(row.id, () => this.upsert(owner, row)).catch((e) =>
      this.logger.warn(`Failed to store ${row.kind} ${row.id}: ${String(e)}`),
    );
  }

  private async upsert(owner: StateOwner, row: SaveInput): Promise<void> {
    const output = isRecord(row.response) ? row.response.output : undefined;
    const ids = [...itemIds(row.input ?? []), ...itemIds(Array.isArray(output) ? output : [])];
    await this.db.query(
      `INSERT INTO stored_responses (id, tenant_id, agent_id, kind, status, model,
         previous_response_id, conversation_id, background, metadata, input, response, item_ids)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status,
         model = COALESCE(EXCLUDED.model, stored_responses.model),
         metadata = COALESCE(EXCLUDED.metadata, stored_responses.metadata),
         input = COALESCE(EXCLUDED.input, stored_responses.input),
         response = COALESCE(EXCLUDED.response, stored_responses.response),
         item_ids = CASE WHEN cardinality(EXCLUDED.item_ids) > 0
           THEN EXCLUDED.item_ids ELSE stored_responses.item_ids END,
         updated_at = now()
       WHERE stored_responses.agent_id = EXCLUDED.agent_id
         AND stored_responses.status <> 'cancelled'`,
      [
        row.id,
        owner.tenantId,
        owner.agentId,
        row.kind,
        row.status,
        row.model ?? null,
        row.previousResponseId ?? null,
        row.conversationId ?? null,
        row.background ?? false,
        isRecord(row.metadata) ? jsonbText(row.metadata) : null,
        row.input ? jsonbText(row.input) : null,
        row.response === undefined ? null : jsonbText(row.response),
        ids,
      ],
    );
  }

  /** Runs the writes of one key in order and lets readers wait for them. */
  private queue<T>(key: string, write: () => Promise<T>): Promise<T> {
    const previous = this.writing.get(key) ?? Promise.resolve();
    const result = previous.then(write);
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    this.writing.set(key, settled);
    void settled.then(() => {
      if (this.writing.get(key) === settled) this.writing.delete(key);
    });
    return result;
  }

  async get(owner: StateOwner, kind: StoredKind, id: string): Promise<StoredRow | null> {
    await this.writing.get(id);
    const rows = (await this.db.query(
      `SELECT ${COLUMNS} FROM stored_responses
       WHERE id = $1 AND tenant_id = $2 AND agent_id = $3 AND kind = $4`,
      [id, owner.tenantId, owner.agentId, kind],
    )) as StoredRow[];
    return rows[0] ?? null;
  }

  /** The response and everything it continues, oldest first; empty when unknown. */
  async chain(owner: StateOwner, id: string): Promise<StoredRow[]> {
    await this.writing.get(id);
    return (await this.db.query(
      `WITH RECURSIVE chain AS (
         SELECT ${COLUMNS}, 1 AS depth FROM stored_responses
         WHERE id = $1 AND tenant_id = $2 AND agent_id = $3 AND kind = 'response'
         UNION ALL
         SELECT ${S_COLUMNS}, chain.depth + 1
         FROM stored_responses s JOIN chain ON s.id = chain.previous_response_id
         WHERE s.agent_id = $3 AND s.kind = 'response' AND chain.depth < ${MAX_CHAIN}
       )
       SELECT * FROM chain ORDER BY depth DESC`,
      [id, owner.tenantId, owner.agentId],
    )) as StoredRow[];
  }

  /** The stored items with these ids, whichever response they belong to. */
  async itemsById(owner: StateOwner, ids: string[]): Promise<Map<string, Json>> {
    await Promise.all(this.writing.values());
    const rows = (await this.db.query(
      `SELECT input, response->'output' AS output FROM stored_responses
       WHERE agent_id = $1 AND tenant_id = $2 AND kind = 'response' AND item_ids && $3::text[]`,
      [owner.agentId, owner.tenantId, ids],
    )) as Array<{ input: Json[] | null; output: Json[] | null }>;
    const wanted = new Set(ids);
    const found = new Map<string, Json>();
    for (const row of rows) {
      for (const item of [...(row.input ?? []), ...(row.output ?? [])]) {
        if (typeof item.id === 'string' && wanted.has(item.id)) found.set(item.id, item);
      }
    }
    return found;
  }

  async list(
    owner: StateOwner,
    kind: StoredKind,
    filter: { model?: string; metadata?: Record<string, string> } & PageQuery,
  ): Promise<{ rows: StoredRow[]; hasMore: boolean }> {
    const limit = pageLimit(filter.limit);
    const order = filter.order === 'desc' ? 'DESC' : 'ASC';
    const params: unknown[] = [owner.agentId, owner.tenantId, kind];
    let where = 'agent_id = $1 AND tenant_id = $2 AND kind = $3';
    if (filter.model) where += ` AND model = $${params.push(filter.model)}`;
    if (filter.metadata && Object.keys(filter.metadata).length > 0) {
      where += ` AND metadata @> $${params.push(JSON.stringify(filter.metadata))}::jsonb`;
    }
    if (filter.after) {
      where += ` AND (created_at, id) ${order === 'ASC' ? '>' : '<'}
        (SELECT created_at, id FROM stored_responses
         WHERE id = $${params.push(filter.after)} AND agent_id = $1)`;
    }
    const rows = (await this.db.query(
      `SELECT ${COLUMNS} FROM stored_responses WHERE ${where}
       ORDER BY created_at ${order}, id ${order} LIMIT ${limit + 1}`,
      params,
    )) as StoredRow[];
    return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
  }

  async setMetadata(
    owner: StateOwner,
    kind: StoredKind,
    id: string,
    metadata: Json,
  ): Promise<void> {
    await this.db.query(
      `UPDATE stored_responses SET metadata = $4::jsonb,
         response = CASE WHEN jsonb_typeof(response) = 'object'
           THEN jsonb_set(response, '{metadata}', $4::jsonb) ELSE response END
       WHERE id = $1 AND agent_id = $2 AND kind = $3`,
      [id, owner.agentId, kind, jsonbText(metadata)],
    );
  }

  async remove(owner: StateOwner, kind: StoredKind, id: string): Promise<boolean> {
    await this.writing.get(id);
    const rows: unknown = await this.db.query(
      `WITH gone AS (DELETE FROM stored_responses
         WHERE id = $1 AND tenant_id = $2 AND agent_id = $3 AND kind = $4 RETURNING id)
       SELECT id FROM gone`,
      [id, owner.tenantId, owner.agentId, kind],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  /** Marks running jobs as alive. */
  async heartbeat(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db
      .query(`UPDATE stored_responses SET updated_at = now() WHERE id = ANY($1)`, [ids])
      .catch((e) => this.logger.warn(`Job heartbeat failed: ${String(e)}`));
  }

  /** Jobs cut short by a restart are failed instead of staying queued forever. */
  @Interval(60_000)
  async failStaleJobs(): Promise<void> {
    const failure = {
      status: 'failed',
      error: { code: 'server_error', message: 'The gateway restarted while this was running.' },
    };
    await this.db
      .query(
        `UPDATE stored_responses SET status = 'failed', updated_at = now(),
           response = CASE WHEN jsonb_typeof(response) = 'object'
             THEN response || $1::jsonb ELSE $1::jsonb END
         WHERE status IN ('queued', 'in_progress')
           AND updated_at < now() - INTERVAL '${STALE_JOB_SECONDS} seconds'`,
        [JSON.stringify(failure)],
      )
      .catch((e) => this.logger.warn(`Stale job check failed: ${String(e)}`));
  }

  // --- Conversations -------------------------------------------------------

  async createConversation(owner: StateOwner, metadata: unknown, items: Json[]): Promise<Json> {
    const id = newId('conv');
    await this.db.query(
      `INSERT INTO gateway_conversations (id, tenant_id, agent_id, metadata)
       VALUES ($1, $2, $3, $4::jsonb)`,
      [id, owner.tenantId, owner.agentId, jsonbText(isRecord(metadata) ? metadata : {})],
    );
    await this.appendItems(id, items);
    return (await this.conversation(owner, id))!;
  }

  async conversation(owner: StateOwner, id: string): Promise<Json | null> {
    const rows = (await this.db.query(
      `SELECT id, metadata, created_at FROM gateway_conversations
       WHERE id = $1 AND tenant_id = $2 AND agent_id = $3`,
      [id, owner.tenantId, owner.agentId],
    )) as Array<{ id: string; metadata: Json; created_at: Date }>;
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      object: 'conversation',
      created_at: Math.floor(row.created_at.getTime() / 1000),
      metadata: row.metadata,
    };
  }

  async updateConversation(owner: StateOwner, id: string, metadata: unknown): Promise<void> {
    await this.db.query(
      `UPDATE gateway_conversations SET metadata = $3::jsonb, updated_at = now()
       WHERE id = $1 AND agent_id = $2`,
      [id, owner.agentId, jsonbText(isRecord(metadata) ? metadata : {})],
    );
  }

  async removeConversation(owner: StateOwner, id: string): Promise<void> {
    await this.db.query(`DELETE FROM gateway_conversations WHERE id = $1 AND agent_id = $2`, [
      id,
      owner.agentId,
    ]);
  }

  /** Items of a conversation the caller already resolved as its own, in order. */
  async conversationItems(id: string): Promise<Array<Json & { id: string }>> {
    await this.writing.get(id);
    const rows = (await this.db.query(
      `SELECT id, item FROM gateway_conversation_items WHERE conversation_id = $1 ORDER BY seq LIMIT $2`,
      [id, MAX_CONVERSATION_ITEMS],
    )) as Array<{ id: string; item: Json }>;
    return rows.map((r) => ({ ...r.item, id: r.id }));
  }

  /** Keyset-paginated slice of conversation items directly in SQL via `(conversation_id, seq)`. */
  async listConversationItems(id: string, query: PageQuery): Promise<Page<Json & { id: string }>> {
    await this.writing.get(id);
    const limit = pageLimit(query.limit);
    const asc = query.order === 'asc';
    const dir = asc ? 'ASC' : 'DESC';
    let afterSeq: string | number | null = null;
    if (query.after) {
      const cursor = (await this.db.query(
        `SELECT seq FROM gateway_conversation_items
         WHERE conversation_id = $1 AND id = $2
         ORDER BY seq ${dir}
         LIMIT 1`,
        [id, query.after],
      )) as Array<{ seq: string | number }>;
      afterSeq = cursor[0]?.seq ?? null;
    }
    const rows = (
      afterSeq !== null
        ? await this.db.query(
            `SELECT id, item FROM gateway_conversation_items
             WHERE conversation_id = $1 AND seq ${asc ? '>' : '<'} $2
             ORDER BY seq ${dir}
             LIMIT $3`,
            [id, afterSeq, limit + 1],
          )
        : await this.db.query(
            `SELECT id, item FROM gateway_conversation_items
             WHERE conversation_id = $1
             ORDER BY seq ${dir}
             LIMIT $2`,
            [id, limit + 1],
          )
    ) as Array<{ id: string; item: Json }>;
    const data = rows.slice(0, limit).map((r) => ({ ...r.item, id: r.id }));
    return {
      object: 'list',
      data,
      first_id: data[0]?.id ?? null,
      last_id: data[data.length - 1]?.id ?? null,
      has_more: rows.length > limit,
    };
  }

  /** Fetches a single conversation item by `(conversation_id, id)` without scanning the conversation. */
  async conversationItem(
    conversationId: string,
    itemId: string,
  ): Promise<(Json & { id: string }) | null> {
    await this.writing.get(conversationId);
    const rows = (await this.db.query(
      `SELECT id, item FROM gateway_conversation_items
       WHERE conversation_id = $1 AND id = $2
       ORDER BY seq ASC
       LIMIT 1`,
      [conversationId, itemId],
    )) as Array<{ id: string; item: Json }>;
    const row = rows[0];
    return row ? { ...row.item, id: row.id } : null;
  }

  async conversationItemCount(conversationId: string): Promise<number> {
    await this.writing.get(conversationId);
    const rows = (await this.db.query(
      `SELECT count(*)::int AS count FROM gateway_conversation_items WHERE conversation_id = $1`,
      [conversationId],
    )) as Array<{ count: number | string }>;
    return Number(rows[0]?.count ?? 0);
  }

  async appendItems(conversationId: string, items: Json[]): Promise<Json[]> {
    if (items.length === 0) return [];
    const withIds = items.map(withId);
    await this.queue(conversationId, async () => {
      await this.db.query(
        `INSERT INTO gateway_conversation_items (id, conversation_id, item)
         SELECT e.value->>'id', $1, e.value
         FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS e(value, n) ORDER BY e.n`,
        [conversationId, jsonbText(withIds)],
      );
      await this.db.query(`UPDATE gateway_conversations SET updated_at = now() WHERE id = $1`, [
        conversationId,
      ]);
    });
    return withIds;
  }

  async removeItem(conversationId: string, itemId: string): Promise<void> {
    await this.db.query(
      `DELETE FROM gateway_conversation_items WHERE conversation_id = $1 AND id = $2`,
      [conversationId, itemId],
    );
  }

  async compactionModel(agentId: string): Promise<string | null> {
    const rows = (await this.db.query(`SELECT compaction_model FROM agents WHERE id = $1`, [
      agentId,
    ])) as Array<{ compaction_model: string | null }>;
    return rows[0]?.compaction_model ?? null;
  }
}
