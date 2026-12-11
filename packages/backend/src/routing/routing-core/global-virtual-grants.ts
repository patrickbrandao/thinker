import type { EntityManager } from 'typeorm';
import type { ModelRoute } from 'thinker-shared';
import { expandProviderNames } from '../../common/constants/providers';

interface GrantRow {
  override_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
}

/**
 * Routes of the global virtual models a harness links (ADR 0019). A global
 * chain is valid on every harness that links it, so the connections its
 * routes use count as enabled on that harness even when the operator did not
 * enable them there.
 */
export async function linkedGlobalRoutes(
  manager: Pick<EntityManager, 'query'> | undefined,
  agentId: string,
): Promise<ModelRoute[]> {
  if (typeof manager?.query !== 'function') return [];
  const rows = (await manager.query(
    `SELECT g."override_route", g."fallback_routes"
       FROM "virtual_models" v
       JOIN "global_virtual_models" g ON g."id" = v."global_id"
      WHERE v."agent_id" = $1 AND v."enabled" AND g."enabled"`,
    [agentId],
  )) as GrantRow[] | undefined;
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => [
    ...(row.override_route ? [row.override_route] : []),
    ...(Array.isArray(row.fallback_routes) ? row.fallback_routes : []),
  ]);
}

/** Whether a connection serves one of the routes (provider and auth type). */
export function routesUseProvider(
  routes: readonly ModelRoute[],
  provider: { provider: string; auth_type?: string | null },
): boolean {
  const name = provider.provider.toLowerCase();
  return routes.some(
    (route) =>
      !!route?.provider &&
      expandProviderNames([route.provider]).has(name) &&
      (!route.authType || !provider.auth_type || route.authType === provider.auth_type),
  );
}
