import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import {
  DEFAULT_TIER_SLOT,
  KNOWN_MODEL_RETIREMENTS,
  isRouteDisabled,
  knownModelRetirement,
  retirementStatus,
  type ModelRoute,
  type RetirementStatus,
} from 'thinker-shared';
import { Agent } from '../../entities/agent.entity';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { TierAssignment } from '../../entities/tier-assignment.entity';
import { SpecificityAssignment } from '../../entities/specificity-assignment.entity';
import { expandProviderNames } from '../../common/constants/providers';
import { emitAlert } from '../../common/services/alert-sink';
import {
  setModelCatalogChangeListener,
  type ModelCatalogChange,
} from '../../model-discovery/model-catalog-change';
import { readFallbackRoutes, readOverrideRoute } from '../routing-core/route-helpers';
import {
  routeOutOfServiceReason,
  snapshotRouteState,
  virtualModelRoutable,
  type RouteSnapshot,
} from '../virtual-models/virtual-model-chain';
import { RouteStatusService } from './route-status.service';

/** One stored route a catalog change affects. */
export interface AffectedRoute {
  agent_id: string;
  harness: string;
  chain: 'virtual_model' | 'tier' | 'specificity';
  /** Virtual model name, tier slot or category. */
  name: string;
  /** `primary` or `fallback N` (1-based). */
  position: string;
  disabled: boolean;
  /** False when the chain has no route left to serve (out of service). */
  chain_routable: boolean;
}

type ConnectionRef = ModelCatalogChange['connection'];

interface ChainRow {
  agent_id: string;
  override_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
}

/**
 * Emits `route.out_of_service` and `route.restored` when a discovery drops or
 * brings back a model that some harness's chain (virtual model, tier or
 * specificity category) uses: one event per model and connection, listing
 * every harness and chain affected. A route counts only when the agent's
 * catalog now agrees (another connection of the same provider may still list
 * the model). Disabled routes are listed as such and stay disabled.
 */
