import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  DEFAULT_CAPABILITY_MODE,
  DEFAULT_EFFORT_FIT,
  DEFAULT_OUTPUT_MODALITY,
  DEFAULT_RESPONSE_MODE,
  modelParamsScopeForVirtualModel,
  validateVirtualModelName,
  type CapabilityMode,
  type DecisionEscalationPolicy,
  type EffortFit,
  type GlobalVirtualModelLink,
  type GlobalVirtualModelView,
  type OutputModality,
  type ResponseMode,
  type VirtualModelRouteInput,
  type VirtualModelView,
} from 'thinker-shared';
import { Agent } from '../../entities/agent.entity';
import { AgentModelParams } from '../../entities/agent-model-params.entity';
import { GlobalVirtualModel } from '../../entities/global-virtual-model.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import { ProviderKeyService } from '../routing-core/provider-key.service';
import { RoutingCacheService } from '../routing-core/routing-cache.service';
import { chainRouteStatus, type RouteSnapshot } from './virtual-model-chain';
import { freeAlias, VirtualModelService } from './virtual-model.service';

export interface GlobalVirtualModelInput {
  name?: string;
  enabled?: boolean;
  all_harnesses?: boolean;
  override_route?: VirtualModelRouteInput | null;
  fallback_routes?: VirtualModelRouteInput[] | null;
  continue_on_default?: boolean;
  response_mode?: ResponseMode;
  output_modality?: OutputModality;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  decision_emulation_enabled?: boolean;
  decision_escalation_policy?: DecisionEscalationPolicy | null;
  /** Names of the harnesses to link (create), or the whole linked set (update). */
  agents?: string[];
}

function duplicateName(name: string): ConflictException {
  return new ConflictException(`A global virtual model named "${name}" already exists`);
}

/**
 * Global virtual models (ADR 0019): a chain defined once per organization and
 * used by harnesses through links. Routes are validated against every
 * connection of the organization, not one harness's enabled providers. Every
 * write drops the routing caches of the linked harnesses.
 */
@Injectable()
export class GlobalVirtualModelService {
  constructor(
    @InjectRepository(GlobalVirtualModel)
    private readonly repo: Repository<GlobalVirtualModel>,
    @InjectRepository(VirtualModel)
    private readonly linkRepo: Repository<VirtualModel>,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
    private readonly virtualModelService: VirtualModelService,
    private readonly routingCache: RoutingCacheService,
    private readonly discoveryService: ModelDiscoveryService,
    private readonly providerKeyService: ProviderKeyService,
  ) {}

  async list(tenantId: string): Promise<GlobalVirtualModelView[]> {
    const rows = (await this.repo.find({ where: { tenant_id: tenantId } })).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    if (rows.length === 0) return [];
    if (rows.some((r) => r.all_harnesses)) await this.syncAllHarnesses(tenantId);
    return this.toViews(tenantId, rows);
  }

  async create(tenantId: string, input: GlobalVirtualModelInput): Promise<GlobalVirtualModelView> {
    const name = this.validateName(input.name);
    await this.assertNameAvailable(tenantId, name);
    const responseMode = input.response_mode ?? DEFAULT_RESPONSE_MODE;
    const chain = await this.virtualModelService.resolveChain(
      undefined,
      tenantId,
      `global virtual model "${name}"`,
      responseMode,
      input.override_route,
      input.fallback_routes,
    );
    const now = new Date().toISOString();
    const row = Object.assign(new GlobalVirtualModel(), {
      id: randomUUID(),
      tenant_id: tenantId,
      name,
      enabled: input.enabled ?? true,
      all_harnesses: input.all_harnesses === true,
      ...chain,
      continue_on_default: input.continue_on_default ?? false,
      response_mode: responseMode,
      output_modality: input.output_modality ?? DEFAULT_OUTPUT_MODALITY,
      capability_mode: input.capability_mode ?? DEFAULT_CAPABILITY_MODE,
      effort_fit: input.effort_fit ?? DEFAULT_EFFORT_FIT,
      decision_emulation_enabled: input.decision_emulation_enabled === true,
      decision_escalation_policy: input.decision_escalation_policy ?? null,
      created_at: now,
      updated_at: now,
    });
    await this.repo.insert(row);
    if (input.agents?.length) await this.applyLinks(tenantId, row, input.agents, false);
    if (row.all_harnesses) await this.syncAllHarnesses(tenantId);
    return this.toView(tenantId, row);
  }

