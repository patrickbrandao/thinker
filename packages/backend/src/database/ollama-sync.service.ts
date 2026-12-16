import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TenantProvider } from '../entities/tenant-provider.entity';
import { ModelDiscoveryService } from '../model-discovery/model-discovery.service';
import { OLLAMA_HOST } from '../common/constants/ollama';
import { outboundFetch } from '../common/outbound/outbound-proxy';

@Injectable()
export class OllamaSyncService {
  private readonly logger = new Logger(OllamaSyncService.name);

  constructor(
    @InjectRepository(TenantProvider)
    private readonly providerRepo: Repository<TenantProvider>,
    private readonly discoveryService: ModelDiscoveryService,
  ) {}

  async sync(tenantId?: string | null): Promise<{ count: number }> {
    // Scope discovery to the caller's tenant when provided so an organization
    // cannot trigger refreshes on another organization's Ollama connections.
    if (tenantId === null) return { count: 0 };
    const ollamaProviders = await this.providerRepo.find({
      where: {
        provider: 'ollama',
        is_active: true,
        ...(tenantId ? { tenant_id: tenantId } : {}),
      },
    });

    if (ollamaProviders.length === 0) {
      // No active Ollama providers — just check if Ollama is reachable
      const url = `${OLLAMA_HOST}/api/tags`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await outboundFetch(url, { signal: controller.signal });
        if (!res.ok) {
          this.logger.warn(`Ollama responded ${res.status} from ${url}`);
          return { count: 0 };
        }
        const data = (await res.json()) as { models?: unknown[] };
        return { count: data.models?.length ?? 0 };
      } catch (err) {
        this.logger.warn(`Could not reach Ollama at ${url}: ${(err as Error).message}`);
        return { count: 0 };
      } finally {
        clearTimeout(timeout);
      }
    }

    let totalCount = 0;
    for (const provider of ollamaProviders) {
      const models = await this.discoveryService.discoverModels(provider);
      totalCount += models.length;
    }

    this.logger.log(`Synced ${totalCount} models from Ollama`);
    return { count: totalCount };
  }
}
