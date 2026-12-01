import {
  DecisionConfidenceFormula,
  DecisionEscalationPolicy,
  DecisionQuestionType,
} from 'thinker-shared';

export type DecisionIngressDialect = 'systemone' | 'openai_decisions' | 'vercel_evaluate';

export interface DecisionIrAsset {
  ref: string;
  mimeType: 'image/png' | 'image/jpeg';
  format: 'png' | 'jpeg';
  /** Raw base64 (without data: prefix) or populated from multipart buffer. */
  base64: string;
  byteLength: number;
  /** Original multipart part name if uploaded via multipart/form-data. */
  partName?: string;
}

export interface DecisionIrChoiceOption {
  /** Original caller value (boolean or string in OpenAI Decisions; string in System One). */
  value: string | boolean;
  /** Collision-free wire key used when translating to string-keyed maps (System One). */
  wireKey: string;
  /** Optional description (string, structured entry, or null). */
  description?: unknown;
}

export interface DecisionIrScoreLevel {
  index: number;
  label: string;
  description?: unknown;
}

export interface DecisionIrQuestion {
  /** Internal deterministic ID (question name in System One, or `question_<pos>` when omitted in OpenAI). */
  internalId: string;
  /** Original name supplied by the caller (undefined if omitted in OpenAI Decisions). */
  originalName?: string;
  type: DecisionQuestionType;
  instructions?: unknown;
  noulCriteria?: { true?: unknown; false?: unknown } | null;
  choices?: DecisionIrChoiceOption[];
  scoreLevels?: DecisionIrScoreLevel[];
}

export interface DecisionIrRequest {
  requestedModel: string;
  ingressDialect: DecisionIngressDialect;
  /** Unstructured state (string, object, array, or OpenAI input messages array). */
  state: unknown;
  /** True when `state` originated from OpenAI structured `input` messages array. */
  stateIsMessages?: boolean;
  /** Normalized image assets indexed by ref. */
  assets: Record<string, DecisionIrAsset>;
  /** Ordered list of questions. */
  questions: DecisionIrQuestion[];
  dangerZoneHeaders: {
    images?: boolean;
    longContext?: boolean;
  };
  safetyIdentifier?: string;
  promptCacheOptions?: Record<string, unknown>;
  emulationOptIn?: boolean;
  escalationPolicy?: DecisionEscalationPolicy;
  /** Non-standard top-level fields from caller (stripped before strict upstreams). */
  rawExtras?: Record<string, unknown>;
}

export interface DecisionIrBoxCoordinates {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type DecisionIrAnswer =
  | {
      internalId: string;
      originalName?: string;
      type: 'noul';
      probability: number;
    }
  | {
      internalId: string;
      originalName?: string;
      type: 'choice';
      /** Winner value (restored to boolean/string if original choice had boolean). */
      choice: string | boolean;
      /** Winner wire key (string). */
      choiceWireKey: string;
      confidence: number;
      /** Probabilities keyed by wireKey (string). */
      probabilities: Record<string, number>;
      nativeConfidence?: number;
      syntheticUniform?: boolean;
    }
  | {
      internalId: string;
      originalName?: string;
      type: 'score';
      score: number;
      confidence: number;
      legend: Record<string, unknown>;
      probabilities: Record<string, number>;
      nativeConfidence?: number;
      syntheticUniform?: boolean;
    }
  | {
      internalId: string;
      originalName?: string;
      type: 'box';
      box: DecisionIrBoxCoordinates;
      confidence: number | null;
    }
  | {
      internalId: string;
      originalName?: string;
      type: 'refusal';
    };

export interface DecisionIrUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  totalTokens: number;
  /** Provider-reported cost in USD when available (OpenRouter, Kilo, Eden, OpenCode). */
  reportedCostUsd?: number | null;
}

export interface DecisionIrResponse {
  /** Effective versioned model returned by upstream (used for billing & audit). */
  servedModel: string;
  /** Underlying upstream provider if reported by an aggregator (OpenRouter, Requesty). */
  servedProvider?: string;
  answers: DecisionIrAnswer[];
  usage: DecisionIrUsage;
  upstreamRequestId?: string;
  emulated?: boolean;
  emulationMode?: 'json_schema' | 'tool_call';
  nativeConfidenceFormula?: DecisionConfidenceFormula;
  /** True when stage-2 fallback used a discrete LLM without real probability distribution. */
  discreteFallback?: boolean;
}
