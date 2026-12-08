import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProviderQuotaSnapshot } from '../entities/provider-quota-snapshot.entity';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { QuotaController } from './quota.controller';
import { QuotaSnapshotService } from './quota-snapshot.service';

/**
 * Quota, credits and balance of each connection. Global: the proxy feeds it
 * the headers of every upstream response.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ProviderQuotaSnapshot, TenantProvider])],
  controllers: [QuotaController],
  providers: [QuotaSnapshotService],
  exports: [QuotaSnapshotService],
})
export class QuotaModule {}
