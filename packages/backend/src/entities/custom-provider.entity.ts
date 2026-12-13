import { Entity, Column, PrimaryColumn } from 'typeorm';
import type {
  LocalContextSource,
  LocalManualField,
  LocalModelOutput,
  LocalModelReasoning,
} from 'thinker-shared';
import { timestampType, timestampDefault } from '../common/utils/postgres-sql';
import type { LocalServerConfig, LocalServerType } from '../common/constants/local-servers';
import type { CustomProviderDecisionFormat } from 'thinker-shared';

/** What a local server reports a model can do (Ollama `/api/show`, LM Studio `/api/v1/models`). */
export type LocalModelCapability = 'tools' | 'vision' | 'reasoning' | 'decision';

export interface CustomProviderModel {
  model_name: string;
  /**
   * Azure only: the model the deployment serves. `model_name` is the
   * deployment; this decides its API, its body rules and its catalog price.
   */
  base_model?: string;
  input_price_per_million_tokens?: number;
  output_price_per_million_tokens?: number;
  context_window?: number;
  price_estimated?: boolean;
  /** Local servers only: capabilities reported by the server at probe time. */
  capabilities?: LocalModelCapability[];
  /**
   * Local servers only: capabilities the server says the model lacks. One in
   * neither list is unknown, and is never treated as missing.
   */
  unsupported?: LocalModelCapability[];
  /** Local servers only: the `reasoning_effort` levels the model takes. */
  reasoning?: LocalModelReasoning;
  /** Local servers only: sampling values the server applies on its own (param name → value). */
  params?: Record<string, number>;
  /** Local servers only: what a model that serves decisions answers with. */
  output_modalities?: LocalModelOutput[];
  /**
   * Local servers only: where `context_window` came from. `loaded` is the
   * window the server runs (or is configured to run) the model with; `max` is
   * only what the model could take.
   */
  context_source?: LocalContextSource;
  /** Local servers only: fields the user typed, which a refresh never overwrites. */
  manual?: LocalManualField[];
}

export type { LocalContextSource, LocalManualField, LocalModelOutput, LocalModelReasoning };

/**
 * Wire protocol the provider speaks: OpenAI Chat Completions, Anthropic
 * Messages, OpenAI Responses, Google `generateContent`, or Azure OpenAI
 * (Chat Completions under `/openai/v1`, the deployment as the model).
 */
export type CustomProviderApiKind = 'openai' | 'anthropic' | 'responses' | 'google' | 'azure';

// Uniqueness is owned by the migration as a case-insensitive index on
// (tenant_id, LOWER(name)) — which a column-list @Index can't express. Declaring a
// case-sensitive @Index here would drift from the real schema (synchronize ≠
// migrations), so it's intentionally omitted (same pattern as tenant_providers).
@Entity('custom_providers')
export class CustomProvider {
  @PrimaryColumn('varchar')
  id!: string;

  @Column('varchar')
  tenant_id!: string;

  /** Audit-only: which user created the provider. Never used for scoping. */
  @Column('varchar', { nullable: true })
  created_by_user_id!: string | null;

  @Column('varchar')
  name!: string;

  /**
   * Public prefix of this provider's model ids in `/v1/models`
   * (`<alias>/<model_name>`). Null means the models publish under the
   * internal `custom:<uuid>/<model_name>` key. Uniqueness is a
   * case-insensitive partial index on (tenant_id, LOWER(alias)) owned by
   * the migration, same as `name`.
   */
  @Column('varchar', { nullable: true })
  alias!: string | null;

  @Column('varchar')
  base_url!: string;

  /**
   * Whether `base_url` may reach private/LAN addresses at connect time: what
   * THINKER_PROVIDER_PRIVATE_URLS allowed whoever set it (ADR 0006 item 7).
   */
  @Column('boolean', { default: true })
  allow_private_destination!: boolean;

  @Column('varchar', { default: 'openai' })
  api_kind!: CustomProviderApiKind;

  /**
   * How the key is sent. Null: the default of `api_kind`. `bearer` and
   * `authorization-key` send `Authorization: Bearer|Key <key>`; any other
   * value names the header that carries the raw key.
   */
  @Column('varchar', { nullable: true, default: null })
  auth_header!: string | null;

  /** Optional decision API format for custom providers (vLLM, SGLang, Baseten, Laya, etc.). */
  @Column('varchar', { nullable: true, default: null })
  decision_api_format!: CustomProviderDecisionFormat | null;

  /** Optional custom decision endpoint path override (defaults to /v1/systemone or /v1/decisions). */
  @Column('varchar', { nullable: true, default: null })
  decision_path!: string | null;

  /**
   * Set when the row is a local server (Ollama, LM Studio, llama.cpp). Such
   * rows sit under the Local tab, are never billed, and keep `base_url`
   * derived from `local_config`.
   */
  @Column('varchar', { nullable: true, default: null })
  local_type!: LocalServerType | null;

  @Column('jsonb', { nullable: true, default: null })
  local_config!: LocalServerConfig | null;

  @Column('simple-json')
  models!: CustomProviderModel[];

  @Column(timestampType(), { default: timestampDefault() })
  created_at!: string;
}
