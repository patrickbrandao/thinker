import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Subject, Observable } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AgentListCacheService } from './agent-list-cache.service';

export type IngestEventKind = 'message' | 'agent' | 'routing';

export interface IngestEvent {
  tenantId: string;
  kind: IngestEventKind;
  /** Optional attribution: which user triggered the change. Never used for scoping. */
  userId?: string | null;
}

@Injectable()
export class IngestEventBusService implements OnModuleDestroy {
  private readonly logger = new Logger(IngestEventBusService.name);
  private readonly subject = new Subject<IngestEvent>();
  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly firstQueuedAt = new Map<string, number>();
  private readonly DEBOUNCE_MS = 250;
  private readonly MAX_WAIT_MS = 1_000;

  constructor(private readonly agentListCache: AgentListCacheService) {}

  private async publish(event: IngestEvent): Promise<void> {
    if (event.kind === 'message') {
      // Agent-list responses carry message_count, so retire them before
      // subscribers refetch. Invalidation is generation-based and cannot leave a
      // reader on a stale key, so a failure here is housekeeping noise: publish
      // regardless, because swallowing the event would leave every dashboard
      // waiting for a refresh that never comes.
      try {
        await this.agentListCache.invalidate(event.tenantId);
      } catch (error) {
        this.logger.error(
          `Failed to invalidate the agent-list cache for tenant ${event.tenantId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    this.subject.next(event);
  }

  /**
   * Notify subscribers that the given tenant's data changed. The kind narrows
   * which dashboard surfaces should refetch — message-feed pages can ignore
   * routing config updates and vice-versa, avoiding the previous "any change
   * refetches every open page" cascade.
   */
  emit(tenantId: string, kind: IngestEventKind = 'message', userId?: string | null): void {
    const debounceKey = `${tenantId}:${kind}`;
    const now = Date.now();
    const firstAt = this.firstQueuedAt.get(debounceKey) ?? now;
    if (!this.firstQueuedAt.has(debounceKey)) {
      this.firstQueuedAt.set(debounceKey, firstAt);
    }

    const existing = this.debounceTimers.get(debounceKey);
    if (existing) clearTimeout(existing);

    const remainingMaxWait = this.MAX_WAIT_MS - (now - firstAt);
    if (remainingMaxWait <= 0) {
      this.debounceTimers.delete(debounceKey);
      this.firstQueuedAt.delete(debounceKey);
      void this.publish({ tenantId, kind, userId });
      return;
    }

    const delay = Math.min(this.DEBOUNCE_MS, remainingMaxWait);
    this.debounceTimers.set(
      debounceKey,
      setTimeout(() => {
        this.debounceTimers.delete(debounceKey);
        this.firstQueuedAt.delete(debounceKey);
        void this.publish({ tenantId, kind, userId });
      }, delay),
    );
  }

  /** Null tenantId (fresh account, no tenant yet) matches no events. */
  forTenant(tenantId: string | null): Observable<IngestEvent> {
    return this.subject.asObservable().pipe(filter((e) => e.tenantId === tenantId));
  }

  all(): Observable<IngestEvent> {
    return this.subject.asObservable();
  }

  onModuleDestroy(): void {
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.firstQueuedAt.clear();
    this.subject.complete();
  }
}
