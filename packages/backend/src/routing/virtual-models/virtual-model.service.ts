import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  DEFAULT_OUTPUT_MODALITY,
  DEFAULT_RESPONSE_MODE,
  DEFAULT_TIER_SLOT,
  MAX_VIRTUAL_MODEL_FALLBACKS,
  isOutputModality,
  isCapabilityMode,
  isEffortFit,
  DEFAULT_CAPABILITY_MODE,
  DEFAULT_EFFORT_FIT,
  type CapabilityMode,
  type DecisionEscalationPolicy,
  type EffortFit,
  isResponseMode,
  modelParamsScopeForVirtualModel,
  validateVirtualModelName,
  type ModelRoute,
  type OutputModality,
  type ResponseMode,
  type VirtualModelRouteInput,
  type VirtualModelView,
} from 'thinker-shared';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { GlobalVirtualModel } from '../../entities/global-virtual-model.entity';
import { AgentModelParams } from '../../entities/agent-model-params.entity';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import { RoutingCacheService } from '../routing-core/routing-cache.service';
import { ProviderKeyService } from '../routing-core/provider-key.service';
import { TierService } from '../routing-core/tier.service';
import {
  describeUnresolvedFallback,
  describeUnresolvedModel,
  resolveModelRoute,
} from '../routing-core/resolve-model-route';
import { assertStreamableResponseMode } from '../routing-core/response-mode-guard';
import {
  chainRouteStatus,
  computeShadows,
  virtualModelContextLength,
  virtualModelRoutable,
  type DefaultTierChainSource,
  type RouteSnapshot,
} from './virtual-model-chain';

/**
 * A row as the proxy and the listings read it. A link to a global virtual
 * model (ADR 0019) carries the global one's chain and options, and is enabled
 * only while both the link and the global one are.
 */
export type EffectiveVirtualModel = VirtualModel & {
  /** The global row a link reads its chain from. */
  global?: GlobalVirtualModel;
  /** The link's own enabled flag, before the global one's is applied. */
  link_enabled?: boolean;
};

const LINKED_MESSAGE =
  'This virtual model is linked to a global one: edit the global virtual model instead';

const PG_UNIQUE_VIOLATION = '23505';
const NAME_UNIQUE_INDEX = 'IDX_virtual_models_agent_name';

