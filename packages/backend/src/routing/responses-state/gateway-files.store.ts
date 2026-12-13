import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isRecord } from './responses-items';
import type { StateOwner } from './responses-store.service';

export interface FileRow {
  id: string;
  provider: string;
  key_label: string | null;
  filename: string | null;
  purpose: string | null;
  bytes: string | null;
  mime_type: string | null;
  created_at: Date;
}

const COLUMNS = 'id, provider, key_label, filename, purpose, bytes, mime_type, created_at';

/**
 * The provider file ids a request names, in any of the three protocols: chat
 * `file.file_id`, Responses `input_file`/`input_image.file_id` and Messages
 * `source.file_id`.
 */
export function referencedFileIds(body: Record<string, unknown>): string[] {
  const ids = new Set<string>();
  const visit = (value: unknown, depth: number): void => {
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth);
      return;
    }
    if (!isRecord(value) || depth > 6) return;
    if (typeof value.file_id === 'string' && value.file_id) ids.add(value.file_id);
    for (const key of ['content', 'output', 'file', 'source']) {
      if (value[key] && typeof value[key] === 'object') visit(value[key], depth + 1);
    }
  };
  visit(body.messages, 0);
  visit(body.input, 0);
  return [...ids];
}

/** Which connection holds each file uploaded through the gateway. */
@Injectable()
export class GatewayFilesStore {
  constructor(private readonly db: DataSource) {}

  async add(
    owner: StateOwner,
    file: Omit<FileRow, 'created_at' | 'bytes'> & { bytes: number | null },
  ) {
    await this.db.query(
      `INSERT INTO gateway_files
         (id, tenant_id, agent_id, provider, key_label, filename, purpose, bytes, mime_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
      [
        file.id,
        owner.tenantId,
        owner.agentId,
        file.provider,
        file.key_label,
        file.filename,
        file.purpose,
        file.bytes,
        file.mime_type,
      ],
    );
  }

  async find(owner: StateOwner, ids: string[]): Promise<FileRow[]> {
    return (await this.db.query(
      `SELECT ${COLUMNS} FROM gateway_files
       WHERE agent_id = $1 AND tenant_id = $2 AND id = ANY($3)`,
      [owner.agentId, owner.tenantId, ids],
    )) as FileRow[];
  }

  async list(owner: StateOwner, provider?: string): Promise<FileRow[]> {
    return (await this.db.query(
      `SELECT ${COLUMNS} FROM gateway_files
       WHERE agent_id = $1 AND tenant_id = $2 AND ($3::varchar IS NULL OR provider = $3)
       ORDER BY created_at, id`,
      [owner.agentId, owner.tenantId, provider ?? null],
    )) as FileRow[];
  }

  async remove(owner: StateOwner, id: string): Promise<void> {
    await this.db.query(`DELETE FROM gateway_files WHERE id = $1 AND agent_id = $2`, [
      id,
      owner.agentId,
    ]);
  }
}
