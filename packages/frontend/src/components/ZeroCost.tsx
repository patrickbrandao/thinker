import type { ReactNode } from 'react';
import { t } from '../i18n/index.js';
import type { SessionSummary } from '../services/api/sessions.js';
import { formatCost } from '../services/formatters.js';
import { billingClass, billingLabel, isPlanAccount } from '../services/model-billing.js';

type ZeroCostKind = NonNullable<SessionSummary['zero_cost']>;

/** The label a request or session shows in place of a US$ 0.00 cost. */
export function ZeroCost({ kind }: { kind: ZeroCostKind }) {
  return (
    <span
      className={billingClass(kind)}
      title={
        kind === 'subscription'
          ? t('messages.table.includedInSubscription')
          : t('messages.table.freeCost')
      }
    >
      {billingLabel(kind)}
    </span>
  );
}

/**
 * Why a request (or attempt) cost nothing: `subscription` on a plan, whose
 * usage draws on its quota; `free` when the cost is known to be zero. Null when
 * it has a cost, or when the cost is unknown.
 */
export function requestZeroCost(request: {
  auth_type?: string | null;
  provider?: string | null;
  cost?: number | string | null;
}): ZeroCostKind | null {
  if (Number(request.cost ?? 0) !== 0) return null;
  if (isPlanAccount(request.auth_type, request.provider)) return 'subscription';
  return request.cost == null ? null : 'free';
}

/** Cost of a session: its amount, why it cost nothing, or a dash when unknown. */
export function SessionCost({
  session,
}: {
  session: Pick<SessionSummary, 'cost' | 'zero_cost'>;
}): ReactNode {
  if (session.zero_cost) return <ZeroCost kind={session.zero_cost} />;
  return (session.cost > 0 ? formatCost(session.cost) : null) ?? '—';
}
