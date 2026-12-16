import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  CUSTOM_PROVIDER_ALIAS_MAX_LENGTH,
  CUSTOM_PROVIDER_ALIAS_PATTERN,
  SHARED_PROVIDER_BY_ID_OR_ALIAS,
  SHARED_PROVIDERS,
  SUPPORTED_SUBSCRIPTION_PROVIDER_IDS,
  normalizeProviderName,
} from 'thinker-shared';
import { AgentEnabledProvider } from '../../entities/agent-enabled-provider.entity';
import { TenantProvider } from '../../entities/tenant-provider.entity';
import {
  agentDisableBlockedMessage,
  collectAffectedVirtualModels,
  makeAgentProviderRouteMatcher,
} from '../../routing/routing-core/agent-provider-impact';
import { canWrite as operatorCanWrite, McpOperator } from '../mcp-auth';
import { McpToolDeps } from '../tool-deps';
import { auditMcpMutation } from '../mcp-audit';
import { ok, result } from '../tool-result';
import { providerKeyDisplay } from '../../common/utils/provider-key-mask';
import {
  assertCanUseLocalRunners,
  canUsePrivateDestinations,
} from '../../common/utils/private-url-policy';

const AUTH_TYPES = ['api_key', 'subscription', 'local'] as const;

/**
 * Provider connection tools. Providers are tenant-global; an agent only decides
 * which connection performs a discovery call. The catalog comes from
 * thinker-shared — the same registry the CLI and dashboard use — so "what can
 * I connect?" cannot drift between surfaces.
 */
/**
 * Model count per connection. A custom provider keeps its models on its own
 * row (entered by hand) and never fills the connection's discovery cache, so
 * its count comes from there instead of reading as an empty catalog.
 */
async function modelCounter(
  deps: McpToolDeps,
  tenantId: string,
): Promise<(p: { provider: string; cached_models?: unknown[] | null }) => number> {
  const custom = new Map(
    (await deps.customProviders.list(tenantId)).map((c) => [
      `custom:${c.id}`,
      Array.isArray(c.models) ? c.models.length : 0,
    ]),
  );
  return (p) => custom.get(p.provider) ?? p.cached_models?.length ?? 0;
}

