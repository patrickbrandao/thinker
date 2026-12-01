import type { AuthType } from './auth-types';
import { SHARED_PROVIDER_BY_ID_OR_ALIAS } from './providers';

export const DECISION_QUESTION_TYPES = ['noul', 'choice', 'score', 'box'] as const;
export type DecisionQuestionType = (typeof DECISION_QUESTION_TYPES)[number];

export const DECISION_CONFIDENCE_FORMULAS = ['typesafe', 'entropy', 'pmax'] as const;
export type DecisionConfidenceFormula = (typeof DECISION_CONFIDENCE_FORMULAS)[number];

export const DECISION_IMAGE_MODES = [
  'assets',
  'image_url',
  'base64_array',
  'inline_blocks',
  'none',
] as const;
export type DecisionImageMode = (typeof DECISION_IMAGE_MODES)[number];

export const DECISION_WIRE_FORMATS = [
  'typesafe_systemone',
  'openai_decisions',
  'gemini_decisions',
] as const;
export type DecisionWireFormat = (typeof DECISION_WIRE_FORMATS)[number];

export const DECISION_SCORE_FORMATS = ['float', 'integer_with_expected_level'] as const;
export type DecisionScoreFormat = (typeof DECISION_SCORE_FORMATS)[number];

export const CUSTOM_PROVIDER_DECISION_FORMATS = ['systemone', 'openai_decisions'] as const;
export type CustomProviderDecisionFormat = (typeof CUSTOM_PROVIDER_DECISION_FORMATS)[number];

export interface DecisionCapabilityLimits {
  maxQuestions?: number;
  minChoiceOptions?: number;
  maxChoiceOptions?: number;
  minScoreLevels?: number;
  maxScoreLevels?: number;
  maxImages?: number;
  maxStateBytes?: number;
  maxRequestTokens?: number;
  maxQuestionTokens?: number;
}

export interface DecisionCapabilities {
  questionTypes: readonly DecisionQuestionType[];
  batching: boolean;
  structuredState: boolean;
  multimodal: boolean;
  imageMode: DecisionImageMode;
  confidenceFormula: DecisionConfidenceFormula;
  scoreFormat: DecisionScoreFormat;
  strictNoExtraFields: boolean;
  supportsMultipart: boolean;
  supportsRefusal: boolean;
  supportsLongContextHeader?: boolean;
  supportsDangerZoneImagesHeader?: boolean;
  requiresInstructionsForNoul?: boolean;
  echoesRequestedModel?: boolean;
  decisionType?: string;
  retryableStatuses?: readonly number[];
  limits?: DecisionCapabilityLimits;
}

export interface DecisionEscalationLeafCondition {
  question?: string;
  confidenceBelow?: number;
  probabilityBetween?: readonly [number, number];
  onRefusal?: boolean;
}

export type DecisionEscalationCondition =
  | DecisionEscalationLeafCondition
  | { any: readonly DecisionEscalationCondition[] }
  | { all: readonly DecisionEscalationCondition[] }
  | { atLeast: { count: number; conditions: readonly DecisionEscalationCondition[] } };

export interface DecisionEscalationPolicy {
  enabled: boolean;
  /** Target model (or route) for stage 2 when triggered. */
  targetModel?: string;
  targetProvider?: string;
  /** Allow LLM emulation for stage 2 if target is a generative chat model. */
  allowEmulation?: boolean;
  when: DecisionEscalationCondition;
}

export interface DecisionAttemptMetadata {
  questionCount: number;
  nativeConfidenceFormula?: DecisionConfidenceFormula;
  emulated?: boolean;
  emulationMode?: 'json_schema' | 'tool_call';
  escalationStage?: 1 | 2;
  escalationRule?: string;
  triggeringQuestions?: string[];
  refusalCount?: number;
  syntheticUniformCount?: number;
}

export type DecisionProviderSupportStatus = 'supported' | 'partial' | 'announced' | 'unsupported';