  async update(
    tenantId: string,
    id: string,
    input: GlobalVirtualModelInput,
  ): Promise<GlobalVirtualModelView> {
    const row = await this.findOrThrow(tenantId, id);
    if (input.name !== undefined) {
      const name = this.validateName(input.name);
      if (name.toLowerCase() !== row.name.toLowerCase()) {
        await this.assertNameAvailable(tenantId, name);
      }
      row.name = name;
    }
    if (input.response_mode !== undefined) row.response_mode = input.response_mode;
    const chain = await this.virtualModelService.resolveChain(
      undefined,
      tenantId,
      `global virtual model "${row.name}"`,
      row.response_mode,
      input.override_route !== undefined ? input.override_route : row.override_route,
      input.fallback_routes !== undefined ? input.fallback_routes : row.fallback_routes,
      row,
    );
    row.override_route = chain.override_route;
    row.fallback_routes = chain.fallback_routes;
    if (input.enabled !== undefined) row.enabled = input.enabled === true;
    if (input.all_harnesses !== undefined) row.all_harnesses = input.all_harnesses === true;
    if (input.continue_on_default !== undefined) {
      row.continue_on_default = input.continue_on_default === true;
    }
    if (input.output_modality !== undefined) row.output_modality = input.output_modality;
    if (input.capability_mode !== undefined) row.capability_mode = input.capability_mode;
    if (input.effort_fit !== undefined) row.effort_fit = input.effort_fit;
    if (input.decision_emulation_enabled !== undefined) {
      row.decision_emulation_enabled = input.decision_emulation_enabled === true;
    }
    if (input.decision_escalation_policy !== undefined) {
      row.decision_escalation_policy = input.decision_escalation_policy;
    }
    row.updated_at = new Date().toISOString();
    await this.repo.save(row);
    if (input.agents !== undefined) await this.applyLinks(tenantId, row, input.agents, true);
    if (row.all_harnesses) await this.syncAllHarnesses(tenantId);
    await this.invalidateLinked(row.id);
    return this.toView(tenantId, row);
  }

  /** Deletes the global virtual model, its links and the links' model params. */
  async delete(tenantId: string, id: string): Promise<void> {
    const row = await this.findOrThrow(tenantId, id);
    const links = await this.linkRepo.find({ where: { global_id: row.id } });
    await this.repo.manager.transaction(async (manager) => {
      for (const link of links) {
        await manager.delete(AgentModelParams, {
          agent_id: link.agent_id,
          scope_key: modelParamsScopeForVirtualModel(link.id),
        });
      }
      await manager.delete(VirtualModel, { global_id: row.id });
      await manager.delete(GlobalVirtualModel, { id: row.id, tenant_id: tenantId });
    });
    for (const link of links) this.routingCache.invalidateAgent(link.agent_id);
  }

  /** Links one harness, under the global name or the given alias. */
  async link(agent: Agent, globalId: string, alias?: string): Promise<VirtualModelView> {
    const global = await this.findOrThrow(agent.tenant_id, globalId);
    const siblings = await this.linkRepo.find({ where: { agent_id: agent.id } });
    if (siblings.some((r) => r.global_id === global.id)) {
      throw new ConflictException(`"${global.name}" is already linked to this harness`);
    }
    const name = this.validateName(alias?.trim() ? alias : global.name);
    if (siblings.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      throw new ConflictException(
        `A virtual model named "${name}" already exists on this harness: link it under another name`,
      );
    }
    await this.insertLink(agent, global, name, true, siblings);
    this.routingCache.invalidateAgent(agent.id);
    return this.viewOf(agent, global.id);
  }