export interface CreateVirtualModelInput {
  name: string;
  override_route?: VirtualModelRouteInput | null;
  fallback_routes?: VirtualModelRouteInput[] | null;
  continue_on_default?: boolean;
  response_mode?: ResponseMode;
  output_modality?: OutputModality;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  decision_emulation_enabled?: boolean;
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

export interface UpdateVirtualModelInput {
  name?: string;
  continue_on_default?: boolean;
  output_modality?: OutputModality;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  decision_emulation_enabled?: boolean;
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

/**
 * Two writers can both pass the in-memory name check and race to the unique
 * (agent_id, LOWER(name)) index. TypeORM copies the pg error's `code` and
 * `constraint` onto the QueryFailedError, so the loser gets the same 409.
 */
function isNameUniqueViolation(err: unknown): boolean {
  const pg = err as { code?: unknown; constraint?: unknown } | null;
  return pg?.code === PG_UNIQUE_VIOLATION && pg.constraint === NAME_UNIQUE_INDEX;
}

function duplicateName(name: string): ConflictException {
  return new ConflictException(`A virtual model named "${name}" already exists on this agent`);
}

/**
 * Whether a client-sent route names a stored one: same model, and the same
 * provider, auth type and key label wherever the client sent them.
 */
function storedMatchesInput(stored: ModelRoute, input: VirtualModelRouteInput): boolean {
  if (stored.model !== (typeof input.model === 'string' ? input.model.trim() : '')) return false;
  if (input.provider && input.provider.toLowerCase() !== stored.provider.toLowerCase()) {
    return false;
  }
  if (input.authType && input.authType !== stored.authType) return false;
  const label = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();
  if (input.keyLabel !== undefined && label(input.keyLabel) !== label(stored.keyLabel)) {
    return false;
  }
  return true;
}

/**
 * The alias a link takes on a harness: the global name, or, when a virtual
 * model of the harness already holds it, the name with a `.global` suffix.
 */
export function freeAlias(
  name: string,
  taken: ReadonlySet<string>,
): { name: string; conflict: boolean } {
  if (!taken.has(name.toLowerCase())) return { name, conflict: false };
  const base = name.slice(0, 54);
  for (let i = 1; ; i++) {
    const candidate = `${base}.global${i === 1 ? '' : i}`;
    if (!taken.has(candidate.toLowerCase())) return { name: candidate, conflict: true };
  }
}

/** `sort_order`, then name: the order `/v1/models` will publish them in. */
function compareRows(a: VirtualModel, b: VirtualModel): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.name.localeCompare(b.name);
}

/**
 * Virtual models (ADR 0004): CRUD, validation and the cached per-agent list
 * the proxy reads. Every method takes the agent id already resolved inside
 * the caller's tenant (`ResolveAgentService`), and every row lookup filters
 * by that agent id, so an id from another agent or tenant is a 404.
 */
@Injectable()
export class VirtualModelService {
  constructor(
    @InjectRepository(VirtualModel)
    private readonly repo: Repository<VirtualModel>,
    private readonly routingCache: RoutingCacheService,
    private readonly discoveryService: ModelDiscoveryService,
    private readonly providerKeyService: ProviderKeyService,
    private readonly tierService: TierService,
    @InjectRepository(GlobalVirtualModel)
    private readonly globalRepo: Repository<GlobalVirtualModel> | null = null,
  ) {}

  /**
   * The agent's rows in publish order, served through the routing cache.
   * Links carry their global virtual model's chain (see `effective`).
   */
  async list(agentId: string): Promise<EffectiveVirtualModel[]> {
    const cached = this.routingCache.getVirtualModels(agentId);
    if (cached) return cached;
    await this.ensureAllHarnessLinks(agentId);
    const rows = await this.effective(
      (await this.repo.find({ where: { agent_id: agentId } })).sort(compareRows),
    );
    this.routingCache.setVirtualModels(agentId, rows);
    return rows;
  }

  /** Overlays the global virtual model's chain and options on each link. */
  async effective(rows: readonly VirtualModel[]): Promise<EffectiveVirtualModel[]> {
    const ids = [...new Set(rows.map((r) => r.global_id).filter((id): id is string => !!id))];
    if (ids.length === 0 || !this.globalRepo) return [...rows];
    const globals = new Map(
      (await this.globalRepo.find({ where: { id: In(ids) } })).map((g) => [g.id, g]),
    );
    return rows.map((row) => {
      const global = row.global_id ? globals.get(row.global_id) : undefined;
      if (!global) return row;
      const link: EffectiveVirtualModel = Object.assign(new VirtualModel(), row, {
        override_route: global.override_route,
        fallback_routes: global.fallback_routes,
        continue_on_default: global.continue_on_default,
        response_mode: global.response_mode,
        output_modality: global.output_modality,
        capability_mode: global.capability_mode,
        effort_fit: global.effort_fit,
        decision_emulation_enabled: global.decision_emulation_enabled,
        decision_escalation_policy: global.decision_escalation_policy,
        enabled: row.enabled && global.enabled,
      });
      link.global = global;
      link.link_enabled = row.enabled;
      return link;
    });
  }