export interface DecisionProviderEligibility {
  provider: string;
  authType: AuthType;
  status: DecisionProviderSupportStatus;
  nativeSupported: boolean;
  wireFormat?: DecisionWireFormat;
  /** Alternate wire format when a provider exposes both /v1/systemone and /v1/decisions. */
  alternateWireFormat?: DecisionWireFormat;
  /** True when Terms of Service prohibit non-coding / decision emulation via chat. */
  emulationVetoed: boolean;
  reason?: string;
}

const DEFAULT_SYSTEMONE_CAPS: DecisionCapabilities = {
  questionTypes: ['noul', 'choice', 'score'],
  batching: true,
  structuredState: true,
  multimodal: false,
  imageMode: 'none',
  confidenceFormula: 'typesafe',
  scoreFormat: 'float',
  strictNoExtraFields: false,
  supportsMultipart: false,
  supportsRefusal: false,
  limits: {
    minChoiceOptions: 1,
    maxChoiceOptions: 255,
    minScoreLevels: 2,
    maxScoreLevels: 10,
  },
};

export function defaultDecisionCapabilities(
  overrides: Partial<DecisionCapabilities> = {},
): DecisionCapabilities {
  return {
    ...DEFAULT_SYSTEMONE_CAPS,
    ...overrides,
    limits: {
      ...DEFAULT_SYSTEMONE_CAPS.limits,
      ...overrides.limits,
    },
  };
}

/**
 * Declarative eligibility matrix keyed by `(provider, authType)`.
 *
 * Never classify decision capability from model name alone:
 * - `openai` + `api_key` supports OpenAI Decisions (`gpt-6-luna`), while `openai` + `subscription` does NOT.
 * - `gemini` + `api_key` supports Gemini Decisions (`gemini-decision-1`), while `gemini` + `subscription` does NOT.
 * - `byteplus` + `subscription` and `xiaomi` + `subscription` veto even LLM emulation due to Terms of Service.
 */
