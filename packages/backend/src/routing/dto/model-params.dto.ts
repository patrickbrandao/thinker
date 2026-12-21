import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

import {
  AUTH_TYPES,
  type AuthType,
  type JsonValue,
  type RequestParamDefaults,
} from 'thinker-shared';

export type ModelParamsBodyDto = RequestParamDefaults;

const MAX_REQUEST_PARAM_DEPTH = 100;
const MAX_SCOPE_LENGTH = 80;
const MAX_PROVIDER_LENGTH = 100;
const MAX_MODEL_LENGTH = 256;

/** Active scopes accepted on writes (`tier:<name>` or `virtual:<id>`). */
export const SET_MODEL_PARAMS_SCOPE_PATTERN = /^(?:tier|virtual):[\w:-]{1,64}$/;
/** Scopes accepted on deletes, including legacy `specificity:*` rows for cleanup. */
export const DELETE_MODEL_PARAMS_SCOPE_PATTERN = /^(?:tier|specificity|virtual):[\w:-]{1,64}$/;

@ValidatorConstraint({ name: 'requestParamDefaults', async: false })
class RequestParamDefaultsConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isJsonObject(value);
  }

  defaultMessage(): string {
    return 'params must be a JSON object';
  }
}

export class SetModelParamsBodyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SCOPE_LENGTH)
  @Matches(SET_MODEL_PARAMS_SCOPE_PATTERN, {
    message: 'scope must match tier:<name> or virtual:<id>',
  })
  scope!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_LENGTH)
  provider!: string;

  @IsIn(AUTH_TYPES)
  authType!: AuthType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_MODEL_LENGTH)
  model!: string;

  // Always required on PUT — to clear params, call DELETE instead. Routing
  // through one path per intent keeps the storage model simple (no "save
  // empty == delete" magic at the controller layer).
  //
  // Arbitrary keys are intentional because provider params are MPS-backed.
  // This DTO validates JSON shape; ModelParamsController.assertCompatibleParams
  // validates each known value against the route's specs before saving.
  @IsObject()
  @Validate(RequestParamDefaultsConstraint)
  params!: RequestParamDefaults;
}

export class DeleteModelParamsBodyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_SCOPE_LENGTH)
  @Matches(DELETE_MODEL_PARAMS_SCOPE_PATTERN, {
    message: 'scope must match tier:<name>, virtual:<id>, or legacy specificity:<name>',
  })
  scope!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_LENGTH)
  provider!: string;

  @IsIn(AUTH_TYPES)
  authType!: AuthType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_MODEL_LENGTH)
  model!: string;
}

// Query params for the per-model spec lookup. Provider/auth/model identify one
// route's configurable parameters; the UI fetches this on dialog open instead
// of downloading the whole catalog on page boot.
export class ModelParamSpecsQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_PROVIDER_LENGTH)
  provider!: string;

  @IsIn(AUTH_TYPES)
  authType!: AuthType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_MODEL_LENGTH)
  model!: string;
}

// Tier-addressed params (CLI + MCP): a route is named by tier + model instead
// of the stored (scope, provider, authType, model) identity.
export class TierModelParamsPathDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-zA-Z0-9_-]+$/, { message: 'Invalid agent name' })
  agentName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  tier!: string;
}

export class TierModelParamsQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  model?: string;
}

// Virtual-model-addressed params: names may contain `/`, so the name travels
// in the query string, like the model id.
export class VirtualModelParamsQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  virtual!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  model?: string;
}

const MAX_PARAM_CHANGES = 50;

export class UpdateTierModelParamsBodyDto {
  // Keys are param paths (`reasoning.effort`), values the JSON to store.
  @IsOptional()
  @IsObject()
  @Validate(RequestParamDefaultsConstraint)
  set?: Record<string, JsonValue>;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PARAM_CHANGES)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  unset?: string[];
}

function isJsonObject(value: unknown, depth = 0): value is Record<string, unknown> {
  if (depth > MAX_REQUEST_PARAM_DEPTH) return false;
  return isRecord(value) && Object.values(value).every((item) => isJsonValue(item, depth + 1));
}

function isJsonValue(value: unknown, depth = 0): boolean {
  if (depth > MAX_REQUEST_PARAM_DEPTH) return false;
  if (value === null) return true;
  if (typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((item) => isJsonValue(item, depth + 1));
  return isJsonObject(value, depth);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