  /**
   * Creates the links a harness is missing to the global virtual models
   * marked for every harness (ADR 0019). Runs on a list-cache miss, so a
   * harness created by any path gets them on its first read. When the name is
   * taken on the harness, the link is created disabled under another alias.
   */
  async ensureAllHarnessLinks(agentId: string): Promise<void> {
    if (!this.globalRepo) return;
    const missing = (await this.repo.manager.query(
      `SELECT g."id", g."name", g."tenant_id"
         FROM "global_virtual_models" g
         JOIN "agents" a ON a."tenant_id" = g."tenant_id"
        WHERE a."id" = $1 AND g."all_harnesses" AND NOT a."is_playground"
          AND NOT EXISTS (
            SELECT 1 FROM "virtual_models" v
             WHERE v."agent_id" = a."id" AND v."global_id" = g."id")
        ORDER BY g."name"`,
      [agentId],
    )) as Array<{ id: string; name: string; tenant_id: string }> | undefined;
    if (!Array.isArray(missing) || missing.length === 0) return;
    const existing = await this.repo.find({ where: { agent_id: agentId } });
    const taken = new Set(existing.map((r) => r.name.toLowerCase()));
    let order = existing.reduce((max, r) => (r.sort_order > max ? r.sort_order : max), -1);
    for (const global of missing) {
      const { name, conflict } = freeAlias(global.name, taken);
      taken.add(name.toLowerCase());
      order += 1;
      await this.repo.manager.query(
        `INSERT INTO "virtual_models"
           ("id", "tenant_id", "agent_id", "name", "global_id", "sort_order", "enabled")
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING`,
        [randomUUID(), global.tenant_id, agentId, name, global.id, order, !conflict],
      );
    }
  }

  /** The admin listing: rows plus `shadows` and `context_length`, computed now. */
  async listViews(agentId: string, tenantId: string): Promise<VirtualModelView[]> {
    const rows = await this.list(agentId);
    if (rows.length === 0) return [];
    return this.toViews(agentId, tenantId, rows);
  }

  async create(
    agentId: string,
    tenantId: string,
    input: CreateVirtualModelInput,
  ): Promise<VirtualModelView> {
    const name = this.validateName(input.name);
    const responseMode = this.validateResponseMode(input.response_mode);
    const outputModality = this.validateOutputModality(input.output_modality);
    const capabilityMode = this.validateCapabilityMode(input.capability_mode);
    const effortFit = this.validateEffortFit(input.effort_fit);
    if (input.continue_on_default !== undefined && typeof input.continue_on_default !== 'boolean') {
      throw new BadRequestException('continue_on_default must be a boolean');
    }

    const existing = await this.repo.find({ where: { agent_id: agentId } });
    this.assertNameAvailable(existing, name);

    const catalog = await this.catalog(agentId, tenantId);
    const overrideRoute = input.override_route
      ? await this.resolveOverrideRoute(agentId, tenantId, input.override_route, catalog)
      : null;
    const fallbackInputs = input.fallback_routes ?? [];
    const fallbackRoutes =
      fallbackInputs.length > 0
        ? await this.buildFallbackRoutes(
            agentId,
            tenantId,
            fallbackInputs.map((r) => r.model),
            fallbackInputs,
            catalog,
          )
        : null;
    assertStreamableResponseMode(
      responseMode,
      `virtual model "${name}"`,
      overrideRoute,
      fallbackRoutes,
    );

    const nextOrder =
      existing.reduce((max, row) => (row.sort_order > max ? row.sort_order : max), -1) + 1;
    const now = new Date().toISOString();
    const record = Object.assign(new VirtualModel(), {
      id: randomUUID(),
      tenant_id: tenantId,
      agent_id: agentId,
      name,
      sort_order: nextOrder,
      enabled: true,
      override_route: overrideRoute,
      fallback_routes: fallbackRoutes,
      continue_on_default: input.continue_on_default ?? false,
      response_mode: responseMode,
      output_modality: outputModality,
      capability_mode: capabilityMode,
      effort_fit: effortFit,
      decision_emulation_enabled: input.decision_emulation_enabled === true,
      decision_escalation_policy: input.decision_escalation_policy ?? null,
      created_at: now,
      updated_at: now,
    });
    try {
      await this.repo.insert(record);
    } catch (err) {
      if (isNameUniqueViolation(err)) throw duplicateName(name);
      throw err;
    }
    this.routingCache.invalidateAgent(agentId);
    return this.toView(agentId, tenantId, record, catalog);
  }

