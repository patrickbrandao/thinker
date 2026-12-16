import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  AUTH_TYPES,
  MAX_VIRTUAL_MODEL_FALLBACKS,
  OUTPUT_MODALITIES,
  CAPABILITY_MODES,
  EFFORT_FITS,
  type CapabilityMode,
  type DecisionEscalationPolicy,
  type EffortFit,
  RESPONSE_MODES,
  type AuthType,
  type OutputModality,
  type ResponseMode,
} from 'thinker-shared';
import { MAX_PROVIDER_KEY_LABEL_LENGTH } from '../dto/routing.dto';

/**
 * A route as a client sends it on create: only the model is required. The
 * service resolves it against the agent's catalog. Name validation lives in
 * the service (`validateVirtualModelName`) so every surface gets the same
 * message.
 */
export class VirtualModelRouteInputDto {
  @IsString()
  @IsNotEmpty()
  model!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  provider?: string;

  @IsOptional()
  @IsIn(AUTH_TYPES)
  authType?: AuthType;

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

export class CreateVirtualModelDto {
  @IsString()
  name!: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => VirtualModelRouteInputDto)
  override_route?: VirtualModelRouteInputDto | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_VIRTUAL_MODEL_FALLBACKS)
  @ValidateNested({ each: true })
  @Type(() => VirtualModelRouteInputDto)
  fallback_routes?: VirtualModelRouteInputDto[];

  @IsOptional()
  @IsBoolean()
  continue_on_default?: boolean;

  @IsOptional()
  @IsIn(RESPONSE_MODES)
  response_mode?: ResponseMode;

  @IsOptional()
  @IsIn(OUTPUT_MODALITIES)
  output_modality?: OutputModality;

  @IsOptional()
  @IsIn(CAPABILITY_MODES)
  capability_mode?: CapabilityMode;

  @IsOptional()
  @IsIn(EFFORT_FITS)
  effort_fit?: EffortFit;

  @IsOptional()
  @IsBoolean()
  decision_emulation_enabled?: boolean;

  @IsOptional()
  @IsObject()
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

export class UpdateVirtualModelDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsBoolean()
  continue_on_default?: boolean;

  @IsOptional()
  @IsIn(OUTPUT_MODALITIES)
  output_modality?: OutputModality;

  @IsOptional()
  @IsIn(CAPABILITY_MODES)
  capability_mode?: CapabilityMode;

  @IsOptional()
  @IsIn(EFFORT_FITS)
  effort_fit?: EffortFit;

  @IsOptional()
  @IsBoolean()
  decision_emulation_enabled?: boolean;

  @IsOptional()
  @IsObject()
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

export class ToggleVirtualModelDto {
  @IsBoolean()
  enabled!: boolean;
}

export class ReorderVirtualModelsDto {
  @IsArray()
  @IsString({ each: true })
  ids!: string[];
}
