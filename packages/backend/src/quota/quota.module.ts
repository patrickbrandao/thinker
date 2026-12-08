import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProviderQuotaSnapshot } from '../entities/provider-quota-snapshot.entity';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { QuotaController } from './quota.controller';
import { OAuthModule } from '../routing/oauth/oauth.module';
import { QuotaPollerService } from './poll/quota-poller.service';
import { QuotaSnapshotService } from './quota-snapshot.service';

/**
 * Quota, credits and balance of each connection. Global: the proxy feeds it
 * the headers of every upstream response, and the poller asks each provider
 * for what headers do not say (ADR 0017).
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([ProviderQuotaSnapshot, TenantProvider]), OAuthModule],
  controllers: [QuotaController],
  providers: [QuotaSnapshotService, QuotaPollerService],
  exports: [QuotaSnapshotService, QuotaPollerService],
})
export class QuotaModule {}
