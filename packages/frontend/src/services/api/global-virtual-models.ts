import { fetchJson, fetchMutate } from './core.js';
import type { AvailableModel, CustomProviderData, RoutingProvider } from './routing.js';
import type { VirtualModel } from './virtual-models.js';
import type {
  CapabilityMode,
  EffortFit,
  GlobalVirtualModelView,
  ResponseMode,
  VirtualModelRouteInput,
} from 'thinker-shared';

/**
 * Admin API for global virtual models (ADR 0019): one chain per organization,
 * used by harnesses through links.
 */
export type GlobalVirtualModel = GlobalVirtualModelView;

export interface GlobalVirtualModelInput {
  name?: string;
  enabled?: boolean;
  all_harnesses?: boolean;
  override_route?: VirtualModelRouteInput | null;
  fallback_routes?: VirtualModelRouteInput[];
  continue_on_default?: boolean;
  response_mode?: ResponseMode;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  /** Names of the linked harnesses: the whole set on update. */
  agents?: string[];
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const BASE = '/global-virtual-models';

export function listGlobalVirtualModels() {
  return fetchJson<GlobalVirtualModel[]>(BASE, undefined, { cache: false });
}

export function createGlobalVirtualModel(input: GlobalVirtualModelInput, silent = false) {
  return fetchMutate<GlobalVirtualModel>(
    BASE,
    { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(input) },
    { silent },
  );
}

export function updateGlobalVirtualModel(
  id: string,
  input: GlobalVirtualModelInput,
  silent = false,
) {
  return fetchMutate<GlobalVirtualModel>(
    `${BASE}/${encodeURIComponent(id)}`,
    { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(input) },
    { silent },
  );
}

export function deleteGlobalVirtualModel(id: string) {
  return fetchMutate(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Every model of the organization's connections, whatever each harness enabled. */
export function getTenantAvailableModels() {
  return fetchJson<AvailableModel[]>('/routing/available-models');
}

export function getTenantProviders() {
  return fetchJson<RoutingProvider[]>('/routing/providers');
}

export function getTenantCustomProviders() {
  return fetchJson<CustomProviderData[]>('/routing/custom-providers', undefined, { cache: false });
}

/** A global virtual model in the shape the chain card and the edit window take. */
export function asVirtualModel(g: GlobalVirtualModel): VirtualModel {
  return {
    id: g.id,
    agent_id: '',
    name: g.name,
    sort_order: 0,
    enabled: g.enabled,
    override_route: g.override_route,
    fallback_routes: g.fallback_routes,
    continue_on_default: g.continue_on_default,
    response_mode: g.response_mode,
    output_modality: g.output_modality,
    capability_mode: g.capability_mode,
    effort_fit: g.effort_fit,
    decision_emulation_enabled: g.decision_emulation_enabled,
    decision_escalation_policy: g.decision_escalation_policy,
    created_at: g.created_at,
    updated_at: g.updated_at,
    shadows: [],
    context_length: null,
    routable: true,
    route_status: g.route_status,
  };
}
