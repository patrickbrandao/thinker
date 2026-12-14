import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** A `/v1/conversations` object (ADR 0021). Its items are in ConversationItem. */
@Entity('gateway_conversations')
@Index('IDX_gateway_conversations_agent', ['agent_id'])
export class GatewayConversation {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  @Column('varchar')
  agent_id!: string;

  @Column('jsonb', { default: () => "'{}'" })
  metadata!: Record<string, string>;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}

@Entity('gateway_conversation_items')
@Index('IDX_gateway_conversation_items_conversation', ['conversation_id', 'seq'])
export class GatewayConversationItem {
  @PrimaryColumn({ type: 'bigint', generated: 'increment' })
  seq!: string;

  @Column('varchar')
  id!: string;

  @Column('varchar')
  conversation_id!: string;

  @Column('jsonb')
  item!: Record<string, unknown>;
}
