import { Entity, Column, PrimaryColumn } from 'typeorm';
import { timestampType, timestampDefault } from '../common/utils/postgres-sql';
import type {
  CapabilityMode,
  DecisionEscalationPolicy,
  EffortFit,
  ModelRoute,
  OutputModality,
  ResponseMode,
} from 'thinker-shared';

/**
 * A virtual model defined once for the organization (ADR 0019). Harnesses use
 * it through a link: a `virtual_models` row with `global_id` set.
 */
@Entity('global_virtual_models')
// The unique (tenant_id, LOWER(name)) index and the foreign keys live in the
// GlobalVirtualModels migration, as for `virtual_models`.
export class GlobalVirtualModel {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  @Column('varchar', { length: 64 })
  name!: string;

  @Column('boolean', { default: true })
  enabled!: boolean;

  /** Linked to every harness of the organization, future ones included. */
  @Column('boolean', { default: false })
  all_harnesses!: boolean;

  @Column('jsonb', { nullable: true })
  override_route!: ModelRoute | null;

  @Column('jsonb', { nullable: true })
  fallback_routes!: ModelRoute[] | null;

  @Column('boolean', { default: false })
  continue_on_default!: boolean;

  @Column('varchar', { default: 'buffered' })
  response_mode!: ResponseMode;

  @Column('varchar', { default: 'text' })
  output_modality!: OutputModality;

  @Column('varchar', { default: 'adapt' })
  capability_mode!: CapabilityMode;

  @Column('varchar', { default: 'nearest' })
  effort_fit!: EffortFit;

  @Column('boolean', { default: false })
  decision_emulation_enabled!: boolean;

  @Column('jsonb', { nullable: true, default: null })
  decision_escalation_policy!: DecisionEscalationPolicy | null;

  @Column(timestampType(), { default: timestampDefault() })
  created_at!: string;

  @Column(timestampType(), { default: timestampDefault() })
  updated_at!: string;
}
