import { Controller, Get, Header, NotFoundException, Param, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { MinRole } from '../common/decorators/roles.decorator';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { QuotaPollerService } from './poll/quota-poller.service';
import { QuotaSnapshotService } from './quota-snapshot.service';

/** Quota of the tenant's connections, as last reported by each provider. */
@MinRole('admin')
@Controller('api/v1/providers')
export class QuotaController {
  constructor(
    private readonly snapshots: QuotaSnapshotService,
    private readonly poller: QuotaPollerService,
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
  ) {}

  /**
   * The stored snapshot. `refresh=true` asks the provider again now; without
   * it the provider is asked only when the connection was never polled, and
   * a stale reading is renewed in the background.
   */
  @Get('connections/:id/quota')
  @Header('Cache-Control', 'no-store')
  async connectionQuota(
    @TenantCtx() ctx: TenantContext,
    @Param('id') id: string,
    @Query('refresh') refresh?: string,
  ) {
    if (!ctx.tenantId) throw new NotFoundException('Provider connection not found');
    const row = await this.providerRepo.findOne({
      where: { id, tenant_id: ctx.tenantId },
      select: { id: true, provider: true, auth_type: true },
    });
    if (!row) throw new NotFoundException('Provider connection not found');
    const pollable = this.poller.isPollable(row);
    const pollingEnabled = this.poller.enabled;
    let quota = await this.snapshots.get(ctx.tenantId, id);
    if (pollable && pollingEnabled) {
      if (refresh === 'true' || !quota?.poll) {
        quota = (await this.poller.refresh(ctx.tenantId, id)) ?? quota;
      } else if (this.poller.isStale(quota)) {
        void this.poller.refresh(ctx.tenantId, id).catch(() => undefined);
      }
    }
    return { quota, pollable, pollingEnabled };
  }
}
