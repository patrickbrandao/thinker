import type { McpOperator } from './mcp-auth';
import type { McpToolDeps } from './tool-deps';

export interface McpAuditInput {
  entity: string;
  action: 'created' | 'updated' | 'deleted';
  tool: string;
  entityId?: string | null;
  entityName?: string | null;
  fields?: string[];
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, ' ');
}

/**
 * Records an `audit.<action>` system event for a mutating MCP tool call so
 * changes made through MCP leave the same audit trail as the dashboard and CLI
 * (ADR 0006). Fire-and-forget via SystemEventsService.
 */
export function auditMcpMutation(
  deps: McpToolDeps,
  operator: McpOperator,
  spec: McpAuditInput,
): void {
  if (!deps.systemEvents || !operator.tenantId) return;
  const fields = (spec.fields ?? []).filter((f) => f.length > 0 && f.length <= 64).slice(0, 50);
  const shown = spec.entityName ?? spec.entityId ?? spec.entity;
  const metadata: Record<string, unknown> = {
    fields,
    source: 'mcp',
    tool: spec.tool,
    ...(operator.credential ? { credential: operator.credential } : {}),
    ...(operator.keyName ? { key_name: operator.keyName } : {}),
    ...(operator.keyId ? { key_id: operator.keyId } : {}),
  };
  deps.systemEvents.record({
    tenantId: operator.tenantId,
    level: spec.action === 'deleted' ? 'warning' : 'info',
    type: `audit.${spec.action}`,
    title: `${capitalize(spec.entity)} ${shown} ${spec.action}`,
    message: fields.length ? `Fields: ${fields.join(', ')}` : '',
    entityType: spec.entity,
    entityId: spec.entityId ?? null,
    entityName: spec.entityName ?? null,
    actorUserId: operator.userId ?? null,
    actorIp: operator.actorIp ?? null,
    actorUserAgent: operator.actorUserAgent ?? null,
    metadata,
    vars: { 'audit.fields': fields.join(', ') },
  });
}
