import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AGENT_CATEGORIES, AGENT_PLATFORMS } from 'thinker-shared';
import { PLAYGROUND_AGENT_SLUG } from '../../common/constants/playground.constants';
import { slugify } from '../../common/utils/slugify';
import { canWrite as operatorCanWrite, McpOperator } from '../mcp-auth';
import { McpToolDeps } from '../tool-deps';
import { auditMcpMutation } from '../mcp-audit';
import { ok, result } from '../tool-result';

/**
 * Agent lifecycle tools. The write path mirrors AgentsController exactly —
 * including the provider-enable compensation, because a brand-new agent that
 * cannot reach a provider is silently unroutable, and the cache invalidation
 * that keeps the harness list from serving a stale roster to the dashboard.
 */
export function registerAgentTools(
  server: McpServer,
  deps: McpToolDeps,
  operator: McpOperator,
): void {
  const invalidate = async (tenantId: string | null): Promise<void> => {
    if (tenantId) await deps.agentListCache.invalidate(tenantId);
  };

  server.registerTool(
    'thinker_agent_list',
    {
      title: 'List agents',
      description: 'List the workspace harnesses (agents) with usage rollups.',
      inputSchema: z.object({
        include_playground: z
          .boolean()
          .optional()
          .describe('Include the reserved Playground agent.'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ include_playground }) =>
      result(
        (async () => {
          const agents = await deps.timeseries.getAgentList(
            operator.tenantId,
            include_playground === true,
          );
          // sparkline is a dashboard-only field — strip it so an agent's context
          // is not filled with 24 numbers it cannot use.
          return {
            agents: agents.map((agent) => {
              const rest: Record<string, unknown> = { ...agent };
              delete rest.sparkline;
              return rest;
            }),
          };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_get',
    {
      title: 'Get an agent',
      description: 'Fetch one harness by name (slug).',
      inputSchema: z.object({ agent: z.string().min(1) }),
      annotations: { readOnlyHint: true },
    },
    async ({ agent }) =>
      result(
        (async () => ({ agent: await deps.lifecycle.findAgentInfo(operator.tenantId, agent) }))(),
      ),
  );

  server.registerTool(
    'thinker_agent_platforms',
    {
      title: 'List agent platforms',
      description: 'List valid agent platforms and categories for create/update.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      ok({
        platforms: [...AGENT_PLATFORMS],
        categories: [...AGENT_CATEGORIES],
      }),
  );

  // Everything below mutates state or returns a live secret — a read-only token
  // must not even see these tools, so the client cannot offer them.
  if (!operatorCanWrite(operator)) return;

  server.registerTool(
    'thinker_agent_create',
    {
      title: 'Create an agent',
      description:
        'Create a harness (agent) and return its ingest key once. The key is a secret — store it immediately.',
      inputSchema: z.object({
        name: z.string().min(1).max(100),
        agent_category: z.enum(AGENT_CATEGORIES).optional(),
        agent_platform: z.enum(AGENT_PLATFORMS).optional(),
        record_messages: z.boolean().optional(),
      }),
    },
    async ({ name, agent_category, agent_platform, record_messages }) =>
      result(
        (async () => {
          const slug = slugify(name);
          if (!slug) throw new Error('Agent name produces an empty slug');
          if (slug === PLAYGROUND_AGENT_SLUG) throw new Error('"Playground" is a reserved name');
          const created = await deps.apiKeys.onboardAgent({
            tenantId: operator.tenantId,
            ownerUserId: operator.userId,
            agentName: slug,
            displayName: name.trim(),
            agentCategory: agent_category,
            agentPlatform: agent_platform,
            recordMessages: record_messages,
          });
          try {
            await deps.providers.enableAllProvidersForAgent(created.agentId, created.tenantId);
          } catch (error) {
            // A committed agent with zero enabled providers is unroutable — roll
            // back rather than leave a broken harness behind. If the rollback
            // itself fails the agent survives, so still drop the caches that may
            // have captured it before rethrowing the original error.
            try {
              await deps.lifecycle.deleteAgent(created.tenantId, slug);
            } catch {
              // Best effort: the caller sees the provider error either way.
            }
            await invalidate(created.tenantId);
            throw error;
          }
          await invalidate(created.tenantId);
          deps.eventBus.emit(created.tenantId, 'agent', operator.userId);
          const displayName = name.trim();
          deps.triggerSignals?.emit({
            kind: 'harness',
            tenantId: created.tenantId,
            action: 'created',
            agentId: created.agentId,
            agentName: slug,
            displayName,
            userId: operator.userId,
          });
          auditMcpMutation(deps, operator, {
            entity: 'harness',
            action: 'created',
            tool: 'thinker_agent_create',
            entityId: created.agentId,
            entityName: displayName,
            fields: [
              'name',
              ...(agent_category ? ['agent_category'] : []),
              ...(agent_platform ? ['agent_platform'] : []),
              ...(record_messages !== undefined ? ['record_messages'] : []),
            ],
          });
          return {
            agent: {
              id: created.agentId,
              name: slug,
              display_name: displayName,
              agent_category: agent_category ?? null,
              agent_platform: agent_platform ?? null,
            },
            apiKey: created.apiKey,
          };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_update',
    {
      title: 'Update an agent',
      description: 'Rename a harness or change its category/platform.',
      inputSchema: z.object({
        agent: z.string().min(1),
        name: z.string().min(1).max(100).optional(),
        agent_category: z.enum(AGENT_CATEGORIES).optional(),
        agent_platform: z.enum(AGENT_PLATFORMS).optional(),
      }),
    },
    async ({ agent, name, agent_category, agent_platform }) =>
      result(
        (async () => {
          if (name !== undefined) {
            const slug = slugify(name);
            if (!slug) throw new Error('Agent name produces an empty slug');
            if (slug === PLAYGROUND_AGENT_SLUG) {
              throw new Error('"Playground" is a reserved name');
            }
            await deps.lifecycle.renameAgent(operator.tenantId, agent, slug, name.trim());
            // The resolver caches by name; drop the old slug or it keeps serving
            // the renamed agent for the cache TTL.
            deps.resolveAgent.invalidate(operator.tenantId, agent);
            deps.resolveAgent.invalidate(operator.tenantId, slug);
          }
          if (agent_category !== undefined || agent_platform !== undefined) {
            await deps.lifecycle.updateAgentType(operator.tenantId, name ? slugify(name) : agent, {
              agent_category,
              agent_platform,
            });
          }
          await invalidate(operator.tenantId);
          deps.eventBus.emit(operator.tenantId, 'agent', operator.userId);
          auditMcpMutation(deps, operator, {
            entity: 'harness',
            action: 'updated',
            tool: 'thinker_agent_update',
            entityId: agent,
            entityName: name?.trim() ?? agent,
            fields: [
              ...(name !== undefined ? ['name'] : []),
              ...(agent_category !== undefined ? ['agent_category'] : []),
              ...(agent_platform !== undefined ? ['agent_platform'] : []),
            ],
          });
          return { updated: agent };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_delete',
    {
      title: 'Delete an agent',
      description: 'Soft-delete a harness and deactivate its key.',
      inputSchema: z.object({ agent: z.string().min(1) }),
    },
    async ({ agent }) =>
      result(
        (async () => {
          const deleted = await deps.lifecycle.deleteAgent(operator.tenantId, agent);
          await invalidate(operator.tenantId);
          deps.eventBus.emit(operator.tenantId, 'agent', operator.userId);
          if (deleted) {
            deps.triggerSignals?.emit({
              kind: 'harness',
              tenantId: operator.tenantId,
              action: 'deleted',
              agentId: deleted.id,
              agentName: deleted.name,
              displayName: deleted.displayName,
              userId: operator.userId,
            });
          }
          auditMcpMutation(deps, operator, {
            entity: 'harness',
            action: 'deleted',
            tool: 'thinker_agent_delete',
            entityId: deleted?.id ?? agent,
            entityName: deleted?.displayName ?? deleted?.name ?? agent,
          });
          return { deleted: true, agent };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_rotate_key',
    {
      title: 'Rotate an agent key',
      description: 'Rotate the harness ingest key and return the new key once.',
      inputSchema: z.object({ agent: z.string().min(1) }),
    },
    async ({ agent }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          const rotated = await deps.apiKeys.rotateKey(operator.tenantId, agent);
          auditMcpMutation(deps, operator, {
            entity: 'harness',
            action: 'updated',
            tool: 'thinker_agent_rotate_key',
            entityId: agent,
            entityName: info.display_name || info.agent_name || agent,
            fields: ['apiKey'],
          });
          return rotated;
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_key_show',
    {
      title: 'Show an agent key',
      description:
        'Return the harness ingest key. Read-only access still exposes a live secret, so this requires the mcp:write scope.',
      inputSchema: z.object({ agent: z.string().min(1) }),
    },
    async ({ agent }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          const key = await deps.apiKeys.getKeyForAgent(operator.tenantId, agent);
          return { keyPrefix: key.keyPrefix, ...(key.fullKey ? { apiKey: key.fullKey } : {}) };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_keys_list',
    {
      title: 'List agent keys',
      description:
        'List every API key of a harness (no secrets): primary key first, with status (active, disabled, expired, revoked), expiry and last use.',
      inputSchema: z.object({ agent: z.string().min(1) }),
      annotations: { readOnlyHint: true },
    },
    async ({ agent }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          return { keys: await deps.apiKeys.listKeys(operator.tenantId, agent) };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_key_create',
    {
      title: 'Create an agent key',
      description:
        'Create an extra API key for a harness. expiresAt is an ISO date-time at most 365 days ahead, or null for a key that never expires. The full key is returned only once.',
      inputSchema: z.object({
        agent: z.string().min(1),
        name: z.string().min(1).max(100),
        expiresAt: z.string().min(1).nullable(),
      }),
    },
    async ({ agent, name, expiresAt }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          const created = await deps.apiKeys.createKey(operator.tenantId, agent, {
            name,
            expiresAt,
          });
          auditMcpMutation(deps, operator, {
            entity: 'harness_key',
            action: 'created',
            tool: 'thinker_agent_key_create',
            entityId: created.key.id,
            entityName: `${agent} / ${name}`,
            fields: ['name', 'expiresAt'],
          });
          return created;
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_key_update',
    {
      title: 'Rename, disable or enable an agent key',
      description: 'Rename a harness key, or disable / re-enable it (disabled: true | false).',
      inputSchema: z.object({
        agent: z.string().min(1),
        keyId: z.string().min(1),
        name: z.string().min(1).max(100).optional(),
        disabled: z.boolean().optional(),
      }),
    },
    async ({ agent, keyId, name, disabled }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          const updated = await deps.apiKeys.updateKey(operator.tenantId, agent, keyId, {
            name,
            disabled,
          });
          auditMcpMutation(deps, operator, {
            entity: 'harness_key',
            action: 'updated',
            tool: 'thinker_agent_key_update',
            entityId: keyId,
            entityName: `${agent} / ${updated.name ?? keyId}`,
            fields: [
              ...(name !== undefined ? ['name'] : []),
              ...(disabled !== undefined ? ['disabled'] : []),
            ],
          });
          return { key: updated };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_key_revoke',
    {
      title: 'Revoke an agent key',
      description:
        'Revoke an extra harness key for good. The primary key cannot be revoked: rotate or disable it.',
      inputSchema: z.object({ agent: z.string().min(1), keyId: z.string().min(1) }),
    },
    async ({ agent, keyId }) =>
      result(
        (async () => {
          const info = await deps.lifecycle.findAgentInfo(operator.tenantId, agent);
          if (!info) throw new Error(`Agent "${agent}" not found`);
          const revoked = await deps.apiKeys.revokeKey(operator.tenantId, agent, keyId);
          auditMcpMutation(deps, operator, {
            entity: 'harness_key',
            action: 'deleted',
            tool: 'thinker_agent_key_revoke',
            entityId: keyId,
            entityName: `${agent} / ${revoked.name ?? keyId}`,
          });
          return { key: revoked };
        })(),
      ),
  );
}
