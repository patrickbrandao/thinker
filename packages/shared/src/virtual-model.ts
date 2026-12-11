import type { AuthType } from './auth-types';
import type { ModelRoute } from './model-route';
import type { ChainRouteStatus } from './route-status';
import type { OutputModality } from './output-modality';
import type { ResponseMode } from './response-mode';
import type { CapabilityMode, EffortFit } from './param-fit';
import type { DecisionEscalationPolicy } from './decision-capabilities';

/**
 * Virtual models (ADR 0004): public model names an operator creates on a
 * harness. Each one carries its own chain of concrete routes and is matched
 * by the `model` field of a proxy request.
 */

export const VIRTUAL_MODEL_NAME_MAX_LENGTH = 64;

/**
 * Segments of `[A-Za-z0-9._:-]` joined by single slashes: no leading or
 * trailing slash and no `//`. The segment class excludes `/`, so the pattern
 * matches in linear time.
 */
export const VIRTUAL_MODEL_NAME_PATTERN = /^[A-Za-z0-9._:-]+(?:\/[A-Za-z0-9._:-]+)*$/;

export const VIRTUAL_MODEL_NAME_MESSAGE =
  'Name can only contain letters, numbers, dots, underscores, colons, hyphens and single slashes, and cannot start or end with a slash';

/** Most fallbacks a chain (virtual model, tier, task) can carry: 10 models with the primary. */
export const MAX_VIRTUAL_MODEL_FALLBACKS = 9;

/** `auto` routes through the agent's tiers, in any spelling. */
export function isReservedVirtualModelName(name: string): boolean {
  return name.trim().toLowerCase() === 'auto';
}

export type VirtualModelNameValidation = { ok: true; name: string } | { ok: false; error: string };

/**
 * Validate a virtual model name as typed by the operator. Surrounding
 * whitespace is trimmed; the stored name keeps the operator's casing.
 * Uniqueness per agent is checked by the backend.
 */
export function validateVirtualModelName(raw: unknown): VirtualModelNameValidation {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) return { ok: false, error: 'Name is required' };
  if (name.length > VIRTUAL_MODEL_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Name must be ${VIRTUAL_MODEL_NAME_MAX_LENGTH} characters or fewer`,
    };
  }
  if (!VIRTUAL_MODEL_NAME_PATTERN.test(name)) {
    return { ok: false, error: VIRTUAL_MODEL_NAME_MESSAGE };
  }
  if (isReservedVirtualModelName(name)) {
    return { ok: false, error: '"auto" is reserved and cannot be used as a virtual model name' };
  }
  return { ok: true, name };
}

/** A virtual model as the admin API returns it. */
export interface VirtualModel {
  id: string;
  agent_id: string;
  name: string;
  /**
   * Set when the row is a link to a global virtual model (ADR 0019): the
   * chain and options below are the global one's and are read-only here.
   */
  global_id?: string | null;
  sort_order: number;
  enabled: boolean;
  override_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
  continue_on_default: boolean;
  response_mode: ResponseMode;
  output_modality: OutputModality;
  /** How a route lacking something the request uses is handled (param-fit.ts). */
  capability_mode: CapabilityMode;
  /** Which supported effort a missing level becomes (param-fit.ts). */
  effort_fit: EffortFit;
  /** Optional opt-in LLM emulation for decision virtual models. */
  decision_emulation_enabled?: boolean;
  /** Optional stage-2 uncertainty escalation policy for decision virtual models. */
  decision_escalation_policy?: DecisionEscalationPolicy | null;
  created_at: string;
  updated_at: string;
}

/** A virtual model plus the values the API computes on read. */
export interface VirtualModelView extends VirtualModel {
  /**
   * Public and native model ids of the agent's current catalog that match
   * the name, ignoring case. While the virtual model is enabled, requests
   * for these ids route through it instead. Computed on every read because
   * the catalog changes as providers come and go; listed whatever the
   * `enabled` flag, so the dashboard can warn before the model is enabled.
   */
  shadows: string[];
  /**
   * Smallest context window among the available routes of the effective
   * chain (with the Default chain when `continue_on_default` is on). Null
   * when the chain is empty or any of its routes has an unknown window.
   */
  context_length: number | null;
  /**
   * Whether the virtual model can take traffic: enabled, and at least one
   * route of its effective chain (its own, then the Default slot's chain when
   * `continue_on_default` is on) survives the availability and transport
   * filters on the agent's catalog snapshot, the same chain `context_length`
   * is computed on. A route the snapshot cannot judge counts. The proxy
   * re-checks every route per request and answers M301 when none is left.
   * Always sent by the API; optional only for older clients' fixtures.
   */
  routable?: boolean;
  /** Status of each stored route (primary, then fallbacks). */
  route_status?: ChainRouteStatus;
  /** On a link: the global virtual model's own name. */
  global_name?: string;
  /** On a link: the global one is disabled, so the link takes no traffic. */
  global_disabled?: boolean;
  /**
   * On a link: the global one is linked to every harness, so this link can be
   * disabled or renamed but not removed or converted.
   */
  global_all_harnesses?: boolean;
}

/** A harness linked to a global virtual model. */
export interface GlobalVirtualModelLink {
  link_id: string;
  agent_id: string;
  agent_name: string;
  agent_display_name: string | null;
  /** The name the harness publishes the model under. */
  alias: string;
  enabled: boolean;
}

/** A global virtual model as the admin API returns it (ADR 0019). */
export interface GlobalVirtualModelView {
  id: string;
  name: string;
  enabled: boolean;
  all_harnesses: boolean;
  override_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
  continue_on_default: boolean;
  response_mode: ResponseMode;
  output_modality: OutputModality;
  capability_mode: CapabilityMode;
  effort_fit: EffortFit;
  decision_emulation_enabled: boolean;
  decision_escalation_policy: DecisionEscalationPolicy | null;
  created_at: string;
  updated_at: string;
  route_status?: ChainRouteStatus;
  links: GlobalVirtualModelLink[];
}

/** A route as a client sends it: only the model name is required. */
export interface VirtualModelRouteInput {
  model: string;
  provider?: string;
  authType?: AuthType;
  keyLabel?: string | null;
}

export interface CreateVirtualModelRequest {
  name: string;
  override_route?: VirtualModelRouteInput | null;
  fallback_routes?: VirtualModelRouteInput[];
  continue_on_default?: boolean;
  response_mode?: ResponseMode;
  output_modality?: OutputModality;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  decision_emulation_enabled?: boolean;
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

export interface UpdateVirtualModelRequest {
  name?: string;
  continue_on_default?: boolean;
  output_modality?: OutputModality;
  capability_mode?: CapabilityMode;
  effort_fit?: EffortFit;
  decision_emulation_enabled?: boolean;
  decision_escalation_policy?: DecisionEscalationPolicy | null;
}

export interface ToggleVirtualModelRequest {
  enabled: boolean;
}

export interface ReorderVirtualModelsRequest {
  ids: string[];
}

/** Override body for a virtual model. `route` wins when present. */
export interface SetVirtualModelOverrideRequest {
  model: string;
  provider?: string;
  authType?: AuthType;
  providerKeyLabel?: string;
  route?: ModelRoute;
}

/** Fallbacks body for a virtual model. */
export interface SetVirtualModelFallbacksRequest {
  models: string[];
  routes?: ModelRoute[];
}