@Injectable()
export class RouteImpactService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RouteImpactService.name);

  constructor(
    @InjectRepository(Agent) private readonly agentRepo: Repository<Agent>,
    @InjectRepository(VirtualModel) private readonly virtualRepo: Repository<VirtualModel>,
    @InjectRepository(TierAssignment) private readonly tierRepo: Repository<TierAssignment>,
    @InjectRepository(SpecificityAssignment)
    private readonly specificityRepo: Repository<SpecificityAssignment>,
    private readonly routeStatus: RouteStatusService,
    @Optional()
    @InjectRepository(TenantProvider)
    private readonly providerRepo?: Repository<TenantProvider>,
  ) {}

  onModuleInit(): void {
    setModelCatalogChangeListener((change) => this.onChange(change));
  }

  onModuleDestroy(): void {
    setModelCatalogChangeListener(null);
  }

  async onChange(change: ModelCatalogChange): Promise<void> {
    try {
      const [removed, restored] = await Promise.all([
        this.affected(change, change.removed, true),
        this.affected(change, change.added, false),
      ]);
      for (const [model, routes] of removed) this.emit(change, model, routes, true);
      for (const [model, routes] of restored) this.emit(change, model, routes, false);
    } catch (err) {
      this.logger.warn(`Route impact of a catalog change failed: ${String(err)}`);
    }
  }

  /** Model id → stored routes of the tenant's chains it affects. */
  async affected(
    change: ModelCatalogChange,
    models: readonly string[],
    removed: boolean,
  ): Promise<Map<string, AffectedRoute[]>> {
    if (models.length === 0) return new Map();
    const wanted = new Set(models);
    return this.collect(
      change.connection,
      (model) => wanted.has(model),
      (outOfService) => outOfService === removed,
    );
  }

  /**
   * Model id → stored routes on `conn` whose model `wantModel` picks, kept
   * when `keep` accepts the route's out-of-service state in the agent's catalog.
   */
  private async collect(
    conn: ConnectionRef,
    wantModel: (model: string) => boolean,
    keep: (outOfService: boolean) => boolean,
  ): Promise<Map<string, AffectedRoute[]>> {
    const out = new Map<string, AffectedRoute[]>();
    const names = expandProviderNames([conn.provider]);
    const onConnection = (r: ModelRoute) =>
      wantModel(r.model) &&
      [...expandProviderNames([r.provider])].some((n) => names.has(n)) &&
      (!r.authType || r.authType === conn.auth_type) &&
      (!r.keyLabel || !conn.label || r.keyLabel.toLowerCase() === conn.label.toLowerCase());

    const agents = await this.agentRepo.find({
      where: { tenant_id: conn.tenant_id, deleted_at: IsNull() },
      select: { id: true, name: true },
    });
    if (agents.length === 0) return out;
    const agentIds = agents.map((a) => a.id);
    const [virtuals, tiers, specifics] = await Promise.all([
      this.virtualRepo.find({ where: { agent_id: In(agentIds) } }),
      this.tierRepo.find({ where: { agent_id: In(agentIds) } }),
      this.specificityRepo.find({ where: { agent_id: In(agentIds) } }),
    ]);

    const snapshots = new Map<string, Promise<RouteSnapshot>>();
    const snapshot = (agentId: string) => {
      let s = snapshots.get(agentId);
      if (!s) {
        s = this.routeStatus.snapshot(conn.tenant_id, agentId);
        snapshots.set(agentId, s);
      }
      return s;
    };
    const harness = new Map(agents.map((a) => [a.id, a.name]));

    const visit = async (
      row: ChainRow,
      chain: AffectedRoute['chain'],
      name: string,
      routable: (snap: RouteSnapshot) => Promise<boolean> | boolean,
    ) => {
      const entries: Array<[ModelRoute, string]> = [];
      const primary = readOverrideRoute(row);
      if (primary) entries.push([primary, 'primary']);
      (readFallbackRoutes(row) ?? []).forEach((r, i) => entries.push([r, `fallback ${i + 1}`]));
      const hits = entries.filter(([r]) => onConnection(r));
      if (hits.length === 0) return;
      const snap = await snapshot(row.agent_id);
      const chainRoutable = await routable(snap);
      for (const [route, position] of hits) {
        // The agent's catalog must agree: still listed elsewhere is no outage.
        const outOfService = routeOutOfServiceReason(route, snap) !== null;
        if (!keep(outOfService)) continue;
        const list = out.get(route.model) ?? [];
        list.push({
          agent_id: row.agent_id,
          harness: harness.get(row.agent_id) ?? row.agent_id,
          chain,
          name,
          position,
          disabled: isRouteDisabled(route),
          chain_routable: chainRoutable,
        });
        out.set(route.model, list);
      }
    };

    const defaultTiers = new Map(
      tiers.filter((t) => t.tier === DEFAULT_TIER_SLOT).map((t) => [t.agent_id, t]),
    );
    const ownRoutable = (row: ChainRow) => (snap: RouteSnapshot) =>
      [readOverrideRoute(row), ...(readFallbackRoutes(row) ?? [])].some(
        (r) => r !== null && snapshotRouteState(r, snap).state !== 'unavailable',
      );

    // In order (virtual models, tiers, categories) so events read the same way each time.
    for (const vm of virtuals) {
      await visit(vm, 'virtual_model', vm.name, (snap) =>
        virtualModelRoutable(vm, defaultTiers.get(vm.agent_id) ?? null, snap),
      );
    }
    for (const t of tiers) await visit(t, 'tier', t.tier, ownRoutable(t));
    for (const c of specifics) await visit(c, 'specificity', c.category, ownRoutable(c));
    return out;
  }

  private emit(
    change: ModelCatalogChange,
    model: string,
    routes: AffectedRoute[],
    removed: boolean,
  ): void {
    const conn = change.connection;
    const where = connectionName(conn);
    const harnesses = [...new Set(routes.map((r) => r.harness))];
    const stranded = routes.filter((r) => !r.chain_routable);
    const usedBy = routes.map((r) => describeRoute(r, removed)).join('; ');
    emitAlert({
      tenantId: conn.tenant_id,
      level: removed ? (stranded.length > 0 ? 'error' : 'warning') : 'info',
      type: removed ? 'route.out_of_service' : 'route.restored',
      title: removed
        ? `Route out of service: ${model} on ${where}`
        : `Route back in service: ${model} on ${where}`,
      message: removed
        ? `${where} no longer lists ${model}. Used by ${usedBy}. Those routes are skipped until the model comes back.`
        : `${where} lists ${model} again. Used by ${usedBy}. Active routes serve again; disabled ones stay disabled.`,
      entityType: 'model',
      entityId: model,
      entityName: model,
      metadata: {
        connection_id: conn.id,
        provider: conn.provider,
        label: conn.label,
        model,
        harnesses,
        routes,
      },
      vars: {
        'connection.id': conn.id,
        'connection.provider': conn.provider,
        'connection.label': conn.label ?? '',
        'route.model': model,
        'route.harnesses': harnesses.join(', '),
        'route.used_by': usedBy,
      },
    });
  }

  /**
   * Every 6 hours: one `route.retiring` event per connection and model that a
   * stored route uses and that retires within RETIREMENT_WARNING_DAYS (warning)
   * or already retired (error), each once (`dedupe_key` checked in
   * system_events, so a restart does not repeat it).
   */
  @Cron(CronExpression.EVERY_6_HOURS, { name: 'route-retirements' })
  async scanRetirements(now: number = Date.now()): Promise<void> {
    if (!this.providerRepo) return;
    try {
      const connections = await this.providerRepo.find({ where: { is_active: true } });
      for (const row of connections) {
        if (row.provider.startsWith('custom:')) continue;
        await this.scanConnection(row, now);
      }
    } catch (err) {
      this.logger.warn(`Route retirement scan failed: ${String(err)}`);
    }
  }

  private async scanConnection(row: TenantProvider, now: number): Promise<void> {
    const provider = row.provider.toLowerCase();
    const listed = new Map<string, string>();
    for (const m of row.cached_models ?? []) {
      if (m?.id && m.retiresAt) listed.set(m.id, m.retiresAt);
    }
    if (listed.size === 0 && !KNOWN_MODEL_RETIREMENTS.some((r) => r.provider === provider)) return;
    const statuses = new Map<string, RetirementStatus | null>();
    const statusFor = (model: string) => {
      if (!statuses.has(model)) {
        const date = listed.get(model) ?? knownModelRetirement(provider, row.auth_type, model);
        statuses.set(model, retirementStatus(date, now));
      }
      return statuses.get(model) ?? null;
    };
    const conn: ConnectionRef = {
      id: row.id,
      tenant_id: row.tenant_id,
      provider: row.provider,
      auth_type: row.auth_type,
      label: row.label ?? null,
    };
    const routes = await this.collect(
      conn,
      (model) => statusFor(model) !== null,
      () => true,
    );
    if (routes.size === 0) return;
    const keyOf = (model: string) =>
      `route.retiring:${conn.id}:${model}:${statusFor(model)!.state}`;
    const keys = [...routes.keys()].map(keyOf);
    const seen = new Set(
      (
        (await this.agentRepo.manager.query(
          `SELECT dedupe_key FROM system_events
            WHERE tenant_id = $1 AND type = 'route.retiring' AND dedupe_key = ANY($2)`,
          [conn.tenant_id, keys],
        )) as Array<{ dedupe_key: string }>
      ).map((r) => r.dedupe_key),
    );
    for (const [model, list] of routes) {
      const key = keyOf(model);
      if (!seen.has(key)) this.emitRetiring(conn, model, statusFor(model)!, list, key);
    }
  }

  private emitRetiring(
    conn: ConnectionRef,
    model: string,
    status: RetirementStatus,
    routes: AffectedRoute[],
    dedupeKey: string,
  ): void {
    const where = connectionName(conn);
    const retired = status.state === 'retired';
    const date = status.retiresAt.slice(0, 10);
    const harnesses = [...new Set(routes.map((r) => r.harness))];
    const usedBy = routes.map((r) => describeRoute(r, false)).join('; ');
    const days = Math.max(status.daysLeft, 0);
    emitAlert({
      tenantId: conn.tenant_id,
      level: retired ? 'error' : 'warning',
      type: 'route.retiring',
      title: retired
        ? `Route model retired: ${model} on ${where}`
        : `Route model retires in ${days} day${days === 1 ? '' : 's'}: ${model} on ${where}`,
      message: retired
        ? `${where} retired ${model} on ${date}. Used by ${usedBy}. Those routes are skipped; move them to another model.`
        : `${where} retires ${model} on ${date}. Used by ${usedBy}. Move those routes to another model before then.`,
      entityType: 'model',
      entityId: model,
      entityName: model,
      metadata: {
        connection_id: conn.id,
        provider: conn.provider,
        label: conn.label,
        model,
        retires_at: status.retiresAt,
        state: status.state,
        harnesses,
        routes,
      },
      vars: {
        'connection.id': conn.id,
        'connection.provider': conn.provider,
        'connection.label': conn.label ?? '',
        'route.model': model,
        'route.harnesses': harnesses.join(', '),
        'route.used_by': usedBy,
        'route.retires_at': status.retiresAt,
      },
      dedupeKey,
      dedupeWindowMs: 24 * 3_600_000,
    });
  }
}

function connectionName(conn: Pick<ConnectionRef, 'provider' | 'label'>): string {
  return `${conn.provider}${conn.label ? ` "${conn.label}"` : ''}`;
}

/** `<harness>: <chain> (<position>[, flags])` for an event's "Used by" list. */
function describeRoute(r: AffectedRoute, removed: boolean): string {
  const kind =
    r.chain === 'virtual_model'
      ? `virtual model "${r.name}"`
      : r.chain === 'tier'
        ? `tier ${r.name}`
        : `category ${r.name}`;
  const flags = [
    r.disabled ? 'disabled' : null,
    removed && !r.chain_routable ? 'no route left' : null,
  ]
    .filter(Boolean)
    .join(', ');
  return `${r.harness}: ${kind} (${r.position}${flags ? `, ${flags}` : ''})`;
}