  /**
   * Turns a harness's own virtual model into a global one with the same name
   * and chain, and leaves a link in its place. Per-model params of the local
   * one are dropped: a global chain uses the defaults.
   */
  async promote(agent: Agent, virtualModelId: string): Promise<VirtualModelView> {
    const row = await this.linkRepo.findOne({
      where: { id: virtualModelId, agent_id: agent.id },
    });
    if (!row) throw new NotFoundException('Virtual model not found');
    if (row.global_id) throw new ConflictException('This virtual model is already linked');
    await this.assertNameAvailable(agent.tenant_id, row.name);
    const now = new Date().toISOString();
    const global = Object.assign(new GlobalVirtualModel(), {
      id: randomUUID(),
      tenant_id: agent.tenant_id,
      name: row.name,
      enabled: true,
      all_harnesses: false,
      override_route: row.override_route,
      fallback_routes: row.fallback_routes,
      continue_on_default: row.continue_on_default,
      response_mode: row.response_mode,
      output_modality: row.output_modality,
      capability_mode: row.capability_mode ?? DEFAULT_CAPABILITY_MODE,
      effort_fit: row.effort_fit ?? DEFAULT_EFFORT_FIT,
      decision_emulation_enabled: row.decision_emulation_enabled === true,
      decision_escalation_policy: row.decision_escalation_policy ?? null,
      created_at: now,
      updated_at: now,
    });
    await this.repo.manager.transaction(async (manager) => {
      await manager.insert(GlobalVirtualModel, global);
      await manager.update(
        VirtualModel,
        { id: row.id, agent_id: agent.id },
        {
          global_id: global.id,
          override_route: null,
          fallback_routes: null,
          continue_on_default: false,
          updated_at: now,
        },
      );
      await manager.delete(AgentModelParams, {
        agent_id: agent.id,
        scope_key: modelParamsScopeForVirtualModel(row.id),
      });
    });
    this.routingCache.invalidateAgent(agent.id);
    return this.viewOf(agent, global.id);
  }

  /** Turns a link into the harness's own virtual model with a copy of the chain. */
  async detach(agent: Agent, linkId: string): Promise<VirtualModelView> {
    const row = await this.linkRepo.findOne({ where: { id: linkId, agent_id: agent.id } });
    if (!row) throw new NotFoundException('Virtual model not found');
    if (!row.global_id) throw new ConflictException('This virtual model is not linked');
    const global = await this.findOrThrow(agent.tenant_id, row.global_id);
    if (global.all_harnesses) {
      throw new ConflictException(
        `"${global.name}" is linked to every harness: disable it here instead of converting it`,
      );
    }
    await this.linkRepo.update(
      { id: row.id, agent_id: agent.id },
      {
        global_id: null,
        override_route: global.override_route,
        fallback_routes: global.fallback_routes,
        continue_on_default: global.continue_on_default,
        response_mode: global.response_mode,
        output_modality: global.output_modality,
        capability_mode: global.capability_mode,
        effort_fit: global.effort_fit,
        decision_emulation_enabled: global.decision_emulation_enabled,
        decision_escalation_policy: global.decision_escalation_policy,
        updated_at: new Date().toISOString(),
      },
    );
    this.routingCache.invalidateAgent(agent.id);
    const views = await this.virtualModelService.listViews(agent.id, agent.tenant_id);
    return views.find((v) => v.id === row.id)!;
  }

  private async viewOf(agent: Agent, globalId: string): Promise<VirtualModelView> {
    const views = await this.virtualModelService.listViews(agent.id, agent.tenant_id);
    return views.find((v) => v.global_id === globalId)!;
  }

  /**
   * Links the named harnesses. With `exact`, harnesses outside the list lose
   * their link, unless the model is linked to every harness. A name already
   * taken on a harness gives a disabled link under another alias.
   */
  private async applyLinks(
    tenantId: string,
    global: GlobalVirtualModel,
    agentNames: readonly string[],
    exact: boolean,
  ): Promise<void> {
    if (!Array.isArray(agentNames)) throw new BadRequestException('agents must be an array');
    const agents = agentNames.length
      ? await this.agentRepo.find({
          where: { tenant_id: tenantId, name: In([...agentNames]), deleted_at: IsNull() },
        })
      : [];
    const unknown = agentNames.filter((n) => !agents.some((a) => a.name === n));
    if (unknown.length > 0) {
      throw new BadRequestException(`Unknown harness: ${unknown.join(', ')}`);
    }
    const links = await this.linkRepo.find({ where: { global_id: global.id } });
    const wanted = new Set(agents.map((a) => a.id));
    for (const agent of agents) {
      if (links.some((l) => l.agent_id === agent.id)) continue;
      const siblings = await this.linkRepo.find({ where: { agent_id: agent.id } });
      const { name, conflict } = freeAlias(
        global.name,
        new Set(siblings.map((r) => r.name.toLowerCase())),
      );
      await this.insertLink(agent, global, name, !conflict, siblings);
      this.routingCache.invalidateAgent(agent.id);
    }
    if (!exact || global.all_harnesses) return;
    for (const link of links) {
      if (wanted.has(link.agent_id)) continue;
      await this.repo.manager.transaction(async (manager) => {
        await manager.delete(AgentModelParams, {
          agent_id: link.agent_id,
          scope_key: modelParamsScopeForVirtualModel(link.id),
        });
        await manager.delete(VirtualModel, { id: link.id });
      });
      this.routingCache.invalidateAgent(link.agent_id);
    }
  }

