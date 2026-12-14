import { Injectable, Logger } from '@nestjs/common';
import { TierService } from '../routing-core/tier.service';
import { ProviderKeyService } from '../routing-core/provider-key.service';
import { RoutingCacheService } from '../routing-core/routing-cache.service';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import {
  buildVirtualModelChain,
  type VirtualModelChainEntry,
} from '../virtual-models/virtual-model-chain';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import {
  readAutoAssignedRoute,
  servingFallbackRoutes,
  readOverrideRoute,
  routeMatches,
} from '../routing-core/route-helpers';
import { effectiveRoutesForResponseMode } from '../routing-core/response-mode-guard';
import { ResolveResponse, RouteParamsScope } from '../dto/resolve-response';
import {
  DEFAULT_CAPABILITY_MODE,
  DEFAULT_EFFORT_FIT,
  DEFAULT_RESPONSE_MODE,
  DEFAULT_OUTPUT_MODALITY,
  DEFAULT_TIER_SLOT,
} from 'thinker-shared';
import type { ModelRoute, ResponseMode, OutputModality, TierSlot } from 'thinker-shared';
import type { TierAssignment } from '../../entities/tier-assignment.entity';

interface ResolvedRouteChain {
  primaryRoute: ModelRoute | null;
  fallbackRoutes: ModelRoute[] | null;
  /**
   * The model named by a pinned override that could not be resolved even
   * though its own provider connection exists. Surfaces M302 at the proxy
   * instead of the neutral M101, which misreads a missing model as missing
   * configuration.
   */
  unavailableOverrideModel: string | null;
}

@Injectable()
export class ResolveService {
  private readonly logger = new Logger(ResolveService.name);

  constructor(
    private readonly tierService: TierService,
    private readonly providerKeyService: ProviderKeyService,
    private readonly discoveryService: ModelDiscoveryService,
    private readonly routingCache: RoutingCacheService,
    private readonly virtualModelService: VirtualModelService,
  ) {
    // Bridge the central routing-cache invalidation to the discovered-model
    // cache. Every provider mutation already calls routingCache.invalidateAgent;
    // forwarding it here keeps ModelDiscoveryService's per-agent model cache
    // fresh without a cross-module dependency (which would cycle).
    this.routingCache.addInvalidationListener((agentId) =>
      this.discoveryService.invalidate(agentId),
    );
    this.routingCache.addTenantInvalidationListener((tenantId) =>
      this.discoveryService.invalidateTenant(tenantId),
    );
    // The other way around: a refreshed local server changes what routing cached.
    this.discoveryService.onLocalServerChanged((tenantId) =>
      this.routingCache.invalidateTenant(tenantId),
    );
  }

  /**
   * Automatic routing for `auto`: always the Default tier (ADR 0018). Virtual
   * models are resolved by the proxy as a step of its own before this
   * (ADR 0004, section 5).
   */
  async resolveAuto(agentId: string, tenantId: string): Promise<ResolveResponse> {
    return this.resolveForTier(agentId, tenantId, DEFAULT_TIER_SLOT);
  }

  async resolveForTier(
    agentId: string,
    tenantId: string,
    tier: TierSlot,
  ): Promise<ResolveResponse> {
    const reason = 'default' as const;
    const tiers = await this.tierService.getTiers(agentId);
    const assignment = tiers.find((t) => t.tier === tier);

    if (!assignment) {
      return {
        tier,
        route: null,
        fallback_routes: null,
        output_modality: DEFAULT_OUTPUT_MODALITY,
        response_mode: DEFAULT_RESPONSE_MODE,
        confidence: 1,
        score: 0,
        reason,
        no_route_detail: noRouteDetail(tier, undefined),
      };
    }

    const outputModality = outputModalityFor(assignment);
    const responseMode = responseModeFor(assignment);
    const fallbackRoutes = servingFallbackRoutes(assignment);
    const routeChain = await this.buildResolvedRouteChain(
      agentId,
      tenantId,
      assignment,
      fallbackRoutes,
    );
    const effectiveRoutes = effectiveRoutesForResponseMode(
      responseMode,
      routeChain.primaryRoute,
      routeChain.fallbackRoutes,
    );
    return {
      tier,
      route: effectiveRoutes.primaryRoute,
      fallback_routes: effectiveRoutes.fallbackRoutes,
      output_modality: outputModality,
      response_mode: responseMode,
      confidence: 1,
      score: 0,
      reason,
      override_model_unavailable: effectiveRoutes.primaryRoute
        ? undefined
        : (routeChain.unavailableOverrideModel ?? undefined),
      no_route_detail: effectiveRoutes.primaryRoute ? undefined : noRouteDetail(tier, assignment),
    };
  }