export function registerProviderTools(
  server: McpServer,
  deps: McpToolDeps,
  operator: McpOperator,
): void {
  server.registerTool(
    'thinker_provider_list',
    {
      title: 'List provider connections',
      description: 'List the workspace provider connections and their cached model counts.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      result(
        (async () => {
          const modelCount = await modelCounter(deps, operator.tenantId);
          return {
            connections: (await deps.providers.getProviders(operator.tenantId)).map((p) => ({
              id: p.id,
              provider: p.provider,
              auth_type: p.auth_type,
              label: p.label,
              region: p.region,
              is_active: p.is_active,
              ...providerKeyDisplay(p),
              cached_model_count: modelCount(p),
              models_fetched_at: p.models_fetched_at,
              connected_at: p.connected_at,
            })),
            custom_providers: (await deps.customProviders.list(operator.tenantId)).map((c) => ({
              id: c.id,
              name: c.name,
              alias: c.alias,
              base_url: c.base_url,
              model_count: Array.isArray(c.models) ? c.models.length : 0,
            })),
          };
        })(),
      ),
  );

  server.registerTool(
    'thinker_provider_catalog',
    {
      title: 'Provider catalog',
      description: 'List every connectable provider with its supported auth types.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      ok({
        providers: SHARED_PROVIDERS.map((p) => ({
          id: p.id,
          displayName: p.displayName,
          ...(p.aliases.length ? { aliases: [...p.aliases] } : {}),
          authTypes: [
            ...(p.localOnly ? ['local'] : []),
            ...(p.requiresApiKey ? ['api_key'] : []),
            ...(SUPPORTED_SUBSCRIPTION_PROVIDER_IDS.includes(p.id) ? ['subscription'] : []),
          ],
        })),
      }),
  );

  server.registerTool(
    'thinker_provider_custom_list',
    {
      title: 'List custom providers',
      description:
        'List the workspace custom providers (OpenAI- or Anthropic-compatible endpoints).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () =>
      result(
        (async () => ({
          custom_providers: (await deps.customProviders.list(operator.tenantId)).map((c) => ({
            id: c.id,
            name: c.name,
            alias: c.alias,
            base_url: c.base_url,
          })),
        }))(),
      ),
  );

  // Everything below connects, disconnects, or mutates provider access — a
  // read-only token must not see these tools.
  if (!operatorCanWrite(operator, 'admin')) return;

  server.registerTool(
    'thinker_provider_connect',
    {
      title: 'Connect a provider',
      description:
        'Connect a provider for the workspace (tenant-wide) and discover its models. Supply the credential via api_key.',
      inputSchema: z.object({
        provider: z.string().min(1),
        api_key: z.string().min(1).optional(),
        auth_type: z.enum(AUTH_TYPES).optional(),
        region: z.string().min(1).optional(),
        label: z.string().max(50).optional(),
        agent: z.string().min(1).describe('Agent that performs discovery.'),
      }),
    },
    async ({ provider, api_key, auth_type, region, label, agent }) =>
      result(
        (async () => {
          const resolved = await deps.resolveAgent.resolve(operator.tenantId, agent, {
            allowPlayground: true,
          });
          const normalized = provider.trim().toLowerCase();
          const known =
            SHARED_PROVIDER_BY_ID_OR_ALIAS.get(normalized) ??
            SHARED_PROVIDER_BY_ID_OR_ALIAS.get(normalizeProviderName(normalized));
          if (!known) throw new Error(`Unknown provider: ${provider}`);
          // Local runners reach services on the host (#102, ADR 0006).
          if (known.localOnly) assertCanUseLocalRunners({ role: operator.role });
          const upserted = await deps.providers.upsertProvider(
            resolved.id,
            resolved.tenant_id,
            // Persist the canonical id, not the alias the caller typed, or every
            // later lookup (refresh/disable) fails to find the connection.
            known.id,
            api_key,
            auth_type,
            region,
            label,
            operator.userId,
          );
          let modelsDiscovered = true;
          let discoveryError: string | undefined;
          try {
            await deps.modelDiscovery.discoverModels(upserted.provider);
          } catch (error) {
            // The connection is already saved; discovery is retryable via refresh.
            modelsDiscovered = false;
            discoveryError = error instanceof Error ? error.message : String(error);
          }
          auditMcpMutation(deps, operator, {
            entity: 'provider',
            action: upserted.isNew ? 'created' : 'updated',
            tool: 'thinker_provider_connect',
            entityId: upserted.provider.id,
            entityName: upserted.provider.label
              ? `${upserted.provider.provider} (${upserted.provider.label})`
              : upserted.provider.provider,
            fields: [
              'provider',
              ...(api_key ? ['api_key'] : []),
              ...(auth_type ? ['auth_type'] : []),
              ...(region ? ['region'] : []),
              ...(label ? ['label'] : []),
            ],
          });
          return {
            id: upserted.provider.id,
            provider: upserted.provider.provider,
            auth_type: upserted.provider.auth_type,
            is_new: upserted.isNew,
            label: upserted.provider.label,
            models_discovered: modelsDiscovered,
            ...(discoveryError ? { discovery_error: discoveryError } : {}),
          };
        })(),
      ),
  );

  server.registerTool(
    'thinker_provider_disconnect',
    {
      title: 'Disconnect a provider',
      description: 'Remove a provider connection from the workspace.',
      inputSchema: z.object({
        provider: z.string().min(1),
        auth_type: z.enum(AUTH_TYPES).optional(),
        label: z.string().min(1).optional(),
        agent: z.string().min(1),
      }),
    },
    async ({ provider, auth_type, label, agent }) =>
      result(
        (async () => {
          const resolved = await deps.resolveAgent.resolve(operator.tenantId, agent, {});
          const { notifications } = await deps.providers.removeProvider(
            resolved.id,
            resolved.tenant_id,
            provider,
            auth_type,
            label,
          );
          auditMcpMutation(deps, operator, {
            entity: 'provider',
            action: 'deleted',
            tool: 'thinker_provider_disconnect',
            entityId: provider,
            entityName: label ? `${provider} (${label})` : provider,
          });
          return { ok: true, notifications };
        })(),
      ),
  );

  server.registerTool(
    'thinker_provider_refresh',
    {
      title: 'Refresh provider models',
      description:
        'Re-run model discovery. With a provider, refresh that connection; otherwise refresh every connection for the agent.',
      inputSchema: z.object({
        agent: z.string().min(1),
        provider: z.string().min(1).optional(),
        auth_type: z.enum(AUTH_TYPES).optional(),
      }),
    },
    async ({ agent, provider, auth_type }) =>
      result(
        (async () => {
          const resolved = await deps.resolveAgent.resolve(operator.tenantId, agent, {
            allowPlayground: true,
          });
          if (provider) {
            const refreshed = await deps.modelDiscovery.refreshProvider(
              resolved.tenant_id,
              provider,
              auth_type,
            );
            return { provider, ...refreshed };
          }
          await deps.modelDiscovery.discoverAllForAgent(resolved.tenant_id, { forceRefresh: true });
          const connections = await deps.providers.getProviders(resolved.tenant_id);
          const modelCount = await modelCounter(deps, resolved.tenant_id);
          return {
            connections: connections.map((p) => ({
              provider: p.provider,
              auth_type: p.auth_type,
              label: p.label,
              cached_model_count: modelCount(p),
            })),
          };
        })(),
      ),
  );

  server.registerTool(
    'thinker_provider_custom_add',
    {
      title: 'Register a custom provider',
      description:
        'Register a custom OpenAI- or Anthropic-compatible provider. Models are discovered from the endpoint when not supplied.',
      inputSchema: z.object({
        name: z.string().min(1).max(50),
        base_url: z.string().url(),
        alias: z
          .string()
          .trim()
          .toLowerCase()
          .max(CUSTOM_PROVIDER_ALIAS_MAX_LENGTH)
          .regex(CUSTOM_PROVIDER_ALIAS_PATTERN)
          .nullable()
          .optional(),
        api_kind: z.enum(['openai', 'anthropic', 'responses', 'google', 'azure']).optional(),
        api_key: z.string().min(1).optional(),
        models: z.array(z.string().min(1).max(100)).max(500).optional(),
      }),
    },
    async ({ name, base_url, alias, api_kind, api_key, models }) =>
      result(
        (async () => {
          const modelDtos =
            models && models.length > 0
              ? models.map((model_name) => ({ model_name }))
              : await deps.customProviders
                  .probeModels(base_url, api_key, api_kind ?? 'openai', name, {
                    allowPrivate: canUsePrivateDestinations({ role: operator.role }),
                  })
                  .then((probed) => probed.map((m) => ({ model_name: m.model_name })));
          if (modelDtos.length === 0) {
            throw new Error('No models found at the endpoint; pass models explicitly');
          }
          const created = await deps.customProviders.create(
            operator.tenantId,
            { name, alias, base_url, api_kind, apiKey: api_key, models: modelDtos },
            operator.userId,
            { allowPrivate: canUsePrivateDestinations({ role: operator.role }) },
          );
          auditMcpMutation(deps, operator, {
            entity: 'custom_provider',
            action: 'created',
            tool: 'thinker_provider_custom_add',
            entityId: created.id,
            entityName: created.name,
            fields: [
              'name',
              'base_url',
              ...(alias !== undefined ? ['alias'] : []),
              ...(api_kind ? ['api_kind'] : []),
              ...(api_key ? ['api_key'] : []),
              ...(models ? ['models'] : []),
            ],
          });
          return { id: created.id, name: created.name, alias: created.alias };
        })(),
      ),
  );

  server.registerTool(
    'thinker_provider_custom_remove',
    {
      title: 'Remove a custom provider',
      description: 'Delete a custom provider registration by name.',
      inputSchema: z.object({ name: z.string().min(1) }),
    },
    async ({ name }) =>
      result(
        (async () => {
          const match = (await deps.customProviders.list(operator.tenantId)).find(
            (c) => c.name === name || c.alias === name,
          );
          if (!match) throw new Error(`Custom provider "${name}" not found`);
          await deps.customProviders.remove(operator.tenantId, match.id, operator.userId);
          auditMcpMutation(deps, operator, {
            entity: 'custom_provider',
            action: 'deleted',
            tool: 'thinker_provider_custom_remove',
            entityId: match.id,
            entityName: match.name,
          });
          return { removed: true, name };
        })(),
      ),
  );

  server.registerTool(
    'thinker_agent_provider_enable',
    {
      title: 'Enable a provider for an agent',
      description: 'Grant one provider connection to a harness.',
      inputSchema: z.object({
        agent: z.string().min(1),
        provider: z.string().min(1),
        auth_type: z.enum(AUTH_TYPES).optional(),
        label: z.string().min(1).optional(),
      }),
    },
    async ({ agent, provider, auth_type, label }) =>
      result(setAgentProviderEnabled(deps, operator, agent, provider, auth_type, label, true)),
  );

  server.registerTool(
    'thinker_agent_provider_disable',
    {
      title: 'Disable a provider for an agent',
      description: 'Revoke one provider connection from a harness.',
      inputSchema: z.object({
        agent: z.string().min(1),
        provider: z.string().min(1),
        auth_type: z.enum(AUTH_TYPES).optional(),
        label: z.string().min(1).optional(),
      }),
    },
    async ({ agent, provider, auth_type, label }) =>
      result(setAgentProviderEnabled(deps, operator, agent, provider, auth_type, label, false)),
  );
}

