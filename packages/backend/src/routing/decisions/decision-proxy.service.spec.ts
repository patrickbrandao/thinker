import {
  currentOutboundScope,
  ProviderProxyFailedError,
  type OutboundScope,
} from '../../common/outbound/outbound-proxy';
import { ProxyEgressService } from '../../proxy-servers/proxy-egress.service';
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import { DecisionProxyService, type DecisionExecutionInput } from './decision-proxy.service';
import type { CustomProvider } from '../../entities/custom-provider.entity';
import { VirtualModel } from '../../entities/virtual-model.entity';
import { VirtualModelService } from '../virtual-models/virtual-model.service';

jest.mock('../../common/outbound/outbound-proxy', () => {
  const actual = jest.requireActual<typeof import('../../common/outbound/outbound-proxy')>(
    '../../common/outbound/outbound-proxy',
  );
  return {
    ...actual,
    outboundFetch: jest.fn(),
  };
});

jest.mock('../cloud-credentials/authorize-request', () => ({
  authorizeCloudRequest: jest.fn(
    async (_apiKey: string, req: { headers: Record<string, string> }) => req.headers,
  ),
}));

jest.mock('../../common/utils/url-validation', () => ({
  validatePublicUrl: jest.fn(async () => undefined),
}));

const { outboundFetch } = jest.requireMock('../../common/outbound/outbound-proxy') as {
  outboundFetch: jest.Mock;
};
const { authorizeCloudRequest } = jest.requireMock('../cloud-credentials/authorize-request') as {
  authorizeCloudRequest: jest.Mock;
};
const { validatePublicUrl } = jest.requireMock('../../common/utils/url-validation') as {
  validatePublicUrl: jest.Mock;
};

function makeInput(model: string): DecisionExecutionInput {
  return {
    requestId: 'req-1',
    tenantId: 'tenant-1',
    agentId: 'agent-1',
    agentName: 'harness-1',
    userId: null,
    ir: {
      ingressDialect: 'systemone',
      requestedModel: model,
      state: 'check order',
      assets: {},
      dangerZoneHeaders: {},
      questions: [
        {
          internalId: 'approve',
          originalName: 'approve',
          type: 'noul',
          instructions: 'Approve?',
        },
      ],
    },
  };
}

function makeService(overrides: {
  customProvider?: CustomProvider | null;
  virtualModels?: unknown[];
  hasActiveProvider?: boolean;
  keys?: Array<{
    id: string;
    label: string;
    apiKey: string;
    baseUrl?: string | null;
    baseUrlAllowsPrivate?: boolean;
    region?: string | null;
  }>;
  egress?: { scopeForConnection: jest.Mock };
}) {
  const requestRepo = {
    create: (x: unknown) => x,
    save: jest.fn(async (x: unknown) => x),
    update: jest.fn(async () => undefined),
  };
  const messageRepo = {
    create: (x: unknown) => x,
    save: jest.fn(async (x: unknown) => x),
    update: jest.fn(async () => undefined),
  };
  const virtualModelService = {
    list: jest.fn(async () =>
      (overrides.virtualModels ?? []).map((vm) => ({
        tenant_id: 'tenant-1',
        ...(vm as Record<string, unknown>),
      })),
    ),
  };
  const customProviderRepo = {
    findOne: jest.fn(async () => overrides.customProvider ?? null),
  };
  const providerKeyService = {
    getProviderKeys: jest.fn(async () => overrides.keys ?? []),
    hasActiveProvider: jest.fn(async () => overrides.hasActiveProvider ?? false),
  };
  const modelDiscovery = {
    getModelsForAgent: jest.fn(async () => []),
  };
  const pricingCache = {
    getByModel: jest.fn(() => null),
  };

  const service = new DecisionProxyService(
    requestRepo as never,
    messageRepo as never,
    virtualModelService as never,
    customProviderRepo as never,
    providerKeyService as never,
    modelDiscovery as never,
    pricingCache as never,
    undefined,
    overrides.egress as never,
  );
  return { service, requestRepo, messageRepo, providerKeyService, virtualModelService };
}