  /**
   * Step 1 of the proxy precedence (ADR 0004, section 5): the enabled virtual
   * model of this agent whose name equals `requestedModel`, ignoring case and
   * with no other normalization. Returns null when none matches, so the
   * caller moves on to auto/explicit routing.
   *
   * A match never falls through: with no route left, the result carries
   * `virtual_model_unavailable` (M301 at the proxy).
   */
  async resolveVirtualModel(
    agentId: string,
    tenantId: string,
    requestedModel: string,
  ): Promise<ResolveResponse | null> {
    const wanted = requestedModel.toLowerCase();
    const rows = await this.virtualModelService.list(agentId);
    const match = rows.find(
      (row) =>
        row.enabled &&
        row.agent_id === agentId &&
        row.tenant_id === tenantId &&
        row.name.toLowerCase() === wanted,
    );
    if (!match) return null;

    const defaultTier = match.continue_on_default
      ? ((await this.tierService.getTiers(agentId)).find((t) => t.tier === DEFAULT_TIER_SLOT) ??
        null)
      : null;
    const defaultOverride = defaultTier ? readOverrideRoute(defaultTier) : null;
    // One default-key lookup per (provider, authType) for the whole request:
    // chain routes often share a connection, and the Default override is
    // normalized again below.
    const keyLabels = new Map<string, Promise<ModelRoute>>();
    const normalize = (route: ModelRoute): Promise<ModelRoute> => {
      if (route.keyLabel) return Promise.resolve(route);
      const key = `${route.provider}\u0000${route.authType ?? ''}`;
      let labelled = keyLabels.get(key);
      if (!labelled) {
        labelled = this.enrichRouteKeyLabel(agentId, tenantId, route);
        keyLabels.set(key, labelled);
      }
      return labelled.then((r) => (r.keyLabel ? { ...route, keyLabel: r.keyLabel } : route));
    };
    let defaultOverrideAvailable = false;
    const chain = await buildVirtualModelChain(match, defaultTier, {
      normalize,
      isDefaultOverrideAvailable: async (route) => {
        defaultOverrideAvailable = await this.providerKeyService.isRouteAvailable(
          tenantId,
          route,
          agentId,
        );
        return defaultOverrideAvailable;
      },
    });
    const normalizedDefaultOverride =
      defaultOverride && defaultOverrideAvailable ? await normalize(defaultOverride) : null;

    // Availability (section 4, steps 1 and 2). The virtual's own routes pass
    // the route-aware availability check. The Default part follows buildResolvedRouteChain:
    // an available override heads it, otherwise the first route with
    // credentials does, and the routes after that head pass the same check as
    // the virtual's own routes. Independent checks run concurrently; only the
    // search for the Default head is sequential, since each step depends on
    // the previous one. Results are read back in chain order.
    const isAvailable = (route: ModelRoute) =>
      this.providerKeyService.isRouteAvailable(tenantId, route, agentId);
    const ownChecks = chain.filter((e) => !e.fromDefault).map((e) => isAvailable(e.route));
    const defaultEntries = chain.filter((e) => e.fromDefault);
    const defaultChecks = (async (): Promise<boolean[]> => {
      const results: boolean[] = [];
      let i = 0;
      for (; i < defaultEntries.length; i++) {
        const route = defaultEntries[i].route;
        const ok =
          (normalizedDefaultOverride !== null && routeMatches(route, normalizedDefaultOverride)) ||
          (await this.providerKeyService.hasRouteCredentials(tenantId, route, agentId));
        results.push(ok);
        if (ok) break;
      }
      const after = await Promise.all(defaultEntries.slice(i + 1).map((e) => isAvailable(e.route)));
      return [...results, ...after];
    })();
    const [ownResults, defaultResults] = await Promise.all([Promise.all(ownChecks), defaultChecks]);

    const available: VirtualModelChainEntry[] = [];
    let ownIndex = 0;
    let defaultIndex = 0;
    for (const entry of chain) {
      const ok = entry.fromDefault ? defaultResults[defaultIndex++] : ownResults[ownIndex++];
      if (ok) {
        available.push(entry);
        continue;
      }
      this.logger.warn(
        `Virtual model "${match.name}" route ${entry.route.provider}/${entry.route.model} ` +
          `is unavailable for agent=${agentId}` +
          (entry.fromDefault ? ' (from the Default tier)' : '') +
          ' — skipping it',
      );
    }

    // Transport filter with the virtual's own response mode, over the whole
    // chain (section 4, step 4). It keeps the route objects, so the scope of
    // each surviving route is read back from its entry.
    const responseMode = responseModeFor(match);
    const outputModality = outputModalityFor(match);
    const [primary, ...rest] = available.map((e) => e.route);
    const effective = effectiveRoutesForResponseMode(responseMode, primary, rest);
    const effectiveEntries = (
      effective.primaryRoute ? [effective.primaryRoute, ...(effective.fallbackRoutes ?? [])] : []
    ).map((route) => available.find((e) => e.route === route)!);
    const scopes: RouteParamsScope[] = effectiveEntries.map((e) => ({
      route: e.route,
      paramsScope: e.paramsScope,
    }));

    this.logger.debug(
      `Virtual model "${match.name}" matched for agent=${agentId}: ` +
        `${effectiveEntries.length} route(s), ` +
        `${effectiveEntries.filter((e) => e.fromDefault).length} from the Default tier`,
    );

    const base = {
      tier: DEFAULT_TIER_SLOT,
      output_modality: outputModality,
      response_mode: responseMode,
      confidence: 1,
      score: 0,
      reason: 'virtual-model' as const,
      virtual_model_id: match.id,
      virtual_model_name: match.name,
      capability_mode: match.capability_mode ?? DEFAULT_CAPABILITY_MODE,
      effort_fit: match.effort_fit ?? DEFAULT_EFFORT_FIT,
    };
    if (!effective.primaryRoute) {
      return {
        ...base,
        route: null,
        fallback_routes: null,
        virtual_model_unavailable: match.name,
        virtual_model_continues_on_default: match.continue_on_default,
      };
    }
    return {
      ...base,
      route: effective.primaryRoute,
      fallback_routes: effective.fallbackRoutes?.length ? effective.fallbackRoutes : null,
      route_params_scopes: scopes,
    };
  }

