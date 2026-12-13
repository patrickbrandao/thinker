import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { MinRole } from '../../common/decorators/roles.decorator';
import { TenantCtx, type TenantContext } from '../../common/decorators/tenant-context.decorator';
import { ClientLoginService, LoginError } from './client-login.service';

class DecideDeviceDto {
  @IsString()
  @MaxLength(20)
  user_code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  agent?: string;

  @IsBoolean()
  approve!: boolean;
}

class AuthorizeDto {
  @IsString()
  @MaxLength(50)
  client_id!: string;

  @IsString()
  @MaxLength(255)
  agent!: string;

  @IsString()
  @MaxLength(500)
  redirect_uri!: string;

  /** PKCE S256 challenge: base64url(SHA-256(verifier)), always 43 characters. */
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'code_challenge must be an S256 challenge' })
  code_challenge!: string;
}

/** What the harness itself calls. Errors take the OAuth shape, not Nest's. */
@Public()
@Controller('connect/oauth')
export class ClientOAuthController {
  constructor(private readonly login: ClientLoginService) {}

  @Post('device_authorization')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  device(@Body() form: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    // Claude Code names itself in `surface`, not in `client_id`.
    return answer(res, () => this.login.startDevice(form?.client_id ?? form?.surface));
  }

  @Post('token')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  token(@Body() form: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    return answer(res, () => this.login.token(form ?? {}));
  }

  @Post('revoke')
  @HttpCode(200)
  async revoke(@Body() form: Record<string, unknown>) {
    await this.login.revoke(form?.token);
    return {};
  }
}

async function answer<T>(res: Response, run: () => Promise<T>) {
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof LoginError)) throw err;
    res.status(err.code === 'invalid_client' ? 401 : 400);
    return { error: err.code, error_description: err.message };
  }
}

/** The dashboard page `/connect`. It hands out harness keys, so members only. */
@MinRole('member', { includeReads: true })
@Controller('api/v1/harness-login')
export class ClientLoginController {
  constructor(private readonly login: ClientLoginService) {}

  @Get('device')
  describe(@Query('user_code') userCode: string) {
    return this.login.describeDevice(String(userCode ?? ''));
  }

  @Post('device')
  decide(@Body() dto: DecideDeviceDto, @TenantCtx() ctx: TenantContext, @Req() req: Request) {
    return this.login.decideDevice(person(ctx, req), dto);
  }

  @Post('authorize')
  authorize(@Body() dto: AuthorizeDto, @TenantCtx() ctx: TenantContext, @Req() req: Request) {
    return this.login.authorize(person(ctx, req), dto);
  }
}

/** An API key must not approve a login: only somebody at the dashboard does. */
function person(ctx: TenantContext, req: Request): { tenantId: string; userId: string } {
  if ((req as Request & { authMethod?: string }).authMethod !== 'session') {
    throw new ForbiddenException('Approving a login requires a browser session');
  }
  if (!ctx.tenantId || !ctx.userId) throw new ForbiddenException('No workspace yet');
  return { tenantId: ctx.tenantId, userId: ctx.userId };
}
