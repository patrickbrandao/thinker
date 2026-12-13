import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * What Thinker keeps so a client can refer back to it by id (ADR 0021): a
 * Responses answer, a stored chat completion or an async job. `input` holds
 * only what this request sent, never the history it was rehydrated with.
 * Read and written with raw SQL by ResponsesStoreService.
 */
@Entity('stored_responses')
@Index('IDX_stored_responses_agent', ['agent_id', 'kind', 'created_at'])
export class StoredResponse {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  @Column('varchar')
  agent_id!: string;

  /** `response`, `chat` or `async`. */
  @Column('varchar')
  kind!: string;

  @Column('varchar')
  status!: string;

  @Column('varchar', { nullable: true })
  model!: string | null;

  @Column('varchar', { nullable: true })
  previous_response_id!: string | null;

  @Column('varchar', { nullable: true })
  conversation_id!: string | null;

  @Column('boolean', { default: false })
  background!: boolean;

  @Column('jsonb', { nullable: true })
  metadata!: Record<string, string> | null;

  @Column('jsonb', { nullable: true })
  input!: unknown[] | null;

  @Column('jsonb', { nullable: true })
  response!: unknown;

  /** Ids of the input and output items, for `item_reference`. */
  @Column('text', { array: true, default: () => "'{}'" })
  item_ids!: string[];

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  /** Also the heartbeat of a job that is still running. */
  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}