  async update(
    agentId: string,
    tenantId: string,
    id: string,
    patch: UpdateVirtualModelInput,
  ): Promise<VirtualModelView> {
    const row = await this.findOrThrow(agentId, id);
    if (row.global_id && Object.entries(patch).some(([k, v]) => k !== 'name' && v !== undefined)) {
      throw new ConflictException(LINKED_MESSAGE);
    }
    if (patch.name !== undefined) {
      const next = this.validateName(patch.name);
      const siblings = (await this.repo.find({ where: { agent_id: agentId } })).filter(
        (r) => r.id !== id,
      );
      this.assertNameAvailable(siblings, next);
      row.name = next;
    }
    if (patch.continue_on_default !== undefined) {
      if (typeof patch.continue_on_default !== 'boolean') {
        throw new BadRequestException('continue_on_default must be a boolean');
      }
      row.continue_on_default = patch.continue_on_default;
    }
    if (patch.output_modality !== undefined) {
      row.output_modality = this.validateOutputModality(patch.output_modality);
    }
    if (patch.capability_mode !== undefined) {
      row.capability_mode = this.validateCapabilityMode(patch.capability_mode);
    }
    if (patch.effort_fit !== undefined) {
      row.effort_fit = this.validateEffortFit(patch.effort_fit);
    }
    if (patch.decision_emulation_enabled !== undefined) {
      row.decision_emulation_enabled = patch.decision_emulation_enabled === true;
    }
    if (patch.decision_escalation_policy !== undefined) {
      row.decision_escalation_policy = patch.decision_escalation_policy;
    }
    return this.persist(agentId, tenantId, row);
  }

  async setEnabled(
    agentId: string,
    tenantId: string,
    id: string,
    enabled: boolean,
  ): Promise<VirtualModelView> {
    if (typeof enabled !== 'boolean') throw new BadRequestException('enabled must be a boolean');
    const row = await this.findOrThrow(agentId, id);
    row.enabled = enabled;
    return this.persist(agentId, tenantId, row);
  }

  async setResponseMode(
    agentId: string,
    tenantId: string,
    id: string,
    responseMode: ResponseMode,
  ): Promise<VirtualModelView> {
    const row = await this.findEditableOrThrow(agentId, id);
    const mode = this.validateResponseMode(responseMode);
    assertStreamableResponseMode(
      mode,
      `virtual model "${row.name}"`,
      row.override_route,
      row.fallback_routes,
    );
    row.response_mode = mode;
    return this.persist(agentId, tenantId, row);
  }

  async setOverride(
    agentId: string,
    tenantId: string,
    id: string,
    input: VirtualModelRouteInput,
  ): Promise<VirtualModelView> {
    const row = await this.findEditableOrThrow(agentId, id);
    const catalog = await this.catalog(agentId, tenantId);
    const stored = row.override_route;
    const route =
      stored && input && storedMatchesInput(stored, input)
        ? stored
        : await this.resolveOverrideRoute(agentId, tenantId, input, catalog);
    assertStreamableResponseMode(
      row.response_mode,
      `virtual model "${row.name}"`,
      route,
      row.fallback_routes,
    );
    row.override_route = route;
    return this.persist(agentId, tenantId, row, catalog);
  }

  /** Clears the primary and the fallbacks behind it. */
  async clearOverride(agentId: string, id: string): Promise<void> {
    const row = await this.findEditableOrThrow(agentId, id);
    assertStreamableResponseMode(row.response_mode, `virtual model "${row.name}"`, null, null);
    row.override_route = null;
    row.fallback_routes = null;
    row.updated_at = new Date().toISOString();
    await this.repo.save(row);
    this.routingCache.invalidateAgent(agentId);
  }

