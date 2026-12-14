import { decryptWithAny, getDecryptionSecrets } from '../common/utils/crypto.util';
import { maskSecret } from '../common/utils/provider-key-mask';

/**
 * Connections that may hold an optional admin key besides the inference key.
 * Only OpenAI by API key: its organization usage, costs and spend-limit routes
 * (`/v1/organization/*`) accept only an admin key (docs/externos/api/api-openai.md,
 * "Cotas, créditos e saldo").
 */
export function supportsAdminKey(
  provider: string | null | undefined,
  authType: string | null | undefined,
): boolean {
  return (provider ?? '').toLowerCase() === 'openai' && (authType ?? 'api_key') === 'api_key';
}

/** OpenAI admin keys start with `sk-admin-`; project keys are refused early. */
export function adminKeyProblem(provider: string, key: string): string | null {
  if (!key) return 'The admin key is empty.';
  if (/\s/.test(key)) return 'The admin key must not contain spaces.';
  if (key.length > 512) return 'The admin key is too long.';
  if (provider.toLowerCase() === 'openai' && !key.startsWith('sk-admin-')) {
    return 'An OpenAI admin key starts with "sk-admin-" (create one under Organization → Admin keys).';
  }
  return null;
}

export interface AdminKeyDisplay {
  supports_admin_key: boolean;
  /** The stored admin key with at least half of it hidden, or null when none. */
  admin_key_masked: string | null;
}

/** What an API response may say about a connection's admin key (never the plaintext). */
export function adminKeyDisplay(row: {
  provider: string;
  auth_type?: string | null;
  admin_key_encrypted?: string | null;
}): AdminKeyDisplay {
  const supports = supportsAdminKey(row.provider, row.auth_type);
  let masked: string | null = null;
  if (supports && row.admin_key_encrypted) {
    try {
      masked = maskSecret(
        decryptWithAny(row.admin_key_encrypted, getDecryptionSecrets()).plaintext,
      );
    } catch {
      masked = '********';
    }
  }
  return { supports_admin_key: supports, admin_key_masked: masked };
}
