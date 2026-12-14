import { resolveProviderMetadataIdentity } from 'thinker-shared';
import { PROVIDERS, type ProviderDef } from './providers.js';
import { t } from '../i18n/index.js';

export function getProvider(id: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export function validateApiKey(
  provider: ProviderDef,
  key: string,
): { valid: boolean; error?: string } {
  if (provider.noKeyRequired) return { valid: true };

  const trimmed = key.replace(/\s/g, '');
  if (!trimmed) return { valid: false, error: t('providerSetup.validation.apiKeyRequired') };
  if (provider.freeKey && trimmed === provider.freeKey) return { valid: true };

  // An AWS access key or a Google service account, checked by the backend.
  if (trimmed.startsWith('{') && (provider.id === 'bedrock' || provider.id === 'vertex')) {
    return { valid: true };
  }

  const prefixes = [provider.keyPrefix, ...(provider.legacyKeyPrefixes ?? [])].filter(Boolean);
  if (prefixes.length && !prefixes.some((prefix) => trimmed.startsWith(prefix))) {
    return {
      valid: false,
      error: t('providerSetup.validation.keyPrefix', {
        name: provider.name,
        prefix: provider.keyPrefix,
      }),
    };
  }

  if (provider.minKeyLength && trimmed.length < provider.minKeyLength) {
    return {
      valid: false,
      error: t('providerSetup.validation.keyTooShort', { n: provider.minKeyLength }),
    };
  }

  return { valid: true };
}

const SUBSCRIPTION_PREFIXES: Record<string, string> = {
  anthropic: 'sk-ant-oat',
  minimax: 'sk-cp-',
  qwen: 'sk-sp-',
  xiaomi: 'tp-',
};

/** Extra accepted prefixes: MiMo Token Plan Team keys start with `ttp-` (sub-xiaomi G3). */
const SUBSCRIPTION_ALT_PREFIXES: Record<string, readonly string[]> = {
  xiaomi: ['ttp-'],
};

const SUBSCRIPTION_MIN_LENGTHS: Record<string, number> = {
  qwen: 30,
  xiaomi: 10,
};

/** Prefixes that identify API keys — reject these in subscription mode. */
const API_KEY_PREFIXES: Record<string, string> = {
  openai: 'sk-',
};

export function validateSubscriptionKey(
  provider: ProviderDef,
  key: string,
): { valid: boolean; error?: string } {
  const trimmed = key.replace(/\s/g, '');
  if (!trimmed) return { valid: false, error: t('providerSetup.validation.tokenRequired') };
  const prefix = SUBSCRIPTION_PREFIXES[provider.id];
  const accepted = [prefix, ...(SUBSCRIPTION_ALT_PREFIXES[provider.id] ?? [])];
  if (prefix && !accepted.some((p) => p && trimmed.startsWith(p))) {
    return {
      valid: false,
      error: t('providerSetup.validation.subscriptionPrefix', { name: provider.name, prefix }),
    };
  }
  const apiPrefix = API_KEY_PREFIXES[provider.id];
  if (apiPrefix && trimmed.startsWith(apiPrefix)) {
    return {
      valid: false,
      error: t('providerSetup.validation.looksLikeApiKey'),
    };
  }
  // Providers that expose a paste-token alternative alongside an OAuth flow
  // (currently MiniMax) bring their full API-key length envelope with them —
  // a real `sk-cp-` token is ~100 chars, not 11. Enforce that here so the
  // backend doesn't persist obviously truncated values. Other subscription
  // providers (Anthropic setup-token, OpenAI ChatGPT JWT) stay on the generic
  // 10-char floor since their tokens can be legitimately shorter.
  const minLength =
    SUBSCRIPTION_MIN_LENGTHS[provider.id] ??
    (provider.subscriptionTokenAlternative && provider.minKeyLength > 10
      ? provider.minKeyLength
      : 10);
  if (trimmed.length < minLength) {
    return {
      valid: false,
      error: t('providerSetup.validation.tokenTooShort', { n: minLength }),
    };
  }
  return { valid: true };
}

/** Format a model slug into a human-readable label. */
function formatModelSlug(slug: string): string {
  return slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function dotPrefixedModel(modelValue: string): { providerId: string; bare: string } | null {
  const resolved = resolveProviderMetadataIdentity('bedrock', modelValue);
  if (!resolved.provider || resolved.provider === 'bedrock' || resolved.model === modelValue) {
    return null;
  }
  return { providerId: resolved.provider, bare: resolved.model };
}

export function getModelLabel(providerId: string, modelValue: string): string {
  if (!modelValue) return '';
  const prov = getProvider(providerId);
  if (!prov) return modelValue;
  // Exact match in provider's static models (if any remain)
  const exact = prov.models.find((m) => m.value === modelValue);
  if (exact) return exact.label;
  // Strip date suffix (e.g. "-20250929") and try again
  const stripped = modelValue.replace(/-\d{8}$/, '');
  if (stripped !== modelValue) {
    const m = prov.models.find((m) => m.value === stripped);
    if (m) return m.label;
  }
  // Prefix match: modelValue starts with a known value
  const prefix = prov.models.find((m) => modelValue.startsWith(m.value + '-'));
  if (prefix) return prefix.label;
  // Vendor-prefixed name (e.g. "anthropic/claude-opus-4-6"): strip prefix
  const slashIdx = modelValue.indexOf('/');
  if (slashIdx !== -1) {
    const bare = modelValue.substring(slashIdx + 1);
    for (const p of PROVIDERS) {
      const found = p.models.find((m) => m.value === bare);
      if (found) return found.label;
    }
    return formatModelSlug(bare);
  }
  if (prov.id === 'bedrock') {
    // Bedrock/Mantle model IDs are routable AWS IDs like
    // "us.anthropic.claude-sonnet-4.6"; display the underlying model label.
    const dotPrefixed = dotPrefixedModel(modelValue);
    if (dotPrefixed) {
      const dotProvider = getProvider(dotPrefixed.providerId);
      const found = dotProvider?.models.find((m) => m.value === dotPrefixed.bare);
      if (found) return found.label;
      return formatModelSlug(dotPrefixed.bare);
    }
  }
  // Fallback: format the model slug as a readable label
  return formatModelSlug(modelValue);
}
