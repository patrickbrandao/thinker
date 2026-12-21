import type { AuthType } from 'thinker-shared';
import {
  IsString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsArray,
  ArrayMaxSize,
  Matches,
  MaxLength,
  ArrayMinSize,
  ValidateNested,
  IsBoolean,
  ValidateBy,
  ValidateIf,
  IsInt,
  IsObject,
  Min,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MAX_LOG_RETENTION_DAYS } from '../../config/recording-retention';
import {
  HOSTED_TOOLS_POLICIES,
  MODEL_LISTING_MODES,
  type HostedToolsPolicy,
  type ModelListingMode,
} from '../../entities/agent.entity';

import {
  AUTH_TYPES,
  MAX_KEYS_PER_PROVIDER,
  MAX_VIRTUAL_MODEL_FALLBACKS,
  RESPONSE_MODES,
  TIER_SLOTS,
  type ResponseMode,
} from 'thinker-shared';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import {
  MAX_STREAM_WARMUP_OVERRIDE_MS,
  MIN_STREAM_WARMUP_OVERRIDE_MS,
} from '../proxy/stream-warmup';
import { MAX_STREAM_IDLE_OVERRIDE_MS, MIN_STREAM_IDLE_OVERRIDE_MS } from '../proxy/stream-writer';

const KNOWN_PROVIDER_IDS: readonly string[] = Array.from(PROVIDER_BY_ID_OR_ALIAS.keys());

export const MAX_PROVIDER_KEY_LABEL_LENGTH = 50;

/** A custom provider's connection key: `custom:<custom_providers.id>`. */
const CUSTOM_PROVIDER_KEY = /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ModelRouteDto {
  @IsString()
  @IsNotEmpty()
  provider!: string;

  @IsIn(AUTH_TYPES)
  authType!: 'api_key' | 'subscription' | 'local';

  @IsString()
  @IsNotEmpty()
  model!: string;

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  keyLabel?: string | null;

  /** Echoed back from a read; the stored flag wins for routes already in the chain. */
  @IsOptional()
  @IsBoolean()
  disabled?: boolean;
}

export class AgentNameParamDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-zA-Z0-9_-]+$/, { message: 'Invalid agent name' })
  agentName!: string;
}

export class TierParamDto {
  @IsIn(TIER_SLOTS)
  tier!: string;
}

export class ProviderParamDto {
  @IsString()
  @IsNotEmpty()
  provider!: string;
}

export class ConnectProviderDto {
  @IsString()
  @IsNotEmpty()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @ValidateBy({
    name: 'isConnectableProvider',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        (KNOWN_PROVIDER_IDS.includes(value) || CUSTOM_PROVIDER_KEY.test(value)),
      defaultMessage: () =>
        `provider must be one of: ${KNOWN_PROVIDER_IDS.join(', ')}, or custom:<id>`,
    },
  })
  provider!: string;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: AuthType;

  @IsOptional()
  @IsString()
  region?: string;

  @IsOptional()
  @IsString()
  baseUrl?: string;

  @IsOptional()
  @IsString()
  base_url?: string;

  /**
   * API-key connections: base URL replacing the provider's official one
   * (`tenant_providers.base_url`). Not the Qwen `baseUrl` above, which
   * selects a Qwen endpoint stored as the region.
   */
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  accountBaseUrl?: string;

  /**
   * The connection's editable URLs (ADR 0012): slot id → URL. Wins over
   * `accountBaseUrl` for the `inference` slot. Validated by checkUrlOverrides.
   */
  @IsOptional()
  @IsObject()
  urlOverrides?: Record<string, string | null>;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  label?: string;
}

export class AgentProviderParamDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-zA-Z0-9_-]+$/, { message: 'Invalid agent name' })
  agentName!: string;

  @IsString()
  @IsNotEmpty()
  provider!: string;
}

export class AgentProviderKeyParamDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-zA-Z0-9_-]+$/, { message: 'Invalid agent name' })
  agentName!: string;

  @IsString()
  @IsNotEmpty()
  provider!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  label!: string;
}

export class ProviderKeyParamDto {
  @IsString()
  @IsNotEmpty()
  provider!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  label!: string;
}

export class RemoveProviderQueryDto {
  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: 'api_key' | 'subscription';

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  label?: string;
}

export class RenameProviderKeyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  newLabel!: string;

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: 'api_key' | 'subscription';
}

export class ReorderProviderKeysDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_KEYS_PER_PROVIDER)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  labels!: string[];

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: 'api_key' | 'subscription';
}

export class SetOverrideDto {
  @IsString()
  @IsNotEmpty()
  model!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  provider?: string;

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: 'api_key' | 'subscription' | 'local';

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  providerKeyLabel?: string | null;

  // Optional route field. When clients send this, it takes precedence over
  // the flat (model, provider, authType) above and is the unambiguous shape.
  // `route.keyLabel` carries the same data as `providerKeyLabel` above when
  // present.
  @IsOptional()
  @ValidateNested()
  @Type(() => ModelRouteDto)
  route?: ModelRouteDto;
}

