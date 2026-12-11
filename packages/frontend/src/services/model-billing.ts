import { isUsageBilledSubscription } from 'thinker-shared';
import { t } from '../i18n/index.js';

/**
 * How a model is paid for on one account. Every model list and picker goes
 * through this one rule, so "Free" and "Subscription" never mean two things:
 *
 * - `subscription`: the account is a plan and the model is included in it.
 *   Usage draws on the plan's quota, whatever price a catalog lists.
 * - `local`: runs on the user's own hardware.
 * - `free`: a usage-based account with input and output both priced at zero.
 * - `priced`: a usage-based account with a per-token price (one side may be zero).
 * - `unknown`: a usage-based account with no price data. Unknown is not free.
 *
 * A sign-in billed per token (OpenCode Console) is usage-based, not a plan.
 */
export type ModelBilling = 'subscription' | 'local' | 'free' | 'priced' | 'unknown';

type Price = number | string | null | undefined;

export interface BillingInput {
  /** `api_key`, `subscription` or `local` (an account's `auth_type` or `kind`). */
  authType: string | null | undefined;
  provider: string | null | undefined;
  input: Price;
  output: Price;
}

/** Whether the account is a plan whose models are included in its quota. */
export function isPlanAccount(
  authType: string | null | undefined,
  provider: string | null | undefined,
): boolean {
  return authType === 'subscription' && !isUsageBilledSubscription(provider ?? '');
}

export function modelBilling(m: BillingInput): ModelBilling {
  if (m.authType === 'local') return 'local';
  if (isPlanAccount(m.authType, m.provider)) return 'subscription';
  if (m.input == null && m.output == null) return 'unknown';
  if (m.input != null && m.output != null && Number(m.input) === 0 && Number(m.output) === 0) {
    return 'free';
  }
  return 'priced';
}

/** The label shown in place of a price: Subscription, Free or Local. */
export function billingLabel(kind: 'subscription' | 'free' | 'local'): string {
  return t(`format.billing.${kind}` as 'format.billing.free');
}

/** Hover text explaining a billing kind; none for a plain price. */
export function billingHint(kind: ModelBilling): string | undefined {
  return kind === 'priced'
    ? undefined
    : t(`format.billing.${kind}Hint` as 'format.billing.freeHint');
}

/**
 * Text color that sets the two labels apart at a glance: plans blue, free
 * green. Prices, Local and unknown take `fallback`, the color of their list.
 */
export function billingClass(kind: ModelBilling, fallback = ''): string {
  if (kind === 'subscription') {
    return 'billing--subscription text-[#1e3a8a] [.dark_&]:text-[#93c5fd]';
  }
  if (kind === 'free') return 'billing--free text-ok';
  return fallback;
}