  async setFallbacks(
    agentId: string,
    tenantId: string,
    id: string,
    models: string[],
    routes?: ModelRoute[],
  ): Promise<ModelRoute[]> {
    const row = await this.findEditableOrThrow(agentId, id);
    const fallbackRoutes = await this.buildFallbackRoutes(
      agentId,
      tenantId,
      models,
      routes,
      await this.catalog(agentId, tenantId),
      row.fallback_routes ?? [],
    );
    assertStreamableResponseMode(
      row.response_mode,
      `virtual model "${row.name}"`,
      row.override_route,
      fallbackRoutes,
    );
    row.fallback_routes = fallbackRoutes;
    row.updated_at = new Date().toISOString();
    await this.repo.save(row);
    this.routingCache.invalidateAgent(agentId);
    return row.fallback_routes ?? [];
  }

  async clearFallbacks(agentId: string, id: string): Promise<void> {
    const row = await this.findEditableOrThrow(agentId, id);
    assertStreamableResponseMode(
      row.response_mode,
      `virtual model "${row.name}"`,
      row.override_route,
      null,
    );
    row.fallback_routes = null;
    row.updated_at = new Date().toISOString();
    await this.repo.save(row);
    this.routingCache.invalidateAgent(agentId);
  }

  async reorder(agentId: string, ids: string[]): Promise<void> {
    if (!Array.isArray(ids)) {
      throw new BadRequestException('reorder: ids must be an array');
    }
    const rows = await this.repo.find({ where: { agent_id: agentId } });
    // Bound the loop by the stored row count, not the caller's array length
    // (CodeQL: js/loop-bound-injection).
    if (ids.length !== rows.length) {
      throw new BadRequestException(
        'reorder list must include every existing virtual model exactly once',
      );
    }
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('reorder list must not contain duplicate ids');
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    if (!ids.every((id) => byId.has(id))) {
      throw new BadRequestException(
        'reorder list must include every existing virtual model exactly once',
      );
    }
    const now = new Date().toISOString();
    for (let i = 0; i < rows.length; i++) {
      const row = byId.get(ids[i])!;
      row.sort_order = i;
      row.updated_at = now;
    }
    await this.repo.save([...byId.values()]);
    this.routingCache.invalidateAgent(agentId);
  }

  /**
   * Deletes the row and the per-model params configured under its
   * `virtual:<id>` scope, in one transaction so no orphan params survive.
   */
  async delete(agentId: string, id: string): Promise<void> {
    const row = await this.findOrThrow(agentId, id);
    if (row.global_id && this.globalRepo) {
      const global = await this.globalRepo.findOne({ where: { id: row.global_id } });
      if (global?.all_harnesses) {
        throw new ConflictException(
          `"${global.name}" is linked to every harness: disable it here instead of removing it`,
        );
      }
    }
    await this.repo.manager.transaction(async (manager) => {
      await manager.delete(AgentModelParams, {
        agent_id: agentId,
        scope_key: modelParamsScopeForVirtualModel(row.id),
      });
      await manager.delete(VirtualModel, { id: row.id, agent_id: agentId });
    });
    // Drops the virtual-model list and the model-params cache together.
    this.routingCache.invalidateAgent(agentId);
  }

  private async persist(
    agentId: string,
    tenantId: string,
    row: VirtualModel,
    catalog?: readonly DiscoveredModel[],
  ): Promise<VirtualModelView> {
    row.updated_at = new Date().toISOString();
    try {
      await this.repo.save(row);
    } catch (err) {
      if (isNameUniqueViolation(err)) throw duplicateName(row.name);
      throw err;
    }
    this.routingCache.invalidateAgent(agentId);
    return this.toView(agentId, tenantId, row, catalog);
  }

  private async toView(
    agentId: string,
    tenantId: string,
    row: VirtualModel,
    catalog?: readonly DiscoveredModel[],
  ): Promise<VirtualModelView> {
    const [view] = await this.toViews(agentId, tenantId, [row], catalog);
    return view;
  }