describe('DecisionProxyService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('agent provider scope enforcement (task 170)', () => {
    const customId = '00000000-0000-4000-8000-000000000010';
    const localCustom = {
      id: customId,
      tenant_id: 'tenant-1',
      name: 'Local Llama',
      base_url: 'http://127.0.0.1:9931/v1',
      api_kind: 'openai',
      local_type: 'llamacpp',
      allow_private_destination: true,
      decision_api_format: 'typesafe_systemone',
      models: [{ model_name: 'jev-local', output_modalities: ['decisions'] }],
    } as unknown as CustomProvider;

    it('refuses a custom/local provider with 401 M100 before eligibility checks or DB attempt rows when disabled/unassigned', async () => {
      const { service, providerKeyService, messageRepo, requestRepo } = makeService({
        customProvider: localCustom,
        keys: [],
      });

      const out = await service.execute(makeInput(`custom:${customId}/jev-local`));

      expect(providerKeyService.getProviderKeys).toHaveBeenCalledWith(
        'tenant-1',
        `custom:${customId}`,
        'local',
        'agent-1',
      );
      expect(out.status).toBe(401);
      expect(JSON.stringify(out.body)).toContain('M100');
      expect(requestRepo.update).toHaveBeenCalledWith(
        { id: 'req-1' },
        expect.objectContaining({ error_code: 'M100' }),
      );
      expect(messageRepo.save).not.toHaveBeenCalled();
      expect(outboundFetch).not.toHaveBeenCalled();

      // Non-decision custom provider also returns 401 M100 (not 400 M305) when unassigned.
      const genericCustom = {
        ...localCustom,
        local_type: null,
        decision_api_format: null,
      } as unknown as CustomProvider;
      const generic = makeService({ customProvider: genericCustom, keys: [] });
      const genericOut = await generic.service.execute(makeInput(`custom:${customId}/gpt-custom`));
      expect(genericOut.status).toBe(401);
      expect(JSON.stringify(genericOut.body)).toContain('M100');
      expect(generic.messageRepo.save).not.toHaveBeenCalled();
    });

    it('blocks legacy synthetic ollama routes when ollama is not active for the agent', async () => {
      const { service, providerKeyService, messageRepo } = makeService({
        virtualModels: [
          {
            id: 'vm-1',
            name: 'ollama-vm',
            enabled: true,
            override_route: { provider: 'ollama', authType: 'local', model: 'llama3:8b' },
            fallback_routes: [],
            decision_emulation_enabled: true,
          },
        ],
        hasActiveProvider: false,
        keys: [{ id: 'ollama', label: 'Default', apiKey: '' }],
      });

      const out = await service.execute(makeInput('ollama-vm'));

      expect(providerKeyService.hasActiveProvider).toHaveBeenCalledWith(
        'tenant-1',
        'ollama',
        'agent-1',
      );
      expect(out.status).toBe(401);
      expect(JSON.stringify(out.body)).toContain('M100');
      expect(messageRepo.save).not.toHaveBeenCalled();
      expect(outboundFetch).not.toHaveBeenCalled();
    });

    it('allows a keyless local custom provider when active and enabled for the agent', async () => {
      outboundFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'dec_1',
            model: 'jev-local',
            answers: { approve: { type: 'noul', noul: 0.9 } },
            usage: { prompt_tokens: 10, completion_tokens: 0 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      const { service } = makeService({
        customProvider: localCustom,
        keys: [{ id: 'tp-local', label: 'Default', apiKey: '' }],
      });

      const out = await service.execute(makeInput(`custom:${customId}/jev-local`));

      expect(out.status).toBe(200);
      expect(outboundFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('SSRF, DNS pinning and redirect blocking for overridden baseUrl (task 168)', () => {
    it('applies validatePublicUrl, redirect:error and pinDestination on built-in native decision overrides', async () => {
      outboundFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'dec_2',
            model: 'jev-1.14.0',
            answers: { approve: { type: 'noul', noul: 0.85 } },
            usage: { prompt_tokens: 10, completion_tokens: 0 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      const { service } = makeService({
        virtualModels: [
          {
            id: 'vm-ts',
            name: 'ts-override',
            enabled: true,
            override_route: { provider: 'typesafe', authType: 'api_key', model: 'jev-1.14.0' },
            fallback_routes: [],
          },
        ],
        keys: [
          {
            id: 'tp-1',
            label: 'Default',
            apiKey: 'sk-ts',
            baseUrl: 'https://custom-ts.example.com',
            baseUrlAllowsPrivate: false,
          },
        ],
      });

      const out = await service.execute(makeInput('ts-override'));
      expect(out.status).toBe(200);
      expect(validatePublicUrl).toHaveBeenCalledWith('https://custom-ts.example.com/v1/systemone', {
        allowPrivate: false,
      });
      expect(outboundFetch).toHaveBeenCalledWith(
        'https://custom-ts.example.com/v1/systemone',
        expect.objectContaining({ redirect: 'error' }),
        { pinDestination: true, allowPrivateDestination: false },
      );
    });

    it('applies validatePublicUrl, redirect:error and pinDestination on built-in emulated decision overrides', async () => {
      outboundFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'chat_1',
            model: 'llama-3.3-70b-versatile',
            choices: [
              {
                message: {
                  content: JSON.stringify({ approve: 0.75 }),
                },
              },
            ],
            usage: { prompt_tokens: 12, completion_tokens: 8 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      const groq = makeService({
        virtualModels: [
          {
            id: 'vm-emu-groq',
            name: 'emu-groq',
            enabled: true,
            override_route: {
              provider: 'groq',
              authType: 'api_key',
              model: 'llama-3.3-70b-versatile',
            },
            fallback_routes: [],
            decision_emulation_enabled: true,
          },
        ],
        keys: [
          {
            id: 'tp-2',
            label: 'Default',
            apiKey: 'gsk-test',
            baseUrl: 'https://custom-groq.example.com',
            baseUrlAllowsPrivate: false,
          },
        ],
      });
      const out = await groq.service.execute(makeInput('emu-groq'));
      expect(out.status).toBe(200);
      expect(validatePublicUrl).toHaveBeenCalledWith(
        'https://custom-groq.example.com/v1/chat/completions',
        { allowPrivate: false },
      );
      expect(outboundFetch).toHaveBeenCalledWith(
        'https://custom-groq.example.com/v1/chat/completions',
        expect.objectContaining({ redirect: 'error' }),
        { pinDestination: true, allowPrivateDestination: false },
      );
    });
  });

  describe('per-connection URL isolation on key rotation (task 169)', () => {
    it('re-resolves endpoint URL and SSRF policy per connection and records the served connection on rotation', async () => {
      outboundFetch
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ detail: 'invalid key' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'dec_rotated',
              model: 'jev-1.14.0',
              answers: { approve: { type: 'noul', noul: 0.91 } },
              usage: { prompt_tokens: 10, completion_tokens: 0 },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );

      const { service, messageRepo } = makeService({
        virtualModels: [
          {
            id: 'vm-rot',
            name: 'ts-rotate',
            enabled: true,
            override_route: { provider: 'typesafe', authType: 'api_key', model: 'jev-1.14.0' },
            fallback_routes: [],
          },
        ],
        keys: [
          {
            id: 'tp-proxy-a',
            label: 'ProxyA',
            apiKey: 'sk-key-a',
            baseUrl: 'https://proxy-a.example.com',
            baseUrlAllowsPrivate: false,
          },
          {
            id: 'tp-official',
            label: 'Official',
            apiKey: 'sk-secret-official',
            baseUrl: null,
          },
        ],
      });

      const out = await service.execute(makeInput('ts-rotate'));
      expect(out.status).toBe(200);
      expect(outboundFetch).toHaveBeenCalledTimes(2);

      // First call went to proxy-a with key-a (pinned + redirect:error)
      const [url0, init0, opts0] = outboundFetch.mock.calls[0] as [
        string,
        { headers: Record<string, string>; redirect?: string },
        Record<string, unknown>,
      ];
      expect(url0).toBe('https://proxy-a.example.com/v1/systemone');
      expect(JSON.stringify(init0.headers)).toContain('sk-key-a');
      expect(JSON.stringify(init0.headers)).not.toContain('sk-secret-official');
      expect(init0.redirect).toBe('error');
      expect(opts0).toEqual({ pinDestination: true, allowPrivateDestination: false });

      // Second call rotated to the official TypeSafe host with official key — NEVER sent to proxy-a!
      const [url1, init1] = outboundFetch.mock.calls[1] as [
        string,
        { headers: Record<string, string> },
      ];
      expect(url1).not.toContain('proxy-a.example.com');
      expect(url1).toMatch(/^https:\/\/.+\/v1\/systemone$/);
      expect(JSON.stringify(init1.headers)).toContain('sk-secret-official');

      // Audit record reflects the connection that actually served the request
      expect(messageRepo.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          status: 'success',
          tenant_provider_id: 'tp-official',
          provider_key_label: 'Official',
        }),
      );
    });
  });

  describe('global virtual models via VirtualModelService (task 181)', () => {
    it('overlays raw ADR 0019 link rows from global_virtual_models for listing and execution and respects disabled globals', async () => {
      outboundFetch.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'dec_global',
            model: 'jev-1.14.0',
            answers: { approve: { type: 'noul', noul: 0.91 } },
            usage: { prompt_tokens: 10, completion_tokens: 0 },
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );
      const repo = {
        find: jest.fn(async () => [
          Object.assign(new VirtualModel(), {
            id: 'link-1',
            tenant_id: 'tenant-1',
            agent_id: 'agent-1',
            global_id: 'global-1',
            name: 'global-guard',
            enabled: true,
            output_modality: 'text', // raw link row defaults to 'text' & null routes per ADR 0019
            override_route: null,
            fallback_routes: null,
            decision_emulation_enabled: false,
            decision_escalation_policy: null,
            sort_order: 0,
          }),
          Object.assign(new VirtualModel(), {
            id: 'link-2',
            tenant_id: 'tenant-1',
            agent_id: 'agent-1',
            global_id: 'global-2',
            name: 'disabled-global',
            enabled: true, // link enabled, backing global disabled
            output_modality: 'text',
            override_route: null,
            fallback_routes: null,
            decision_emulation_enabled: false,
            decision_escalation_policy: null,
            sort_order: 1,
          }),
        ]),
        manager: { query: jest.fn(async () => []) },
      };
      const globalRepo = {
        find: jest.fn(async () => [
          {
            id: 'global-1',
            name: 'global-guard',
            enabled: true,
            output_modality: 'decisions',
            override_route: { provider: 'typesafe', authType: 'api_key', model: 'jev-1.14.0' },
            fallback_routes: [],
            continue_on_default: false,
            response_mode: 'default',
            capability_mode: 'auto',
            effort_fit: 'down',
            decision_emulation_enabled: false,
            decision_escalation_policy: null,
          },
          {
            id: 'global-2',
            name: 'disabled-global',
            enabled: false,
            output_modality: 'decisions',
            override_route: { provider: 'typesafe', authType: 'api_key', model: 'jev-1.14.0' },
            fallback_routes: [],
            continue_on_default: false,
            response_mode: 'default',
            capability_mode: 'auto',
            effort_fit: 'down',
            decision_emulation_enabled: false,
            decision_escalation_policy: null,
          },
        ]),
      };
      const routingCache = {
        getVirtualModels: jest.fn(() => undefined),
        setVirtualModels: jest.fn(),
      };
      const realVmService = new VirtualModelService(
        repo as never,
        routingCache as never,
        undefined as never,
        undefined as never,
        undefined as never,
        globalRepo as never,
      );
      const service = new DecisionProxyService(
        {
          create: (x: unknown) => x,
          save: jest.fn(async (x: unknown) => x),
          update: jest.fn(),
        } as never,
        {
          create: (x: unknown) => x,
          save: jest.fn(async (x: unknown) => x),
          update: jest.fn(),
        } as never,
        realVmService,
        { findOne: jest.fn(async () => null) } as never,
        {
          getProviderKeys: jest.fn(async () => [
            { id: 'tp-1', label: 'Official', apiKey: 'sk-ts' },
          ]),
          hasActiveProvider: jest.fn(async () => false),
        } as never,
        { getModelsForAgent: jest.fn(async () => []) } as never,
        { getByModel: jest.fn(() => null) } as never,
        undefined,
      );

      const catalog = await service.listTypeSafeModels('tenant-1', 'agent-1');
      expect(catalog.models.map((m) => m.name)).toContain('global-guard');
      expect(catalog.models.map((m) => m.name)).not.toContain('disabled-global');

      const out = await service.execute(makeInput('global-guard'));
      expect(out.status).toBe(200);

      const disabledOut = await service.execute(makeInput('disabled-global'));
      expect(disabledOut.status).toBe(404);
    });
  });

  describe('egress scoping, cloud authorization and provider_proxy_failed (task 179)', () => {
    it('emits ProxyEgressService and LimitCheckService in NestJS DI metadata (never Object)', () => {
      const paramTypes = Reflect.getMetadata(
        'design:paramtypes',
        DecisionProxyService,
      ) as unknown[];
      expect(paramTypes).toContain(ProxyEgressService);
      expect(paramTypes).toContain(LimitCheckService);
    });

    it('runs outboundFetch inside connection OutboundScope, persists egress/egress_hops, and signs emulated requests', async () => {
      const proxyScope: OutboundScope = {
        tenantId: 'tenant-1',
        sourceType: 'connection',
        sourceId: 'tp-proxy',
        sourceLabel: 'bedrock',
        chain: [
          { kind: 'proxy', proxy: { id: 'px-1', name: 'EU-Corp', url: 'http://px:8080' } as never },
        ],
        hops: [],
      };
      const egress = {
        scopeForConnection: jest.fn(async () => proxyScope),
      };
      let observedScope: OutboundScope | null = null;
      outboundFetch.mockImplementationOnce(async () => {
        observedScope = currentOutboundScope();
        observedScope?.hops.push({
          kind: 'proxy',
          proxy_id: 'px-1',
          name: 'EU-Corp',
          position: 1,
          result: 'ok',
          ms: 12,
          tunnel_ms: 4,
          status: 200,
        });
        return new Response(
          JSON.stringify({
            id: 'chatcmpl_1',
            model: 'mistral.mistral-large',
            choices: [
              {
                message: {
                  content: JSON.stringify({ approve: 0.85 }),
                },
              },
            ],
            usage: { prompt_tokens: 15, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      });

      const { service, messageRepo } = makeService({
        virtualModels: [
          {
            id: 'vm-emu',
            name: 'emu-cloud',
            enabled: true,
            decision_emulation_enabled: true,
            override_route: {
              provider: 'bedrock',
              authType: 'api_key',
              model: 'mistral.mistral-large',
            },
            fallback_routes: [],
          },
        ],
        keys: [{ id: 'tp-proxy', label: 'Corp', apiKey: 'sk-corp', region: 'us-east-1' }],
        egress,
      });

      const out = await service.execute(makeInput('emu-cloud'));
      expect(out.status).toBe(200);
      expect(egress.scopeForConnection).toHaveBeenCalledWith(
        'tenant-1',
        'bedrock',
        'tp-proxy',
        'api_key',
      );
      expect(observedScope).not.toBeNull();
      expect(observedScope!.chain).toEqual(proxyScope.chain);
      expect(authorizeCloudRequest).toHaveBeenCalledWith(
        'sk-corp',
        expect.objectContaining({ method: 'POST', region: 'us-east-1' }),
      );
      expect(messageRepo.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          status: 'success',
          egress: { kind: 'proxy', proxy_id: 'px-1', name: 'EU-Corp' },
          egress_hops: [expect.objectContaining({ kind: 'proxy', proxy_id: 'px-1', result: 'ok' })],
        }),
      );
    });

    it('maps ProviderProxyFailedError to HTTP 502 with code provider_proxy_failed and records egress_hops', async () => {
      const egress = {
        scopeForConnection: jest.fn(async () => ({
          tenantId: 'tenant-1',
          sourceType: 'connection' as const,
          sourceId: 'tp-1',
          sourceLabel: 'typesafe',
          chain: [],
          hops: [],
        })),
      };
      outboundFetch.mockImplementationOnce(async () => {
        currentOutboundScope()?.hops.push({
          kind: 'proxy',
          proxy_id: 'px-down',
          name: 'Dead-Proxy',
          position: 1,
          result: 'refused',
          ms: 5,
          tunnel_ms: null,
          status: null,
        });
        throw new ProviderProxyFailedError('Proxy Dead-Proxy refused connection', []);
      });

      const { service, messageRepo } = makeService({
        virtualModels: [
          {
            id: 'vm-px-fail',
            name: 'ts-fail',
            enabled: true,
            override_route: { provider: 'typesafe', authType: 'api_key', model: 'jev-1.14.0' },
            fallback_routes: [],
          },
        ],
        keys: [{ id: 'tp-1', label: 'Official', apiKey: 'sk-ts' }],
        egress,
      });

      const out = await service.execute(makeInput('ts-fail'));
      expect(out.status).toBe(502);
      expect(out.body).toMatchObject({
        detail: { code: 'provider_proxy_failed' },
      });
      // OpenAI Decisions dialect also emits error.code and error.type === 'provider_proxy_failed'
      outboundFetch.mockRejectedValueOnce(new ProviderProxyFailedError('Proxy refused', []));
      const oaiInput = makeInput('ts-fail');
      oaiInput.ir.ingressDialect = 'openai_decisions';
      const oaiOut = await service.execute(oaiInput);
      expect(oaiOut.status).toBe(502);
      expect(oaiOut.body).toMatchObject({
        error: { code: 'provider_proxy_failed', type: 'provider_proxy_failed' },
      });
      expect(messageRepo.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          status: 'failed',
          error_http_status: 502,
          egress: { kind: 'proxy', proxy_id: 'px-down', name: 'Dead-Proxy' },
          egress_hops: [expect.objectContaining({ proxy_id: 'px-down', result: 'refused' })],
        }),
      );
    });
  });
});
