import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { AUTH_TYPES, MAX_VIRTUAL_MODEL_FALLBACKS, RESPONSE_MODES } from 'thinker-shared';
import { canWrite as operatorCanWrite, McpOperator } from '../mcp-auth';
import { McpToolDeps } from '../tool-deps';
import { auditMcpMutation } from '../mcp-audit';
import { result } from '../tool-result';

async function findGlobal(deps: McpToolDeps, tenantId: string, nameOrId: string) {
  const rows = await deps.globalVirtualModels.list(tenantId);
  const wanted = nameOrId.toLowerCase();
  const hit =
    rows.find((r) => r.id === nameOrId) ?? rows.find((r) => r.name.toLowerCase() === wanted);
  if (!hit) {
    const names = rows.map((r) => r.name).join(', ');
    throw new Error(
      `Global virtual model "${nameOrId}" not found` +
        (names ? ` (global virtual models: ${names})` : ' (there are none)'),
    );
  }
  return hit;
}

/**
 * Global virtual models (ADR 0019): a chain defined once per organization.
 * A harness uses one through a link, which keeps its own name (alias), order
 * and enabled flag and reads the chain from the global model.
 */
export function registerGlobalVirtualModelTools(
  server: McpServer,
  deps: McpToolDeps,
  operator: McpOperator,
): void {
  const tenantId = operator.tenantId;
  if (!tenantId) return;

  server.registerTool(
    'thinker_routing_global_virtual_list',
    {
      title: 'List global virtual models',
      description:
        'List the global virtual models of the organization: each with its chain, options, ' +
        'whether it is linked to all harnesses, and the harnesses that link it (with the alias ' +
        'each one publishes it under).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      result(
        (async () => ({
          global_virtual_models: await deps.globalVirtualModels.list(tenantId),
        }))(),
      ),
  );

  if (!operatorCanWrite(operator, 'admin')) return;

  server.registerTool(
    'thinker_routing_global_virtual_save',
    {
      title: 'Create or update a global virtual model',
      description:
        'Create a global virtual model, or update one found by `global` (name ignoring case, or ' +
        'id). Only the fields you pass change. model is the primary and fallbacks (max 9) ' +
        'follow it; routes may use any connection of the organization, whatever each harness ' +
        'has enabled. all_harnesses links it to every harness, future ones included; agents ' +
        'sets the exact set of linked harnesses. An edit applies at once to every linked harness.',
      inputSchema: z.object({
        global: z.string().min(1).optional().describe('Name or id to update; omit to create.'),
        name: z.string().min(1).max(64).optional().describe('Name (required on create).'),
        model: z.string().min(1).optional().describe('Primary model of the chain.'),
        provider: z.string().min(1).optional(),
        auth_type: z.enum(AUTH_TYPES).optional(),
        key_label: z.string().min(1).max(50).optional(),
        clear_model: z.boolean().optional().describe('Remove the primary and its fallbacks.'),
        fallbacks: z.array(z.string().min(1)).max(MAX_VIRTUAL_MODEL_FALLBACKS).optional(),
        continue_on_default: z.boolean().optional(),
        response_mode: z.enum(RESPONSE_MODES).optional(),
        enabled: z.boolean().optional(),
        all_harnesses: z.boolean().optional(),
        agents: z.array(z.string().min(1)).optional().describe('Harness names to link.'),
      }),
    },
    async ({ global, model, provider, auth_type, key_label, clear_model, fallbacks, ...rest }) =>
      result(
        (async () => {
          const input = {
            ...rest,
            ...(model
              ? {
                  override_route: {
                    model,
                    ...(provider ? { provider } : {}),
                    ...(auth_type ? { authType: auth_type } : {}),
                    ...(key_label ? { keyLabel: key_label } : {}),
                  },
                }
              : {}),
            ...(clear_model ? { override_route: null, fallback_routes: [] } : {}),
            ...(fallbacks && !clear_model
              ? { fallback_routes: fallbacks.map((m) => ({ model: m })) }
              : {}),
          };
          if (!global) {
            if (!rest.name) throw new Error('name is required to create a global virtual model');
            const created = await deps.globalVirtualModels.create(tenantId, input);
            auditMcpMutation(deps, operator, {
              entity: 'global_virtual_model',
              action: 'created',
              tool: 'thinker_routing_global_virtual_save',
              entityId: created.id,
              entityName: created.name,
              fields: Object.keys(input),
            });
            return { global_virtual_model: created };
          }
          const row = await findGlobal(deps, tenantId, global);
          const updated = await deps.globalVirtualModels.update(tenantId, row.id, input);
          auditMcpMutation(deps, operator, {
            entity: 'global_virtual_model',
            action: 'updated',
            tool: 'thinker_routing_global_virtual_save',
            entityId: row.id,
            entityName: updated.name ?? row.name,
            fields: Object.keys(input),
          });
          return { global_virtual_model: updated };
        })(),
      ),
  );

  server.registerTool(
    'thinker_routing_global_virtual_link',
    {
      title: 'Link a global virtual model to a harness',
      description:
        'Link a global virtual model to one harness, optionally under another name (the alias ' +
        'the harness sends as `model`). The chain stays read-only on the harness. Rename, ' +
        'disable or remove the link with the thinker_routing_virtual_* tools.',
      inputSchema: z.object({
        agent: z.string().min(1),
        global: z.string().min(1).describe('Name or id of the global virtual model.'),
        name: z.string().min(1).max(64).optional().describe('Alias on the harness.'),
      }),
    },
    async ({ agent: agentName, global, name }) =>
      result(
        (async () => {
          const agent = await deps.resolveAgent.resolve(tenantId, agentName);
          const row = await findGlobal(deps, tenantId, global);
          const linked = await deps.globalVirtualModels.link(agent, row.id, name);
          auditMcpMutation(deps, operator, {
            entity: 'virtual_model',
            action: 'created',
            tool: 'thinker_routing_global_virtual_link',
            entityId: linked.id,
            entityName: `${agentName} / ${name ?? row.name}`,
            fields: ['global', ...(name ? ['name'] : [])],
          });
          return { virtual_model: linked };
        })(),
      ),
  );

  server.registerTool(
    'thinker_routing_global_virtual_delete',
    {
      title: 'Delete a global virtual model',
      description:
        'Delete a global virtual model, found by name (ignoring case) or id, together with its ' +
        'links on every harness.',
      inputSchema: z.object({ global: z.string().min(1) }),
      annotations: { destructiveHint: true },
    },
    async ({ global }) =>
      result(
        (async () => {
          const row = await findGlobal(deps, tenantId, global);
          await deps.globalVirtualModels.delete(tenantId, row.id);
          auditMcpMutation(deps, operator, {
            entity: 'global_virtual_model',
            action: 'deleted',
            tool: 'thinker_routing_global_virtual_delete',
            entityId: row.id,
            entityName: row.name,
          });
          return { ok: true, deleted: { id: row.id, name: row.name, links: row.links.length } };
        })(),
      ),
  );
}