  /**
   * `shadows`, `context_length` and `routable` for every row from one catalog
   * snapshot plus the agent's credential rows, both loaded once (ADR 0004,
   * section 7): a request never reloads discovery or queries providers per
   * route. A route of a provider the agent no longer has (disconnected or
   * disabled) is unavailable, as in the proxy.
   */
  private async toViews(
    agentId: string,
    tenantId: string,
    stored: readonly VirtualModel[],
    snapshot?: readonly DiscoveredModel[],
  ): Promise<VirtualModelView[]> {
    // Rows from a write are read straight from the table: give links their chain.
    const rows: EffectiveVirtualModel[] = stored.some(
      (r) => r.global_id && !(r as EffectiveVirtualModel).global,
    )
      ? await this.effective(stored)
      : [...stored];
    const [catalog, providers, defaultTier] = await Promise.all([
      snapshot ?? this.catalog(agentId, tenantId),
      this.providerKeyService.getRouteProviderRecords(tenantId, agentId),
      rows.some((r) => r.continue_on_default) ? this.defaultTier(agentId) : null,
    ]);
    const routeSnapshot: RouteSnapshot = { catalog, providers };
    const contextLengths = await Promise.all(
      rows.map((row) => virtualModelContextLength(row, defaultTier, routeSnapshot)),
    );
    const routable = await Promise.all(
      rows.map((row) => virtualModelRoutable(row, defaultTier, routeSnapshot)),
    );
    return rows.map((row, i) => ({
      id: row.id,
      agent_id: row.agent_id,
      name: row.name,
      global_id: row.global_id ?? null,
      ...(row.global
        ? {
            global_name: row.global.name,
            global_disabled: !row.global.enabled,
            global_all_harnesses: row.global.all_harnesses,
          }
        : {}),
      sort_order: row.sort_order,
      enabled: row.link_enabled ?? row.enabled,
      override_route: row.override_route,
      fallback_routes: row.fallback_routes,
      continue_on_default: row.continue_on_default,
      response_mode: row.response_mode,
      output_modality: row.output_modality,
      capability_mode: row.capability_mode ?? DEFAULT_CAPABILITY_MODE,
      effort_fit: row.effort_fit ?? DEFAULT_EFFORT_FIT,
      decision_emulation_enabled: row.decision_emulation_enabled === true,
      decision_escalation_policy: row.decision_escalation_policy ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      shadows: computeShadows(row.name, catalog),
      context_length: contextLengths[i],
      routable: routable[i] && row.enabled,
      route_status: chainRouteStatus(row, routeSnapshot),
    }));
  }

  /** One discovery snapshot of the agent's catalog. */
  private catalog(agentId: string | undefined, tenantId: string): Promise<DiscoveredModel[]> {
    return this.discoveryService.getModelsForAgent(tenantId, agentId);
  }

  private async defaultTier(agentId: string): Promise<DefaultTierChainSource | null> {
    const tiers = await this.tierService.getTiers(agentId);
    return tiers.find((t) => t.tier === DEFAULT_TIER_SLOT) ?? null;
  }

  /**
   * Strict write-time validation (ADR 0004 review): the route must resolve to
   * exactly one model the agent's enabled providers offer, or the write is a
   * 400. An explicit (provider, authType) the catalog does not list is not
   * kept as given. A sent key label is then validated
   * (see validateKeyLabel).
   */
  private async resolveOverrideRoute(
    agentId: string | undefined,
    tenantId: string,
    input: VirtualModelRouteInput,
    available: readonly DiscoveredModel[],
  ): Promise<ModelRoute> {
    const model = typeof input?.model === 'string' ? input.model.trim() : '';
    if (!model) throw new BadRequestException('A primary model is required');
    const scope = { provider: input.provider, authType: input.authType };
    const resolution = resolveModelRoute(model, available, scope);
    if (!resolution.ok) {
      throw new BadRequestException(
        describeUnresolvedModel(model, resolution.reason, available, scope),
      );
    }
    return this.validateKeyLabel(agentId, tenantId, resolution.route, input.keyLabel);
  }