  /**
   * Build the resolved route chain for a tier assignment. Explicit overrides
   * retain the full model-aware availability check. Automatic and fallback
   * candidates use the provider-key cache instead: the proxy needs the same
   * key before forwarding, so this prevents stale disconnected providers from
   * becoming primary without adding a separate model-discovery query to the
   * gateway path. When nothing has usable credentials, the proxy gets a null
   * route and returns the neutral M101 instead of M100 (#2494).
   */
  private async buildResolvedRouteChain(
    agentId: string,
    tenantId: string,
    assignment: TierAssignment,
    fallbackRoutes: ModelRoute[] | null,
  ): Promise<ResolvedRouteChain> {
    const override = readOverrideRoute(assignment);
    // Legacy reads go through the shared helper so the "auto_assigned_route is
    // honored when override is empty" semantics stay in lockstep with
    // TierService.hasRoutableTier / effectiveRoute (see route-helpers.ts).
    const autoAssigned = readAutoAssignedRoute(assignment);

    if (override && (await this.providerKeyService.isRouteAvailable(tenantId, override, agentId))) {
      return {
        primaryRoute: await this.enrichRouteKeyLabel(agentId, tenantId, override),
        fallbackRoutes,
        unavailableOverrideModel: null,
      };
    }

    // A configured override whose model the connection no longer offers still
    // gets a fallback/auto route below. When none of those has credentials,
    // name the override model so the proxy can return M302: M101 ("no providers
    // are set up") misreads a model that is missing at this client version as
    // missing configuration. Only flag it when the override's own connection
    // exists, so a genuinely unconfigured agent keeps the neutral M101 (#2494).
    let unavailableOverrideModel: string | null = null;
    if (override) {
      this.logger.warn(
        `Override ${override.model} unavailable for agent=${agentId} — ` +
          `falling back to configured routes`,
      );
      if (await this.providerKeyService.hasRouteCredentials(tenantId, override, agentId)) {
        unavailableOverrideModel = override.model;
      }
    }

    // An orphaned override walks its fallbacks before the legacy auto-assigned
    // route; a tier with no override starts from the auto-assigned route.
    const candidates = override
      ? [...(fallbackRoutes ?? []), ...(autoAssigned ? [autoAssigned] : [])]
      : [...(autoAssigned ? [autoAssigned] : []), ...(fallbackRoutes ?? [])];
    for (let i = 0; i < candidates.length; i++) {
      if (await this.providerKeyService.hasRouteCredentials(tenantId, candidates[i], agentId)) {
        const rest = candidates.slice(i + 1);
        return {
          primaryRoute: await this.enrichRouteKeyLabel(agentId, tenantId, candidates[i]),
          fallbackRoutes: rest.length > 0 ? rest : null,
          unavailableOverrideModel: null,
        };
      }
    }
    return { primaryRoute: null, fallbackRoutes: null, unavailableOverrideModel };
  }