export class CopilotPollDto {
  @IsString()
  @IsNotEmpty()
  deviceCode!: string;
}

export class SetFallbacksDto {
  @IsArray()
  @ArrayMaxSize(MAX_VIRTUAL_MODEL_FALLBACKS)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  models!: string[];

  // Optional structured routes. When present, takes precedence over `models`
  // above and is what we persist to fallback_routes. Length must match
  // `models` so the dual-write stays consistent. Each entry's `keyLabel`
  // pins which provider key is used for that fallback.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_VIRTUAL_MODEL_FALLBACKS)
  @ValidateNested({ each: true })
  @Type(() => ModelRouteDto)
  routes?: ModelRouteDto[];
}

export class SetResponseModeDto {
  @IsOptional()
  @IsIn(RESPONSE_MODES)
  response_mode?: ResponseMode;

  @IsOptional()
  @IsIn(RESPONSE_MODES)
  responseMode?: ResponseMode;
}

/**
 * Body for setting a connection's stream warm-up override.
 * The field is required: an integer in ms within the bounds, or null to clear.
 */
export class SetStreamWarmupDto {
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(MIN_STREAM_WARMUP_OVERRIDE_MS)
  @Max(MAX_STREAM_WARMUP_OVERRIDE_MS)
  stream_warmup_ms!: number | null;
}

/**
 * Body for setting a connection's stream idle timeout override (longest gap
 * between two upstream chunks): an integer in ms within the bounds, or null.
 */
export class SetStreamIdleDto {
  @ValidateIf((_obj, value) => value !== null)
  @IsInt()
  @Min(MIN_STREAM_IDLE_OVERRIDE_MS)
  @Max(MAX_STREAM_IDLE_OVERRIDE_MS)
  stream_idle_timeout_ms!: number | null;
}

/**
 * Body for setting a connection's same-route retry mode override (#764):
 * `off` (straight to the fallback), `last-route`, `always`, or null to
 * follow the instance setting.
 */
export class SetUpstreamRetryDto {
  @ValidateIf((_obj, value) => value !== null)
  @IsIn(['off', 'last-route', 'always'])
  upstream_retry_mode!: 'off' | 'last-route' | 'always' | null;
}

/** Body for turning a connection's degenerate stream guard on or off (#766). */
export class SetStreamLoopGuardDto {
  @IsBoolean()
  stream_loop_guard!: boolean;
}

/** Body for setting (string) or clearing (null) an API-key connection's base URL. */
export class SetBaseUrlDto {
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @MaxLength(2048)
  base_url!: string | null;
}

/** Body for setting (string) or clearing (null) a connection's optional admin key. */
export class SetAdminKeyDto {
  @ValidateIf((_obj, value) => value !== null)
  @IsString()
  @MaxLength(512)
  admin_key!: string | null;
}

/** `PATCH /api/v1/providers/connections/:id/urls`: slot id → URL, null = back to the default. */
export class SetUrlOverridesDto {
  @IsObject()
  overrides!: Record<string, string | null>;
}

export function responseModeFromDto(body: SetResponseModeDto): ResponseMode | undefined {
  return body.response_mode ?? body.responseMode;
}

export class UpdateRecordingDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  /** Days to keep this harness's logs; null follows the organization. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_LOG_RETENTION_DAYS)
  retention_days?: number | null;

  /** Model that writes compaction summaries; null uses the request's own. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  compaction_model?: string | null;
}

export class UpdateModelListingDto {
  @IsIn(MODEL_LISTING_MODES)
  mode!: ModelListingMode;
}

export class UpdateHostedToolsPolicyDto {
  @IsIn(HOSTED_TOOLS_POLICIES)
  policy!: HostedToolsPolicy;
}

/** Body for pinning a routing point (e.g. a virtual model) to one model route. */
export class OverrideBody {
  @IsString()
  @IsNotEmpty()
  model!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  provider?: string;

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: 'api_key' | 'subscription' | 'local';

  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_KEY_LABEL_LENGTH)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  providerKeyLabel?: string | null;

  // Validate the nested route shape so a malformed payload can't bypass the
  // legacy field validators above by being smuggled in through `route`.
  @IsOptional()
  @ValidateNested()
  @Type(() => ModelRouteDto)
  route?: ModelRouteDto;
}

export class FallbacksBody {
  @IsArray()
  @IsString({ each: true })
  models!: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_VIRTUAL_MODEL_FALLBACKS)
  @ValidateNested({ each: true })
  @Type(() => ModelRouteDto)
  routes?: ModelRouteDto[];
}

export const MAX_CLAUDE_CODE_SETTINGS = 64 * 1024;

/** `managed-settings.json` of Claude Code, merged over what Thinker derives; null clears it. */
export class UpdateClaudeCodeSettingsDto {
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown> | null;
}