async function setAgentProviderEnabled(
  deps: McpToolDeps,
  operator: McpOperator,
  agentName: string,
  provider: string,
  authType: ('api_key' | 'subscription' | 'local') | undefined,
  label: string | undefined,
  enabled: boolean,
): Promise<unknown> {
  const agent = await deps.resolveAgent.resolve(operator.tenantId, agentName);
  const connections = await deps.providers.getProviders(agent.tenant_id);
  const connection = connections.find(
    (p) =>
      p.provider === provider &&
      (authType === undefined || p.auth_type === authType) &&
      (label === undefined || p.label === label),
  );
  if (!connection) {
    throw new Error(`No ${provider} connection matches the given auth type/label`);
  }
  if (enabled) {
    await deps.agentEnabledProviderRepo
      .createQueryBuilder()
      .insert()
      .into(AgentEnabledProvider)
      .values({ agent_id: agent.id, tenant_provider_id: connection.id })
      .orIgnore()
      .execute();
  } else {
    // Disabling a connection that a route still points at would leave that
    // route unusable, so reject it exactly as the REST controller does.
    const affected = await findAffectedRoutes(deps, agent.id, connection);
    const affectedVirtuals = collectAffectedVirtualModels(
      await deps.virtualModels.list(agent.id),
      agent.name,
      makeAgentProviderRouteMatcher(connection),
    );
    if (affected.length > 0 || affectedVirtuals.length > 0) {
      throw new Error(agentDisableBlockedMessage(affected.length, affectedVirtuals));
    }
    await deps.agentEnabledProviderRepo.delete({
      agent_id: agent.id,
      tenant_provider_id: connection.id,
    });
  }
  await deps.providers.recalculateTiers(agent.id, agent.tenant_id);
  auditMcpMutation(deps, operator, {
    entity: 'harness_provider',
    action: 'updated',
    tool: enabled ? 'thinker_agent_provider_enable' : 'thinker_agent_provider_disable',
    entityId: connection.id,
    entityName: `${agent.name} / ${provider}`,
    fields: ['enabled'],
  });
  return { ok: true, agent: agent.name, provider, enabled };
}

/**
 * Routes that would break if this connection were disabled: a tier
 * assignment whose primary route or fallback resolves to
 * the connection. Mirrors AgentEnabledProvidersController.findAffectedRoutes.
 */
async function findAffectedRoutes(
  deps: McpToolDeps,
  agentId: string,
  provider: TenantProvider,
): Promise<string[]> {
  const belongs = makeAgentProviderRouteMatcher(provider);

  const affected: string[] = [];
  const tiers = await deps.tiers.getTiers(agentId, provider.tenant_id);
  for (const tier of tiers) {
    if (belongs(tier.override_route)) affected.push(`${tier.tier}: primary`);
    for (const [i, fallback] of (tier.fallback_routes ?? []).entries()) {
      if (belongs(fallback)) affected.push(`${tier.tier}: fallback ${i + 1}`);
    }
  }
  return affected;
}