  /**
   * Strict fallback resolution with the 5-route cap. When `routes` lines up
   * with `models`, each entry resolves within whatever (provider, authType)
   * it carries and keeps its key label; otherwise each name resolves alone.
   * Create passes its route inputs here, which may carry a key label with no
   * provider. Every entry
   * is checked against the current catalog, previously stored ones included:
   * a new fallback the catalog does not offer is a 400. Entries already in
   * the chain are kept as stored (see the loop), so an out-of-service route
   * stays until the operator removes or disables it.
   */
  private async buildFallbackRoutes(
    agentId: string | undefined,
    tenantId: string,
    models: string[],
    routes: readonly VirtualModelRouteInput[] | undefined,
    available: readonly DiscoveredModel[],
    storedRoutes: readonly ModelRoute[] = [],
  ): Promise<ModelRoute[] | null> {
    if (!Array.isArray(models)) throw new BadRequestException('models must be an array');
    if (models.length > MAX_VIRTUAL_MODEL_FALLBACKS) {
      throw new BadRequestException(
        `A virtual model can have at most ${MAX_VIRTUAL_MODEL_FALLBACKS} fallbacks`,
      );
    }
    if (models.length === 0) return null;
    const aligned =
      Array.isArray(routes) &&
      routes.length === models.length &&
      routes.every((r, i) => r?.model === models[i]);
    const resolved: ModelRoute[] = [];
    const pool = [...storedRoutes];
    for (let i = 0; i < models.length; i++) {
      const model = typeof models[i] === 'string' ? models[i].trim() : '';
      const given = aligned ? routes![i] : undefined;
      // A route already in the chain is kept as stored, out of service or
      // disabled included: it was validated when added, and re-checking it
      // would make the chain impossible to edit while its model is gone.
      const kept = pool.findIndex((r) =>
        given ? storedMatchesInput(r, given) : r.model === model,
      );
      if (kept >= 0) {
        resolved.push(pool.splice(kept, 1)[0]);
        continue;
      }
      const resolution = model
        ? resolveModelRoute(model, available, {
            provider: given?.provider,
            authType: given?.authType,
          })
        : null;
      if (!resolution?.ok) throw new BadRequestException(describeUnresolvedFallback(models[i]));
      resolved.push(
        await this.validateKeyLabel(agentId, tenantId, resolution.route, given?.keyLabel),
      );
    }
    return resolved;
  }

  /**
   * Write-time key label check. A label the caller sent must name one of the
   * agent's keys for the route's (provider, authType), or the write is a 400;
   * it is stored with the key's own spelling. Without one the route is stored
   * with no label: the default key is picked per request (PR 2, as for
   * tiers), so changing a provider's default key later still applies.
   */
  private async validateKeyLabel(
    agentId: string | undefined,
    tenantId: string,
    route: ModelRoute,
    requested: string | null | undefined,
  ): Promise<ModelRoute> {
    const base: ModelRoute = {
      provider: route.provider,
      authType: route.authType,
      model: route.model,
    };
    const wanted = typeof requested === 'string' ? requested.trim() : '';
    if (!wanted) return base;
    const keys = await this.providerKeyService.getProviderKeys(
      tenantId,
      base.provider,
      base.authType,
      agentId,
    );
    // Exact label first. A case-insensitive match is accepted only when it is
    // the single one, so "Work" and "work" on one connection never resolve
    // to an arbitrary key.
    const exact = keys.find((k) => k.label === wanted);
    const folded = keys.filter((k) => k.label.toLowerCase() === wanted.toLowerCase());
    const match = exact ?? (folded.length === 1 ? folded[0] : undefined);
    if (!match && folded.length > 1) {
      throw new BadRequestException(
        `Provider key "${wanted}" matches several keys for ${base.provider} (${base.authType}); use the exact label`,
      );
    }
    if (!match) {
      throw new BadRequestException(
        `Provider key "${wanted}" is not connected for ${base.provider} (${base.authType}) on this agent`,
      );
    }
    return { ...base, keyLabel: match.label };
  }

