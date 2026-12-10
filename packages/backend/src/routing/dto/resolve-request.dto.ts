import {
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class MessageDto {
  @IsNotEmpty()
  role!: string;

  @IsOptional()
  content?: unknown;
}

export class ResolveRequestDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MessageDto)
  messages!: MessageDto[];

  @IsOptional()
  @IsArray()
  tools?: Record<string, unknown>[];

  @IsOptional()
  tool_choice?: unknown;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  max_tokens?: number;

  /** Accepted and ignored since ADR 0018 (complexity routing was removed). */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  recentTiers?: string[];

  /** Accepted and ignored since ADR 0018 (task routing was removed). */
  @IsOptional()
  @IsString()
  specificity?: string;
}
