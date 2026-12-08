import { Column, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { QuotaSnapshot } from '../quota/quota-snapshot';

/**
 * The latest quota picture of one connection (windows, balance, spend), as
 * read from response headers and usage endpoints. One row per
 * `tenant_providers` row; written with a throttle by QuotaSnapshotService.
 */
@Entity('provider_quota_snapshots')
@Index('IDX_provider_quota_snapshots_tenant', ['tenant_id'])
export class ProviderQuotaSnapshot {
  @PrimaryColumn('varchar', { primaryKeyConstraintName: 'PK_provider_quota_snapshots' })
  tenant_provider_id!: string;

  @Column('varchar')
  tenant_id!: string;

  @Column('jsonb')
  snapshot!: QuotaSnapshot;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}