  /**
   * Validates a whole chain as create does, for callers that store it
   * elsewhere. Without an agent the routes resolve against every connection
   * of the organization, which is how a global virtual model is written
   * (ADR 0019). Routes already in `stored` are kept as they are.
   */
  async resolveChain(
    agentId: string | undefined,
    tenantId: string,
    label: string,
    responseMode: ResponseMode,
    override: VirtualModelRouteInput | null | undefined,
    fallbacks: readonly VirtualModelRouteInput[] | null | undefined,
    stored?: { override_route: ModelRoute | null; fallback_routes: ModelRoute[] | null },
  ): Promise<{ override_route: ModelRoute | null; fallback_routes: ModelRoute[] | null }> {
    const catalog = await this.catalog(agentId, tenantId);
    const kept = stored?.override_route;
    const overrideRoute = !override
      ? null
      : kept && storedMatchesInput(kept, override)
        ? kept
        : await this.resolveOverrideRoute(agentId, tenantId, override, catalog);
    const inputs = fallbacks ?? [];
    const fallbackRoutes =
      inputs.length > 0
        ? await this.buildFallbackRoutes(
            agentId,
            tenantId,
            inputs.map((r) => r.model),
            inputs,
            catalog,
            stored?.fallback_routes ?? [],
          )
        : null;
    assertStreamableResponseMode(responseMode, label, overrideRoute, fallbackRoutes);
    return { override_route: overrideRoute, fallback_routes: fallbackRoutes };
  }

  /** A link's chain belongs to its global virtual model and is not written here. */
  private async findEditableOrThrow(agentId: string, id: string): Promise<VirtualModel> {
    const row = await this.findOrThrow(agentId, id);
    if (row.global_id) throw new ConflictException(LINKED_MESSAGE);
    return row;
  }

  private async findOrThrow(agentId: string, id: string): Promise<VirtualModel> {
    const row = await this.repo.findOne({ where: { id, agent_id: agentId } });
    if (!row) throw new NotFoundException('Virtual model not found');
    return row;
  }

  private validateName(raw: unknown): string {
    const result = validateVirtualModelName(raw);
    if (!result.ok) throw new BadRequestException(result.error);
    return result.name;
  }

  private validateResponseMode(raw: unknown): ResponseMode {
    if (raw === undefined || raw === null) return DEFAULT_RESPONSE_MODE;
    if (!isResponseMode(raw)) throw new BadRequestException('Invalid response_mode');
    return raw;
  }

  private validateCapabilityMode(raw: unknown): CapabilityMode {
    if (raw === undefined || raw === null) return DEFAULT_CAPABILITY_MODE;
    if (!isCapabilityMode(raw)) throw new BadRequestException('Invalid capability_mode');
    return raw;
  }

  private validateEffortFit(raw: unknown): EffortFit {
    if (raw === undefined || raw === null) return DEFAULT_EFFORT_FIT;
    if (!isEffortFit(raw)) throw new BadRequestException('Invalid effort_fit');
    return raw;
  }

  private validateOutputModality(raw: unknown): OutputModality {
    if (raw === undefined || raw === null) return DEFAULT_OUTPUT_MODALITY;
    if (!isOutputModality(raw)) throw new BadRequestException('Invalid output_modality');
    return raw;
  }

  /** Disabled rows hold their name too (ADR 0004, section 3). */
  private assertNameAvailable(existing: readonly VirtualModel[], name: string): void {
    const lower = name.toLowerCase();
    if (existing.some((row) => row.name.toLowerCase() === lower)) throw duplicateName(name);
  }
}
