import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';
import { TenantCtx, TenantContext } from '../../common/decorators/tenant-context.decorator';
import { MinRole } from '../../common/decorators/roles.decorator';
import { ResolveAgentService } from '../routing-core/resolve-agent.service';
import { CreateVirtualModelDto } from './virtual-model.dto';
import { GlobalVirtualModelService } from './global-virtual-model.service';

/** A whole global virtual model; on update every field is optional. */
export class GlobalVirtualModelDto extends CreateVirtualModelDto {
  @IsOptional()
  @IsString()
  declare name: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  all_harnesses?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  agents?: string[];
}

export class LinkGlobalVirtualModelDto {
  @IsString()
  global_id!: string;

  @IsOptional()
  @IsString()
  name?: string;
}

function tenantOf(ctx: TenantContext): string {
  if (!ctx.tenantId) throw new NotFoundException('Tenant not found');
  return ctx.tenantId;
}

/** Admin API for global virtual models (ADR 0019), scoped to the caller's tenant. */
@MinRole('admin')
@Controller('api/v1/global-virtual-models')
export class GlobalVirtualModelController {
  constructor(private readonly service: GlobalVirtualModelService) {}

  @Get()
  list(@TenantCtx() ctx: TenantContext) {
    return this.service.list(tenantOf(ctx));
  }

  @Post()
  create(@TenantCtx() ctx: TenantContext, @Body() body: GlobalVirtualModelDto) {
    return this.service.create(tenantOf(ctx), body);
  }

  @Put(':id')
  update(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: GlobalVirtualModelDto,
  ) {
    return this.service.update(tenantOf(ctx), id, body);
  }

  @Delete(':id')
  async delete(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    await this.service.delete(tenantOf(ctx), id);
    return { ok: true };
  }
}

/** The harness side: link a global virtual model, promote a local one, detach a link. */
@MinRole('admin')
@Controller('api/v1/routing')
export class GlobalVirtualModelLinkController {
  constructor(
    private readonly service: GlobalVirtualModelService,
    private readonly resolveAgentService: ResolveAgentService,
  ) {}

  @Post(':agentName/virtual-models/link')
  async link(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Body() body: LinkGlobalVirtualModelDto,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.service.link(agent, body.global_id, body.name);
  }

  @Post(':agentName/virtual-models/:id/promote')
  async promote(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('id') id: string,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.service.promote(agent, id);
  }

  @Post(':agentName/virtual-models/:id/detach')
  async detach(
    @TenantCtx() ctx: TenantContext,
    @Param('agentName') agentName: string,
    @Param('id') id: string,
  ) {
    const agent = await this.resolveAgentService.resolve(ctx.tenantId, agentName);
    return this.service.detach(agent, id);
  }
}
