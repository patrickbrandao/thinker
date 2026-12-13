import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsArray,
  ValidateNested,
  Matches,
  MaxLength,
  MinLength,
  ArrayMinSize,
  ArrayMaxSize,
  IsUrl,
  IsIn,
  Min,
  IsBoolean,
  IsInt,
  Max,
  ValidateIf,
  IsObject,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  CUSTOM_PROVIDER_ALIAS_MAX_LENGTH,
  CUSTOM_PROVIDER_ALIAS_MESSAGE,
  CUSTOM_PROVIDER_ALIAS_PATTERN,
  normalizeCustomProviderAlias,
  EFFORT_SCALE,
  CUSTOM_PROVIDER_DECISION_FORMATS,
  type CustomProviderDecisionFormat,
  LOCAL_MODEL_OUTPUTS,
  type LocalModelOutput,
} from 'thinker-shared';
import {
  MAX_STREAM_WARMUP_OVERRIDE_MS,
  MIN_STREAM_WARMUP_OVERRIDE_MS,
} from '../proxy/stream-warmup';
import {
  LOCAL_SERVER_MAX_TIMEOUT_MS,
  LOCAL_SERVER_MIN_TIMEOUT_MS,
  LOCAL_SERVER_TYPES,
  type LocalServerType,
} from '../../common/constants/local-servers';
import { MAX_STREAM_IDLE_OVERRIDE_MS, MIN_STREAM_IDLE_OVERRIDE_MS } from '../proxy/stream-writer';

/**
 * Connection settings of a local server. The service assembles the base URL
 * from them and re-validates the result (no credentials, query or fragment).
 */
export class LocalServerConfigDto {
  @IsIn(['http', 'https'])
  scheme!: 'http' | 'https';

  @IsString()
  @IsNotEmpty()
  @MaxLength(253)
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  port!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  path_prefix?: string;

  @IsOptional()
  @IsInt()
  @Min(LOCAL_SERVER_MIN_TIMEOUT_MS)
  @Max(LOCAL_SERVER_MAX_TIMEOUT_MS)
  request_timeout_ms?: number;

  @IsOptional()
  @IsInt()
  @Min(LOCAL_SERVER_MIN_TIMEOUT_MS)
  @Max(LOCAL_SERVER_MAX_TIMEOUT_MS)
  probe_timeout_ms?: number;
}

const LOCAL_TYPE_MESSAGE = `local_type must be one of: ${LOCAL_SERVER_TYPES.join(', ')}`;

/**
 * Public prefix of the provider's model ids (`<alias>/<model_name>`).
 * Normalised to lowercase; an empty string clears it. Omitted on create
 * derives one from the name; omitted on update leaves it untouched.
 */
function AliasField(): PropertyDecorator {
  const decorators = [
    IsOptional(),
    Transform(({ value }) =>
      typeof value === 'string' ? normalizeCustomProviderAlias(value) : value,
    ),
    IsString(),
    MaxLength(CUSTOM_PROVIDER_ALIAS_MAX_LENGTH),
    Matches(CUSTOM_PROVIDER_ALIAS_PATTERN, { message: CUSTOM_PROVIDER_ALIAS_MESSAGE }),
  ];
  return (target, propertyKey) => {
    for (const decorator of decorators) decorator(target, propertyKey);
  };
}

export const CUSTOM_PROVIDER_API_KINDS = [
  'openai',
  'anthropic',
  'responses',
  'google',
  'azure',
] as const;
const API_KIND_MESSAGE = `api_kind must be one of: ${CUSTOM_PROVIDER_API_KINDS.join(', ')}`;

/**
 * How the key is sent: `bearer`, `authorization-key`, or the name of the
 * header that carries the raw key. Empty or null restores the default of the
 * provider's `api_kind`.
 */
function AuthHeaderField(): PropertyDecorator {
  const decorators = [
    IsOptional(),
    Transform(({ value }) => (typeof value === 'string' && !value.trim() ? null : value)),
    IsString(),
    MaxLength(64),
    Matches(/^[A-Za-z][A-Za-z0-9_-]*$/, {
      message: 'auth_header must be "bearer", "authorization-key" or a header name',
    }),
  ];
  return (target, propertyKey) => {
    for (const decorator of decorators) decorator(target, propertyKey);
  };
}
export type CustomProviderApiKindDto = (typeof CUSTOM_PROVIDER_API_KINDS)[number];
export const CUSTOM_PROVIDER_MODEL_LIMIT = 500;

const blankToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' && !value.trim() ? null : value;

/** Decision API the endpoint serves natively; empty or null means none. */
function DecisionFormatField(): PropertyDecorator {
  const decorators = [
    IsOptional(),
    Transform(blankToNull),
    IsIn(CUSTOM_PROVIDER_DECISION_FORMATS, {
      message: `decision_api_format must be one of: ${CUSTOM_PROVIDER_DECISION_FORMATS.join(', ')}`,
    }),
  ];
  return (target, propertyKey) => {
    for (const decorator of decorators) decorator(target, propertyKey);
  };
}

/** Path of the decision route when it is not the format's default. */
function DecisionPathField(): PropertyDecorator {
  const decorators = [
    IsOptional(),
    Transform(blankToNull),
    IsString(),
    MaxLength(200),
    Matches(/^\/[A-Za-z0-9._~\/:-]*$/, { message: 'decision_path must be a URL path' }),
  ];
  return (target, propertyKey) => {
    for (const decorator of decorators) decorator(target, propertyKey);
  };
}

const LOCAL_CAPABILITIES = ['tools', 'vision', 'reasoning'] as const;
type LocalCapabilityDto = (typeof LOCAL_CAPABILITIES)[number];

export class LocalModelReasoningDto {
  @IsArray()
  @ArrayMaxSize(EFFORT_SCALE.length)
  @IsIn(EFFORT_SCALE, { each: true })
  efforts!: string[];

  @IsOptional()
  @IsIn(EFFORT_SCALE)
  default?: string;
}

export class CustomProviderModelDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  model_name!: string;

  /** Azure: the model the deployment named by `model_name` serves. */
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : (value ?? undefined),
  )
  @IsString()
  @MaxLength(100)
  base_model?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  input_price_per_million_tokens?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  output_price_per_million_tokens?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Type(() => Number)
  context_window?: number;

  @IsOptional()
  @IsBoolean()
  price_estimated?: boolean;

  @IsOptional()
  @IsArray()
  @IsIn(LOCAL_CAPABILITIES, { each: true })
  capabilities?: LocalCapabilityDto[];

  /** Local servers: capabilities the server says the model lacks. */
  @IsOptional()
  @IsArray()
  @IsIn(LOCAL_CAPABILITIES, { each: true })
  unsupported?: LocalCapabilityDto[];

  /** Local servers: the reasoning levels reported by the probe. */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalModelReasoningDto)
  reasoning?: LocalModelReasoningDto;

  /** Local servers: the server's own sampling values; unknown names are dropped. */
  @IsOptional()
  @IsObject()
  params?: Record<string, number>;

  /** Local servers: set by the probe for models that serve decisions. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsIn(LOCAL_MODEL_OUTPUTS, { each: true })
  output_modalities?: LocalModelOutput[];

  @IsOptional()
  @IsIn(['loaded', 'max'])
  context_source?: 'loaded' | 'max';

  /** Local servers: fields the user typed, which a refresh never overwrites. */
  @IsOptional()
  @IsArray()
  @IsIn(['context_window', 'capabilities'], { each: true })
  manual?: ('context_window' | 'capabilities')[];
}

