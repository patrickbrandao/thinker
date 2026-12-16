import { Entity, Column, PrimaryColumn } from 'typeorm';
import type { AuthType } from 'thinker-shared';
import { timestampType, timestampDefault } from '../common/utils/postgres-sql';
import type { DiscoveredModel } from '../model-discovery/model-fetcher';

@Entity('tenant_providers')
export class TenantProvider {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  /** Audit-only: which user connected the provider. Never used for scoping. */
  @Column('varchar', { nullable: true, default: null })
  created_by_user_id!: string | null;

  @Column('varchar', { nullable: true, default: null })
  agent_id!: string | null;

  @Column('varchar')
  provider!: string;

  @Column('varchar', { nullable: true, default: null })
  api_key_encrypted!: string | null;

  @Column('varchar', { nullable: true, default: null })
  key_prefix!: string | null;

  /**
   * Optional admin key (encrypted), read only by the quota poller: OpenAI's
   * organization usage, costs and spend-limit routes reject project keys.
   * Never sent on inference and never returned in clear except by reveal.
   */
  @Column('varchar', { nullable: true, default: null })
  admin_key_encrypted!: string | null;

  @Column('varchar', { default: 'api_key' })
  auth_type!: AuthType;

  @Column('varchar', { default: 'Default' })
  label!: string;

  @Column('integer', { default: 0 })
  priority!: number;

  @Column('varchar', { nullable: true, default: null })
  region!: string | null;

  /** API-key connections only: replaces the provider's base URL (null = official). */
  @Column('varchar', { nullable: true, default: null })
  base_url!: string | null;

  /**
   * Editable URLs of the connection (ADR 0012): slot id → URL, only what
   * differs from the default. `base_url` mirrors the inference slot of an
   * API-key connection for rollback; resolution reads both
   * (routing/provider-urls).
   */
  @Column('jsonb', { nullable: true, default: null })
  url_overrides!: Record<string, string> | null;

  /**
   * Per-slot private-destination permission (`slotId -> boolean`): what
   * THINKER_PROVIDER_PRIVATE_URLS allowed whoever last saved that slot.
   * Absent slots fall back to `allow_private_destination`.
   */
  @Column('jsonb', { nullable: true, default: null })
  url_overrides_private?: Record<string, boolean> | null;

  /**
   * Whether `base_url` and `url_overrides` may reach private/LAN addresses at connect time: what
   * THINKER_PROVIDER_PRIVATE_URLS allowed whoever set it (ADR 0006 item 7).
   */
  @Column('boolean', { default: true })
  allow_private_destination!: boolean;

  @Column('boolean', { default: true })
  is_active!: boolean;

  /**
   * Set when the provider refused this subscription's refresh token for good
   * (revoked, expired, signed out): routing skips the connection until a new
   * login replaces the credential, which clears it (#757). Null = usable.
   */
  @Column(timestampType(), { nullable: true, default: null })
  reconnect_required_at!: string | null;

  /** The provider's refusal code behind `reconnect_required_at` (`invalid_grant`, …). */
  @Column('varchar', { nullable: true, default: null })
  reconnect_reason!: string | null;

  /** Stream warm-up override in ms (#244). Null inherits the local/global default. */
  @Column('integer', { nullable: true, default: null })
  stream_warmup_ms!: number | null;

  /**
   * Stream idle timeout override in ms: the longest gap between two upstream
   * chunks. Null inherits the local server's request timeout, then
   * STREAM_IDLE_TIMEOUT_MS.
   */
  @Column('integer', { nullable: true, default: null })
  stream_idle_timeout_ms!: number | null;

  /**
   * Same-route retry mode override (#764): `off`, `last-route` or `always`.
   * Null follows the instance setting, then THINKER_UPSTREAM_RETRY_MODE.
   */
  @Column('varchar', { length: 16, nullable: true, default: null })
  upstream_retry_mode!: string | null;

  /**
   * Degenerate stream guard (#766): end this connection's streams cleanly
   * once the generated text repeats in a loop. Off by default.
   */
  @Column('boolean', { default: false })
  stream_loop_guard!: boolean;

  @Column(timestampType(), { default: timestampDefault() })
  connected_at!: string;

  @Column(timestampType(), { default: timestampDefault() })
  updated_at!: string;

  @Column('simple-json', { nullable: true, default: null })
  cached_models!: DiscoveredModel[] | null;

  @Column(timestampType(), { nullable: true, default: null })
  models_fetched_at!: string | null;
}