export const DECISION_PROVIDER_ELIGIBILITY: readonly DecisionProviderEligibility[] = [
  // Supported (native route & models available)
  {
    provider: 'typesafe',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'openai',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'gemini',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'gemini_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'fireworks',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'pioneer',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'qwen',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'requesty',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'openrouter',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'opencode',
    authType: 'api_key',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'opencode',
    authType: 'subscription',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'opencode-go',
    authType: 'subscription',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'commandcode',
    authType: 'subscription',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'ollama',
    authType: 'local',
    status: 'supported',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },

  // Partial / experimental
  {
    provider: 'edenai',
    authType: 'api_key',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'kilo',
    authType: 'api_key',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'nous',
    authType: 'api_key',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'nous',
    authType: 'subscription',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'ollama-cloud',
    authType: 'subscription',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'ollama-cloud',
    authType: 'api_key',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'qwen',
    authType: 'subscription',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'copilot',
    authType: 'subscription',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },
  {
    provider: 'llamacpp',
    authType: 'local',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    emulationVetoed: false,
  },
  {
    provider: 'lmstudio',
    authType: 'local',
    status: 'partial',
    nativeSupported: true,
    wireFormat: 'typesafe_systemone',
    alternateWireFormat: 'openai_decisions',
    emulationVetoed: false,
  },

  // Announced / indeterminate (ineligible until verified)
  {
    provider: 'nvidia',
    authType: 'api_key',
    status: 'announced',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'NVIDIA NIM decision models are not yet available on the gateway (models return 404).',
  },
  {
    provider: 'vertex',
    authType: 'api_key',
    status: 'announced',
    nativeSupported: false,
    emulationVetoed: false,
    reason:
      'Vertex AI Decisions endpoint is not yet available (use Gemini Developer API with api_key).',
  },
  {
    provider: 'bedrock',
    authType: 'api_key',
    status: 'announced',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'AWS Bedrock does not currently offer a documented decision model API.',
  },

  // Explicitly unsupported API-key providers (14)
  {
    provider: 'anthropic',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Anthropic does not expose a native decision API.',
  },
  {
    provider: 'atlascloud',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Atlas Cloud does not expose a native decision API.',
  },
  {
    provider: 'byteplus',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'BytePlus international does not expose a native decision API.',
  },
  {
    provider: 'cerebras',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Cerebras does not expose a native decision API.',
  },
  {
    provider: 'deepseek',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'DeepSeek does not expose a native decision API.',
  },
  {
    provider: 'groq',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Groq does not expose a native decision API.',
  },
  {
    provider: 'huggingface',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Hugging Face Inference does not expose a native decision API.',
  },
  {
    provider: 'meta',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Meta Llama API does not expose a native decision API.',
  },
  {
    provider: 'minimax',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'MiniMax does not expose a native decision API.',
  },
  {
    provider: 'mistral',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Mistral does not expose a native decision API.',
  },
  {
    provider: 'moonshot',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Moonshot does not expose a native decision API.',
  },
  {
    provider: 'xai',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'xAI does not expose a documented native decision API.',
  },
  {
    provider: 'xiaomi',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Xiaomi MiMo does not expose a native decision API.',
  },
  {
    provider: 'zai',
    authType: 'api_key',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Z.ai does not expose a native decision API.',
  },

  // Explicitly unsupported Subscription providers (12)
  {
    provider: 'anthropic',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Anthropic subscription does not expose a native decision API.',
  },
  {
    provider: 'byteplus',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: true,
    reason:
      'BytePlus Coding Plan does not support decisions and prohibits non-coding emulation under Terms of Service.',
  },
  {
    provider: 'cline-pass',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Cline Pass does not expose a native decision API.',
  },
  {
    provider: 'gemini',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason:
      'Google Code Assist subscription does not grant access to Gemini Decisions (use Gemini API key).',
  },
  {
    provider: 'kiro',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Kiro subscription does not expose a native decision API.',
  },
  {
    provider: 'minimax',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'MiniMax subscription does not expose a native decision API.',
  },
  {
    provider: 'mistral',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Mistral subscription does not expose a native decision API.',
  },
  {
    provider: 'moonshot',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Moonshot subscription does not expose a native decision API.',
  },
  {
    provider: 'openai',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason:
      'ChatGPT subscription OAuth token does not grant access to OpenAI Decisions (use OpenAI API key).',
  },
  {
    provider: 'xai',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'xAI subscription does not expose a native decision API.',
  },
  {
    provider: 'xiaomi',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: true,
    reason:
      'Xiaomi Token Plan does not support decisions and prohibits non-coding emulation under Terms of Service.',
  },
  {
    provider: 'zai',
    authType: 'subscription',
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: 'Z.ai subscription does not expose a native decision API.',
  },
];

const ELIGIBILITY_MAP = new Map<string, DecisionProviderEligibility>(
  DECISION_PROVIDER_ELIGIBILITY.map((entry) => [`${entry.provider}:${entry.authType}`, entry]),
);

function canonicalDecisionProviderId(provider: string): string {
  const lowered = provider.toLowerCase().trim();
  return SHARED_PROVIDER_BY_ID_OR_ALIAS.get(lowered)?.id ?? lowered;
}

export function getDecisionProviderEligibility(
  provider: string,
  authType: AuthType,
): DecisionProviderEligibility {
  const normalized = canonicalDecisionProviderId(provider);
  const found = ELIGIBILITY_MAP.get(`${normalized}:${authType}`);
  if (found) return found;
  return {
    provider: normalized,
    authType,
    status: 'unsupported',
    nativeSupported: false,
    emulationVetoed: false,
    reason: `Provider "${normalized}" (${authType}) does not support native decision endpoints.`,
  };
}

export function supportsNativeDecisions(provider: string, authType: AuthType): boolean {
  return getDecisionProviderEligibility(provider, authType).nativeSupported;
}

export function isDecisionEmulationVetoed(provider: string, authType: AuthType): boolean {
  return getDecisionProviderEligibility(provider, authType).emulationVetoed;
}
