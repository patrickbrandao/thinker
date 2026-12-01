import {
  defaultDecisionCapabilities,
  type DecisionCapabilities,
  type DecisionConfidenceFormula,
} from 'thinker-shared';

export interface LocalDecisionProfile {
  decisionType: string;
  maxChoiceOptions: number;
  minChoiceOptions?: number;
  minScoreLevels?: number;
  maxScoreLevels?: number;
  confidenceFormula: DecisionConfidenceFormula;
  requiresInstructionsForNoul?: boolean;
  multimodal?: boolean;
}

/**
 * Configurable default profiles for local decision runtimes (llama.cpp 16+ GGUF
 * families, LM Studio `decision_type`, and Ollama Go/MLX renderers).
 */
export const LOCAL_DECISION_PROFILES: Readonly<Record<string, LocalDecisionProfile>> = {
  openjev: { decisionType: 'openjev', maxChoiceOptions: 52, confidenceFormula: 'typesafe' },
  lev: { decisionType: 'lev', maxChoiceOptions: 255, confidenceFormula: 'typesafe' },
  kev: { decisionType: 'kev', maxChoiceOptions: 255, confidenceFormula: 'typesafe' },
  laya: { decisionType: 'laya', maxChoiceOptions: 255, confidenceFormula: 'typesafe' },
  clef: {
    decisionType: 'clef',
    maxChoiceOptions: 255,
    confidenceFormula: 'typesafe',
    multimodal: true,
  },
  'clef-flash': {
    decisionType: 'clef-flash',
    maxChoiceOptions: 255,
    confidenceFormula: 'typesafe',
    multimodal: true,
  },
  'pplx-decider': {
    decisionType: 'pplx-decider',
    maxChoiceOptions: 255,
    confidenceFormula: 'typesafe',
    multimodal: true,
  },
  'vllm-decision2': {
    decisionType: 'vllm-decision2',
    minChoiceOptions: 2,
    maxChoiceOptions: 255,
    confidenceFormula: 'entropy',
  },
  'vllm-d3': {
    decisionType: 'vllm-d3',
    maxChoiceOptions: 255,
    confidenceFormula: 'entropy',
    requiresInstructionsForNoul: false,
  },
  'lfm2-d1': { decisionType: 'lfm2-d1', maxChoiceOptions: 255, confidenceFormula: 'typesafe' },
  'lfm2-d1-omni': {
    decisionType: 'lfm2-d1-omni',
    maxChoiceOptions: 255,
    confidenceFormula: 'typesafe',
    multimodal: true,
  },
  'lfm3-d1': { decisionType: 'lfm3-d1', maxChoiceOptions: 255, confidenceFormula: 'pmax' },
  'lfm3-d1-omni': {
    decisionType: 'lfm3-d1-omni',
    maxChoiceOptions: 255,
    confidenceFormula: 'pmax',
    multimodal: true,
  },
  'h2o-lightning': {
    decisionType: 'h2o-lightning',
    maxChoiceOptions: 255,
    minScoreLevels: 1,
    maxScoreLevels: 255,
    confidenceFormula: 'typesafe',
    requiresInstructionsForNoul: false,
  },
  'openbmb-minicpm-ocr-jev': {
    decisionType: 'openbmb-minicpm-ocr-jev',
    maxChoiceOptions: 2,
    confidenceFormula: 'typesafe',
    multimodal: true,
    requiresInstructionsForNoul: false,
  },
  'granite-switch': {
    decisionType: 'granite-switch',
    maxChoiceOptions: 255,
    confidenceFormula: 'typesafe',
  },
  tev1: {
    decisionType: 'tev1',
    minChoiceOptions: 2,
    maxChoiceOptions: 24,
    confidenceFormula: 'entropy',
  },
  nimble: {
    decisionType: 'nimble',
    minChoiceOptions: 2,
    maxChoiceOptions: 26,
    confidenceFormula: 'entropy',
  },
  'nimble-v3': {
    decisionType: 'nimble-v3',
    minChoiceOptions: 2,
    maxChoiceOptions: 26,
    confidenceFormula: 'entropy',
  },
  strands: {
    decisionType: 'strands',
    minChoiceOptions: 2,
    maxChoiceOptions: 255,
    confidenceFormula: 'entropy',
  },
};

export function inferLocalDecisionProfile(modelOrType: string): LocalDecisionProfile | undefined {
  const lower = modelOrType.toLowerCase();
  if (LOCAL_DECISION_PROFILES[lower]) return LOCAL_DECISION_PROFILES[lower];
  for (const [key, profile] of Object.entries(LOCAL_DECISION_PROFILES)) {
    if (lower.includes(key)) return profile;
  }
  return undefined;
}

/**
 * Resolve concrete `DecisionCapabilities` for a provider + model pair.
 */
