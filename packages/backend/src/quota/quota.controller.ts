import { Controller, Get, Header, NotFoundException, Param } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { MinRole } from '../common/decorators/roles.decorator';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { QuotaSnapshotService } from './quota-snapshot.service';

/** Quota of the tenant's connections, as last reported by each provider. */
@MinRole('admin')
@Controller('api/v1/providers')
export class QuotaController {
  constructor(
    private readonly snapshots: QuotaSnapshotService,
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
  ) {}

  @Get('connections/:id/quota')
  @Header('Cache-Control', 'no-store')
  async connectionQuota(@TenantCtx() ctx: TenantContext, @Param('id') id: string) {
    if (!ctx.tenantId) throw new NotFoundException('Provider connection not found');
    const row = await this.providerRepo.findOne({
      where: { id, tenant_id: ctx.tenantId },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    return {
      quota: await this.snapshots.get(ctx.tenantId, id),
      pollable: false,
      pollingEnabled: false,
    };
  }
}
