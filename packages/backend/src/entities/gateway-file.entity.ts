import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Which connection holds a file uploaded through `/v1/files` (ADR 0021). The
 * bytes stay with the provider; Thinker keeps the id and who owns it, so a
 * request that names the file is sent to that connection.
 */
@Entity('gateway_files')
@Index('IDX_gateway_files_agent', ['agent_id', 'created_at'])
export class GatewayFile {
  /** The provider's own file id. */
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  @PrimaryColumn('varchar')
  agent_id!: string;

  @Column('varchar')
  provider!: string;

  @Column('varchar', { nullable: true })
  key_label!: string | null;

  @Column('varchar', { nullable: true })
  filename!: string | null;

  @Column('varchar', { nullable: true })
  purpose!: string | null;

  @Column('bigint', { nullable: true })
  bytes!: string | null;

  @Column('varchar', { nullable: true })
  mime_type!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;
}
