import { TenantCacheService } from '../common/services/tenant-cache.service';
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '../auth/mcp-scopes';
import type { OrganizationRole } from '../entities/organization-member.entity';
import { hasRole } from '../common/guards/roles.guard';

/** The claims carried by one verified OAuth access token. */
export interface McpAccessTokenClaims {
  sub?: string;
  scope?: unknown;
  /** Organization pinned when the OAuth grant was authorized (issue 059). */
  tenant_id?: unknown;
}

/** The operator and capabilities carried by one verified OAuth access token. */
export interface McpOperator {
  userId: string;
  tenantId: string;
  scopes: ReadonlySet<string>;
  /** Role in the active organization (ADR 0006); caps what the scopes allow. */
  role: OrganizationRole;
  /** Request metadata carried for audit events recorded by mutating tools. */
  actorIp?: string | null;
  actorUserAgent?: string | null;
  credential?: string;
  keyId?: string | null;
  keyName?: string | null;
}

/**
 * Write access for a tool family: the token's write scope AND the
 * organization role (agents need `member`; providers and routing `admin`).
 */
export function canWrite(operator: McpOperator, required: OrganizationRole = 'member'): boolean {
  return operator.scopes.has(MCP_WRITE_SCOPE) && hasRole(operator.role, required);
}

/** Convert the OAuth JWT's space-separated scope claim to exact capabilities. */
export function scopesFromClaims(claims: McpAccessTokenClaims): ReadonlySet<string> {
  if (typeof claims.scope !== 'string') return new Set();
  return new Set(claims.scope.split(' ').filter(Boolean));
}

export { MCP_READ_SCOPE, MCP_WRITE_SCOPE };

/**
 * Resolve the subject of a cryptographically verified MCP access token to an
 * acting operator.
 *
 * Signature, issuer, audience, expiry, and baseline scope checks happen before
 * this function — `createMcpProtectedRequestHandler` owns them.
 *
 * Organization resolution:
 * - When the token carries a pinned `tenant_id` claim, the operator is bound
 *   strictly to that organization (switching the active organization in the
 *   dashboard never redirects an existing MCP client; a mismatching
 *   `X-Thinker-Organization` header is rejected).
 * - Legacy tokens issued before `tenant_id` pinning honor an explicit
 *   `X-Thinker-Organization` header when provided, or fall back to the user's
 *   saved active organization.
 *
 * Returns null when the user has no tenant or is no longer a member of the
 * pinned/requested organization; the MCP route answers 401.
 */
export async function resolveMcpOperator(
  tenantCache: TenantCacheService,
  claims: McpAccessTokenClaims,
  requestedTenantId?: string | null,
): Promise<McpOperator | null> {
  if (typeof claims.sub !== 'string' || !claims.sub) return null;
  const pinnedTenantId =
    typeof claims.tenant_id === 'string' && claims.tenant_id.trim()
      ? claims.tenant_id.trim()
      : null;
  const requested = requestedTenantId?.trim() || null;

  if (pinnedTenantId && requested && requested !== pinnedTenantId) {
    return null;
  }

  const targetTenantId = pinnedTenantId ?? requested ?? undefined;
  let access: Awaited<ReturnType<TenantCacheService['resolveAccess']>>;
  try {
    access = targetTenantId
      ? await tenantCache.resolveAccess(claims.sub, targetTenantId)
      : await tenantCache.resolveAccess(claims.sub);
  } catch {
    return null;
  }
  if (!access.tenantId || access.mustChangePassword) return null;
  return {
    userId: claims.sub,
    tenantId: access.tenantId,
    scopes: scopesFromClaims(claims),
    role: access.role ?? 'viewer',
  };
}
