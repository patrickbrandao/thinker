import type { RetirementStatus } from 'thinker-shared';
import { intlLocale, t } from '../i18n/index.js';
import { routeRetirement } from '../lib/route-catalog.js';

/** The retirement badge of a stored route, or nothing when its model has no close date. */
export function RouteRetirementBadge(props: {
  route: Parameters<typeof routeRetirement>[0];
  models: Parameters<typeof routeRetirement>[1];
}) {
  const status = routeRetirement(props.route, props.models);
  return status ? <RetirementBadge status={status} /> : null;
}

/** Warns that a route's (or model's) provider retires it soon or already did (see routeRetirement). */
export default function RetirementBadge({ status }: { status: RetirementStatus }) {
  const date = new Date(status.retiresAt).toLocaleDateString(intlLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const retired = status.state === 'retired';
  const label = retired
    ? t('routing.retired')
    : t('routing.retiring', { days: Math.max(status.daysLeft, 0) });
  const title = retired
    ? t('routing.retiredTitle', { date })
    : t('routing.retiringTitle', { date });
  return (
    <span
      className={`routing-card__retirement badge ${retired ? 'is-danger' : 'is-warn'}`}
      title={title}
      aria-label={`${label}: ${title}`}
    >
      {label}
    </span>
  );
}