export class CreateCustomProviderDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9 ._-]+$/, {
    message: 'Name can only contain letters, numbers, spaces, dots, hyphens, and underscores',
  })
  name!: string;

  @AliasField()
  alias?: string | null;

  @ValidateIf((o: { local_type?: unknown }) => o.local_type === undefined)
  @IsString()
  @IsNotEmpty()
  @IsUrl({ require_tld: false, require_protocol: true }, { message: 'Must be a valid URL' })
  base_url!: string;

  /** Local servers: the runner type. The base URL is then built from `local_config`. */
  @IsOptional()
  @IsIn(LOCAL_SERVER_TYPES, { message: LOCAL_TYPE_MESSAGE })
  local_type?: LocalServerType;

  /** Omitted: the type's defaults (container host alias, documented port). */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalServerConfigDto)
  local_config?: LocalServerConfigDto;

  @IsOptional()
  @IsIn(CUSTOM_PROVIDER_API_KINDS, { message: API_KIND_MESSAGE })
  api_kind?: CustomProviderApiKindDto;

  @AuthHeaderField()
  auth_header?: string | null;

  @DecisionFormatField()
  decision_api_format?: CustomProviderDecisionFormat | null;

  @DecisionPathField()
  decision_path?: string | null;

  @IsOptional()
  @IsString()
  apiKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CUSTOM_PROVIDER_MODEL_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => CustomProviderModelDto)
  models!: CustomProviderModelDto[];
}

export class ProbeCustomProviderDto {
  @ValidateIf((o: { local_type?: unknown }) => o.local_type === undefined)
  @IsString()
  @IsNotEmpty()
  @IsUrl({ require_tld: false, require_protocol: true }, { message: 'Must be a valid URL' })
  base_url!: string;

  /** Local servers: the runner type. The base URL is then built from `local_config`. */
  @IsOptional()
  @IsIn(LOCAL_SERVER_TYPES, { message: LOCAL_TYPE_MESSAGE })
  local_type?: LocalServerType;

  /** Omitted: the type's defaults (container host alias, documented port). */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalServerConfigDto)
  local_config?: LocalServerConfigDto;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  provider_name?: string;

  @IsOptional()
  @IsIn(CUSTOM_PROVIDER_API_KINDS, { message: API_KIND_MESSAGE })
  api_kind?: CustomProviderApiKindDto;

  @AuthHeaderField()
  auth_header?: string | null;

  @IsOptional()
  @IsString()
  apiKey?: string;

  // Edit-mode fallback: when the form re-opens an existing provider it has
  // no plaintext key (list() only returns has_api_key:bool). Sending the
  // provider id lets the server decrypt and reuse the stored key for the
  // probe. The lookup is tenant-scoped, and the key is only used when
  // base_url and api_kind match the stored provider, so it can't be sent to
  // another server. UUID (36 chars); cap defensively.
  @IsOptional()
  @IsString()
  @MaxLength(100)
  provider_id?: string;
}

export class UpdateCustomProviderDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9 ._-]+$/, {
    message: 'Name can only contain letters, numbers, spaces, dots, hyphens, and underscores',
  })
  name?: string;

  @AliasField()
  alias?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @IsUrl({ require_tld: false, require_protocol: true }, { message: 'Must be a valid URL' })
  base_url?: string;

  @IsOptional()
  @IsIn(CUSTOM_PROVIDER_API_KINDS, { message: API_KIND_MESSAGE })
  api_kind?: CustomProviderApiKindDto;

  @AuthHeaderField()
  auth_header?: string | null;

  @DecisionFormatField()
  decision_api_format?: CustomProviderDecisionFormat | null;

  @DecisionPathField()
  decision_path?: string | null;

  /** Local servers only: new connection settings (the type never changes). */
  @IsOptional()
  @ValidateNested()
  @Type(() => LocalServerConfigDto)
  local_config?: LocalServerConfigDto;

  @IsOptional()
  @IsString()
  apiKey?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CUSTOM_PROVIDER_MODEL_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => CustomProviderModelDto)
  models?: CustomProviderModelDto[];

  /**
   * Stream warm-up override in ms for the provider's primary connection
   * (#244). Omitted leaves it untouched; null clears it.
   */
  @IsOptional()
  @IsInt()
  @Min(MIN_STREAM_WARMUP_OVERRIDE_MS)
  @Max(MAX_STREAM_WARMUP_OVERRIDE_MS)
  stream_warmup_ms?: number | null;

  /**
   * Stream idle timeout override in ms for the provider's primary connection.
   * Omitted leaves it untouched; null clears it.
   */
  @IsOptional()
  @IsInt()
  @Min(MIN_STREAM_IDLE_OVERRIDE_MS)
  @Max(MAX_STREAM_IDLE_OVERRIDE_MS)
  stream_idle_timeout_ms?: number | null;
}