export function getProviderDecisionCapabilities(
  provider: string,
  model: string,
  overrides?: Partial<DecisionCapabilities>,
): DecisionCapabilities {
  const lowerProvider = provider.toLowerCase();
  const lowerModel = model.toLowerCase();

  let base: DecisionCapabilities;
  switch (lowerProvider) {
    case 'typesafe':
      base = defaultDecisionCapabilities({
        questionTypes: lowerModel.includes('1.13')
          ? ['noul', 'choice', 'score']
          : ['noul', 'choice', 'score', 'box'],
        multimodal: true,
        imageMode: 'assets',
        supportsMultipart: true,
        supportsDangerZoneImagesHeader: true,
        supportsLongContextHeader: true,
        retryableStatuses: [429, 529],
        limits: {
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 1,
          maxScoreLevels: 10,
          maxRequestTokens: 65_536,
          maxQuestionTokens: 32_768,
        },
      });
      break;
    case 'openai':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: true,
        imageMode: 'image_url',
        strictNoExtraFields: true,
        supportsRefusal: true,
        limits: {
          maxQuestions: 400,
          minChoiceOptions: 2,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'gemini':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: true,
        imageMode: 'inline_blocks',
        limits: {
          maxQuestions: 1_000,
          minChoiceOptions: 2,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
          maxRequestTokens: 262_144,
        },
      });
      break;
    case 'openrouter':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score', 'box'],
        multimodal: true,
        imageMode: 'image_url',
        supportsMultipart: false, // OpenRouter explicitly rejects multipart/form-data
        supportsRefusal: true,
        limits: {
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'fireworks':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: false,
        imageMode: 'none',
        limits: {
          maxQuestions: 256,
          minChoiceOptions: 1,
          maxChoiceOptions: 208,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'pioneer':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: true,
        imageMode: 'image_url',
        scoreFormat: 'integer_with_expected_level',
        strictNoExtraFields: true,
        retryableStatuses: [425, 429, 503],
        limits: {
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'qwen':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: false,
        imageMode: 'none',
        limits: {
          maxQuestions: 16,
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'requesty':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: true,
        imageMode: 'assets',
        supportsMultipart: true,
        supportsRefusal: true,
      });
      break;
    case 'opencode':
    case 'opencode-go':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: true,
        imageMode: 'assets',
        strictNoExtraFields: true,
        supportsRefusal: true,
      });
      break;
    case 'commandcode':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: false,
        imageMode: 'none',
        limits: {
          maxQuestions: 100,
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'edenai':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: false,
        imageMode: 'none',
      });
      break;
    case 'kilo':
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: false,
        imageMode: 'none',
        limits: {
          maxQuestions: 64,
          minChoiceOptions: 1,
          maxChoiceOptions: 255,
          minScoreLevels: 2,
          maxScoreLevels: 10,
        },
      });
      break;
    case 'ollama':
    case 'ollama-cloud': {
      const profile = inferLocalDecisionProfile(lowerModel);
      const isClef = lowerModel.includes('clef');
      const isKevOrD1 = lowerModel.includes('kev') || lowerModel.includes('d1');
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: isClef,
        imageMode: isClef ? 'base64_array' : 'none',
        confidenceFormula: profile?.confidenceFormula ?? 'entropy',
        echoesRequestedModel: true,
        requiresInstructionsForNoul: profile?.requiresInstructionsForNoul ?? true,
        decisionType: profile?.decisionType,
        limits: {
          maxQuestions: 64,
          minChoiceOptions: profile?.minChoiceOptions ?? 2,
          maxChoiceOptions: profile?.maxChoiceOptions ?? 26,
          minScoreLevels: profile?.minScoreLevels ?? 2,
          maxScoreLevels: profile?.maxScoreLevels ?? 10,
          maxImages: isClef ? 4 : 0,
          maxStateBytes: isKevOrD1 ? 1024 * 1024 : 64 * 1024,
        },
      });
      break;
    }
    case 'llamacpp':
    case 'lmstudio': {
      const profile = inferLocalDecisionProfile(lowerModel);
      base = defaultDecisionCapabilities({
        questionTypes: ['noul', 'choice', 'score'],
        multimodal: profile?.multimodal ?? false,
        imageMode: profile?.multimodal ? 'image_url' : 'none',
        confidenceFormula: profile?.confidenceFormula ?? 'typesafe',
        echoesRequestedModel: true,
        requiresInstructionsForNoul: profile?.requiresInstructionsForNoul ?? true,
        decisionType: profile?.decisionType,
        retryableStatuses: lowerProvider === 'lmstudio' ? [504] : undefined,
        limits: {
          minChoiceOptions: profile?.minChoiceOptions ?? 1,
          maxChoiceOptions: profile?.maxChoiceOptions ?? 255,
          minScoreLevels: profile?.minScoreLevels ?? 2,
          maxScoreLevels: profile?.maxScoreLevels ?? 10,
          maxImages: 8,
        },
      });
      break;
    }
    default:
      base = defaultDecisionCapabilities();
  }

  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
    limits: { ...base.limits, ...overrides.limits },
  };
}