  private async insertLink(
    agent: Agent,
    global: GlobalVirtualModel,
    name: string,
    enabled: boolean,
    siblings: readonly VirtualModel[],
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.linkRepo.insert(
      Object.assign(new VirtualModel(), {
        id: randomUUID(),
        tenant_id: agent.tenant_id,
        agent_id: agent.id,
        name,
        global_id: global.id,
        sort_order: siblings.reduce((max, r) => (r.sort_order > max ? r.sort_order : max), -1) + 1,
        enabled,
        override_route: null,
        fallback_routes: null,
        created_at: now,
        updated_at: now,
      }),
    );
  }

  /** Gives every harness of the organization its missing all-harness links. */
  private async syncAllHarnesses(tenantId: string): Promise<void> {
    const agents = await this.agentRepo.find({
      where: { tenant_id: tenantId, deleted_at: IsNull(), is_playground: false },
    });
    for (const agent of agents) {
      const before = (await this.linkRepo.count({ where: { agent_id: agent.id } })) ?? 0;
      await this.virtualModelService.ensureAllHarnessLinks(agent.id);
      const after = (await this.linkRepo.count({ where: { agent_id: agent.id } })) ?? 0;
      if (after !== before) this.routingCache.invalidateAgent(agent.id);
    }
  }

  private async invalidateLinked(globalId: string): Promise<void> {
    const links = await this.linkRepo.find({ where: { global_id: globalId } });
    for (const link of links) this.routingCache.invalidateAgent(link.agent_id);
  }

  private async toView(tenantId: string, row: GlobalVirtualModel): Promise<GlobalVirtualModelView> {
    const [view] = await this.toViews(tenantId, [row]);
    return view;
  }

  private async toViews(
    tenantId: string,
    rows: readonly GlobalVirtualModel[],
  ): Promise<GlobalVirtualModelView[]> {
    const [catalog, providers, links] = await Promise.all([
      this.discoveryService.getModelsForAgent(tenantId),
      this.providerKeyService.getRouteProviderRecords(tenantId),
      this.linkRepo.find({ where: { global_id: In(rows.map((r) => r.id)) } }),
    ]);
    const agentIds = [...new Set(links.map((l) => l.agent_id))];
    const agents = new Map(
      (agentIds.length ? await this.agentRepo.find({ where: { id: In(agentIds) } }) : []).map(
        (a) => [a.id, a],
      ),
    );
    const snapshot: RouteSnapshot = { catalog, providers };
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      enabled: row.enabled,
      all_harnesses: row.all_harnesses,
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
      route_status: chainRouteStatus(row, snapshot),
      links: links
        .filter((l) => l.global_id === row.id && agents.has(l.agent_id))
        .map((l): GlobalVirtualModelLink => {
          const agent = agents.get(l.agent_id)!;
          return {
            link_id: l.id,
            agent_id: agent.id,
            agent_name: agent.name,
            agent_display_name: agent.display_name,
            alias: l.name,
            enabled: l.enabled,
          };
        })
        .sort((a, b) => a.agent_name.localeCompare(b.agent_name)),
    }));
  }

  private async findOrThrow(tenantId: string, id: string): Promise<GlobalVirtualModel> {
    const row = await this.repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!row) throw new NotFoundException('Global virtual model not found');
    return row;
  }

  private validateName(raw: unknown): string {
    const result = validateVirtualModelName(raw);
    if (!result.ok) throw new BadRequestException(result.error);
    return result.name;
  }

  private async assertNameAvailable(tenantId: string, name: string): Promise<void> {
    const rows = await this.repo.find({ where: { tenant_id: tenantId } });
    if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw duplicateName(name);
  }
}