  /**
   * Public so the proxy can pin an explicit-model route the same way the
   * automatic path pins a tier route.
   *
   * A request that names a concrete model bypasses tier resolution entirely,
   * so it never sees the connection the operator pinned on the default tier.
   * With two connections for one provider that means the *first* key wins and
   * the pin is silently ignored. Adopt the default tier's `override_route`
   * label when that override addresses the same (provider, authType) as the
   * resolved route, then fall back to the default-connection label.
   */
  async pinRouteKeyLabel(
    agentId: string,
    tenantId: string,
    route: ModelRoute,
  ): Promise<ModelRoute> {
    if (route.keyLabel) return route;
    const pinned = await this.defaultTierKeyLabel(agentId, route);
    if (pinned) return { ...route, keyLabel: pinned };
    return this.enrichRouteKeyLabel(agentId, tenantId, route);
  }

  /**
   * The default tier's pinned connection label when its override addresses the
   * same connection family as `route`. A pin only carries over when both the
   * provider and the auth mode match — the same label on a different auth
   * mode is a different `tenant_providers` row.
   */
  private async defaultTierKeyLabel(
    agentId: string,
    route: ModelRoute,
  ): Promise<string | undefined> {
    const tiers = await this.tierService.getTiers(agentId);
    const assignment = tiers.find((t) => t.tier === DEFAULT_TIER_SLOT);
    const override = assignment ? readOverrideRoute(assignment) : null;
    if (!override?.keyLabel) return undefined;
    if (override.provider.toLowerCase() !== route.provider.toLowerCase()) return undefined;
    if (override.authType !== route.authType) return undefined;
    return override.keyLabel;
  }

  /**
   * Fill in `route.keyLabel` from the tenant's default (priority-0) key for
   * (route.provider, route.authType) when the route doesn't already pin a
   * specific label. The proxy needs a concrete keyLabel to pick the right row
   * in `tenant_providers`; without this, multi-key users would always hit the
   * first key instead of the default key for the selected auth mode.
   *
   * authType is taken from the route itself, not from any assignment-level
   * legacy field. Public so virtual-model chains normalize their routes with
   * it before deduplicating (ADR 0004, section 4).
   */
  async enrichRouteKeyLabel(
    agentId: string,
    tenantId: string,
    route: ModelRoute,
  ): Promise<ModelRoute> {
    if (route.keyLabel) return route;
    const label = await this.providerKeyService.getDefaultKeyLabel(
      tenantId,
      route.provider,
      route.authType,
      agentId,
    );
    return label ? { ...route, keyLabel: label } : route;
  }
}

/** Explain an empty route for M101. */
function noRouteDetail(tier: TierSlot, assignment: TierAssignment | undefined): string {
  const override = assignment ? readOverrideRoute(assignment) : null;
  if (override) {
    return (
      `The ${tier} tier points at "${override.model}", but its provider is not ` +
      `connected or not enabled for this agent.`
    );
  }
  return `"auto" uses the default tier, which has no model set.`;
}

function outputModalityFor(row: { output_modality?: OutputModality | null }): OutputModality {
  return row.output_modality ?? DEFAULT_OUTPUT_MODALITY;
}

function responseModeFor(row: { response_mode?: ResponseMode | null }): ResponseMode {
  return row.response_mode ?? DEFAULT_RESPONSE_MODE;
}
