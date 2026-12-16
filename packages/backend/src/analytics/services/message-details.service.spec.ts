const ORIGINAL_ENCRYPTION_KEY = process.env['THINKER_ENCRYPTION_KEY'];
process.env['THINKER_ENCRYPTION_KEY'] ??= 'test-recording-secret-at-least-32-characters';
afterAll(() => {
  if (ORIGINAL_ENCRYPTION_KEY === undefined) delete process.env['THINKER_ENCRYPTION_KEY'];
  else process.env['THINKER_ENCRYPTION_KEY'] = ORIGINAL_ENCRYPTION_KEY;
});

import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { MessageDetailsService } from './message-details.service';
import { AgentMessage } from '../../entities/agent-message.entity';

function mockQb(result: unknown = null) {
  const qb: Record<string, jest.Mock> = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(result),
    getMany: jest.fn().mockResolvedValue(result ?? []),
  };
  return qb;
}

describe('MessageDetailsService', () => {
  let service: MessageDetailsService;
  let msgQb: ReturnType<typeof mockQb>;

  const baseMessage = {
    id: 'msg-1',
    tenant_id: 't1',
    agent_id: 'a1',
    trace_id: 'trace-abc',
    timestamp: '2026-02-16 10:00:00',
    agent_name: 'my-agent',
    model: 'gpt-4o',
    status: 'ok',
    error_message: null,
    error_http_status: null,
    error_origin: null,
    error_class: null,
    superseded: false,
    description: 'test desc',
    service_type: 'agent',
    input_tokens: 100,
    output_tokens: 50,
    cache_read_tokens: 10,
    cache_creation_tokens: 5,
    cost_usd: 0.05,
    duration_ms: 1200,
    routing_tier: 'standard',
    routing_reason: null,
    auth_type: 'api_key',
    provider_key_label: null,
    skill_name: null,
    fallback_from_model: null,
    fallback_index: null,
    session_key: 'sess-001',
    feedback_rating: null,
    feedback_tags: null,
    feedback_details: null,
    request_headers: null,
    request_params: null,
    caller_attribution: null,
  };

  beforeEach(async () => {
    msgQb = mockQb(baseMessage);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MessageDetailsService,
        {
          provide: getRepositoryToken(AgentMessage),
          useValue: { createQueryBuilder: jest.fn().mockReturnValue(msgQb) },
        },
      ],
    }).compile();

    service = module.get<MessageDetailsService>(MessageDetailsService);
  });

  it('returns the message row', async () => {
    const result = await service.getDetails('msg-1', 'u1');

    expect(result.message.id).toBe('msg-1');
    expect(result.message.model).toBe('gpt-4o');
    expect(result.message.status).toBe('ok');
  });

  it('throws NotFoundException when message not found', async () => {
    msgQb.getOne.mockResolvedValue(null);
    await expect(service.getDetails('not-found', 'u1')).rejects.toThrow(NotFoundException);
  });

  it('filters by tenantId when tenant exists', async () => {
    await service.getDetails('msg-1', 'tenant-123');
    expect(msgQb.andWhere).toHaveBeenCalledWith('m.tenant_id = :tenantId', {
      tenantId: 'tenant-123',
    });
  });

  it('throws NotFoundException when tenant is null (no tenant scope)', async () => {
    await expect(service.getDetails('msg-1', null)).rejects.toThrow(NotFoundException);
    expect(msgQb.andWhere).not.toHaveBeenCalled();
  });

  it('maps all message fields correctly', async () => {
    const result = await service.getDetails('msg-1', 'u1');

    expect(result.message).toEqual({
      id: 'msg-1',
      timestamp: '2026-02-16 10:00:00',
      agent_name: 'my-agent',
      model: 'gpt-4o',
      status: 'ok',
      error_message: null,
      error_http_status: null,
      error_origin: null,
      error_class: null,
      superseded: false,
      description: 'test desc',
      service_type: 'agent',
      input_tokens: 100,
      output_tokens: 50,
      cache_read_tokens: 10,
      cache_creation_tokens: 5,
      cost_usd: 0.05,
      cost_estimated: false,
      duration_ms: 1200,
      ttft_ms: null,
      tokens_per_second: null,
      trace_id: 'trace-abc',
      routing_tier: 'standard',
      routing_reason: null,
      auth_type: 'api_key',
      provider_key_label: null,
      tenant_provider_id: null,
      served_provider: null,
      upstream_generation_id: null,
      served_model: null,
      skill_name: null,
      fallback_from_model: null,
      fallback_index: null,
      session_key: 'sess-001',
      session_id: null,
      parent_session_id: null,
      feedback_rating: null,
      feedback_tags: null,
      feedback_details: null,
      request_headers: null,
      request_params: null,
      caller_attribution: null,
      timeline: null,
      virtual_model_id: null,
      virtual_model_name: null,
    });
  });

  it('does not expose a request-level recording or restore legacy trace payloads', async () => {
    const result = (await service.getDetails('msg-1', 'u1')) as unknown as Record<string, unknown>;

    expect(Object.keys(result)).toEqual(['message']);
    expect(result['recording']).toBeUndefined();
    expect(result['llm_calls']).toBeUndefined();
    expect(result['tool_executions']).toBeUndefined();
    expect(result['agent_logs']).toBeUndefined();
    expect((result['message'] as Record<string, unknown>)['recorded']).toBeUndefined();
  });

  it('returns caller_attribution when stored on the message', async () => {
    const attribution = { sdk: 'openai-js', appName: 'OpenClaw', appUrl: 'https://openclaw.dev' };
    msgQb.getOne.mockResolvedValue({ ...baseMessage, caller_attribution: attribution });
    const result = await service.getDetails('msg-1', 'u1');
    expect(result.message.caller_attribution).toEqual(attribution);
  });

  it('returns request_headers when stored on the message', async () => {
    const headers = { 'user-agent': 'curl/8.14.1', 'x-custom-foo': 'bar' };
    msgQb.getOne.mockResolvedValue({ ...baseMessage, request_headers: headers });
    const result = await service.getDetails('msg-1', 'u1', { includeHeaders: true });
    expect(result.message.request_headers).toEqual(headers);
  });

  it('leaves request_headers out unless includeHeaders is set', async () => {
    msgQb.getOne.mockResolvedValue({ ...baseMessage, request_headers: { 'x-a': '1' } });
    const result = await service.getDetails('msg-1', 'u1');
    expect(result.message.request_headers).toBeNull();
  });

  it('returns request_params when stored on the message', async () => {
    const params = { thinking: { type: 'disabled' } };
    msgQb.getOne.mockResolvedValue({ ...baseMessage, request_params: params });
    const result = await service.getDetails('msg-1', 'u1');
    expect(result.message.request_params).toEqual(params);
  });

  it('round-trips arbitrary multi-key request_params shapes (forward-compat)', async () => {
    const future = {
      thinking: { type: 'enabled' },
      reasoning_effort: 'high',
      custom_safety: { mode: 'permissive', threshold: 0.8 },
    };
    msgQb.getOne.mockResolvedValue({ ...baseMessage, request_params: future });
    const result = await service.getDetails('msg-1', 'u1');
    expect(result.message.request_params).toEqual(future);
  });

  it('splits feedback_tags into an array when present', async () => {
    const msgWithFeedback = {
      ...baseMessage,
      feedback_rating: 'dislike',
      feedback_tags: 'Too slow,Buggy',
      feedback_details: 'Response was slow',
    };
    msgQb.getOne.mockResolvedValue(msgWithFeedback);

    const result = await service.getDetails('msg-1', 'u1');

    expect(result.message.feedback_rating).toBe('dislike');
    expect(result.message.feedback_tags).toEqual(['Too slow', 'Buggy']);
    expect(result.message.feedback_details).toBe('Response was slow');
  });

  it('returns error message details for failed messages', async () => {
    const errorMsg = {
      ...baseMessage,
      status: 'error',
      error_message: '401 Unauthorized: invalid API key',
      error_http_status: 401,
      error_origin: 'provider',
      error_class: 'auth',
      superseded: false,
    };
    msgQb.getOne.mockResolvedValue(errorMsg);

    const result = await service.getDetails('msg-1', 'u1');

    expect(result.message.status).toBe('error');
    expect(result.message.error_message).toBe('401 Unauthorized: invalid API key');
    expect(result.message.error_http_status).toBe(401);
    expect(result.message.error_origin).toBe('provider');
    expect(result.message.error_class).toBe('auth');
    expect(result.message.superseded).toBe(false);
  });

  it('surfaces the origin/class/superseded axes for a Thinker config error', async () => {
    msgQb.getOne.mockResolvedValue({
      ...baseMessage,
      status: 'error',
      error_message: 'Provider API key missing',
      routing_reason: 'no_provider_key',
      error_origin: 'config',
      error_class: 'no_provider_key',
      superseded: false,
    });

    const result = await service.getDetails('msg-1', 'u1');

    expect(result.message.error_origin).toBe('config');
    expect(result.message.error_class).toBe('no_provider_key');
    expect(result.message.superseded).toBe(false);
  });

  it('rolls up all provider attempts into a request detail', async () => {
    const requestRow = {
      id: 'request-1',
      tenant_id: 't1',
      timestamp: '2026-07-14T10:00:00Z',
      agent_name: 'my-agent',
      requested_model: 'requested-model',
      status: 'ok',
      error_message: null,
      error_code: null,
      error_http_status: null,
      error_origin: null,
      error_class: null,
      duration_ms: 900,
      trace_id: 'trace-request',
      session_key: 'session-request',
      feedback_rating: 'like',
      feedback_tags: 'Accurate,Fast',
      feedback_details: 'good',
      request_headers: { 'x-test': 'yes' },
      request_params: { temperature: 0.2 },
      caller_attribution: { sdk: 'openai-js' },
    };
    const attempts = [
      {
        ...baseMessage,
        id: 'attempt-1',
        status: 'error',
        provider: 'openai',
        input_tokens: 10,
        output_tokens: 5,
        cache_read_tokens: 1,
        cache_creation_tokens: 2,
        cost_usd: null,
        duration_ms: null,
      },
      {
        ...baseMessage,
        id: 'attempt-2',
        recording_key: 'request-recordings/v1/attempt-2.json.gz',
        status: 'ok',
        provider: 'anthropic',
        model: 'claude',
        input_tokens: 20,
        output_tokens: 8,
        cache_read_tokens: 3,
        cache_creation_tokens: 4,
        cost_usd: 0.12,
        duration_ms: 400,
        fallback_from_model: 'gpt-4o',
        fallback_index: 0,
        request_headers: { 'user-agent': 'test-agent' },
        request_params: { temperature: 0.2 },
      },
    ];
    const storedPayload = {
      version: 1,
      wire_format: 'anthropic_messages',
      request_body: { messages: [{ role: 'user', content: 'hello' }] },
      response_body: { type: 'json', body: { choices: [] } },
    };
    const recordingStorage = {
      loadRecording: jest.fn().mockResolvedValue(storedPayload),
    };
    const requestAware = new MessageDetailsService(
      { find: jest.fn().mockResolvedValue(attempts) } as never,
      { findOne: jest.fn().mockResolvedValue(requestRow) } as never,
      recordingStorage as never,
    );

    const result = await requestAware.getDetails('request-1', 't1', { includeHeaders: true });

    expect(result.message).toEqual(
      expect.objectContaining({
        id: 'request-1',
        model: 'claude',
        input_tokens: 30,
        output_tokens: 13,
        cache_read_tokens: 4,
        cache_creation_tokens: 6,
        cost_usd: 0.12,
        duration_ms: 400,
        trace_id: 'trace-request',
        session_key: 'session-request',
        feedback_tags: ['Accurate', 'Fast'],
      }),
    );
    expect(result.message.attempts).toEqual([
      expect.objectContaining({ id: 'attempt-1', provider: 'openai' }),
      expect.objectContaining({ id: 'attempt-2', provider: 'anthropic' }),
    ]);
    expect(recordingStorage.loadRecording).toHaveBeenCalledWith(
      'request-recordings/v1/attempt-2.json.gz',
    );
    expect(result.message.attempts![1]!.recording).toEqual({
      request_body: storedPayload.request_body,
      response_body: storedPayload.response_body,
      wire_format: 'anthropic_messages',
    });
    // The drawer tells each attempt's full story — the projection must carry
    // the error, fallback, token and headers/params surface.
    expect(result.message.attempts![0]).toEqual(
      expect.objectContaining({
        status: 'error',
        input_tokens: 10,
        output_tokens: 5,
        error_message: null,
      }),
    );
    expect(result.message.attempts![1]).toEqual(
      expect.objectContaining({
        fallback_from_model: 'gpt-4o',
        fallback_index: 0,
        input_tokens: 20,
        output_tokens: 8,
        request_headers: { 'user-agent': 'test-agent' },
        request_params: { temperature: 0.2 },
      }),
    );
  });

  it('keeps request details available when the recording object cannot be loaded', async () => {
    const requestAware = new MessageDetailsService(
      {
        find: jest.fn().mockResolvedValue([
          {
            ...baseMessage,
            recording_key: 'request-recordings/v1/msg-1.json.gz',
          },
        ]),
      } as never,
      {
        findOne: jest.fn().mockResolvedValue({
          id: 'request-1',
          tenant_id: 't1',
          timestamp: baseMessage.timestamp,
          status: 'ok',
        }),
      } as never,
      { get: jest.fn().mockRejectedValue(new Error('bucket offline')) } as never,
    );

    const result = await requestAware.getDetails('request-1', 't1', { includeHeaders: true });

    expect(result.message.id).toBe('request-1');
    expect(result.message.attempts![0]!.recording).toBeNull();
  });

  it('follows a linked attempt to its request after the online backfill', async () => {
    const linkedAttempt = {
      ...baseMessage,
      id: 'attempt-1',
      request_id: 'request-1',
    };
    const attempts = [linkedAttempt, { ...baseMessage, id: 'attempt-2', request_id: 'request-1' }];
    const request = {
      id: 'request-1',
      tenant_id: 't1',
      timestamp: baseMessage.timestamp,
      agent_name: baseMessage.agent_name,
      requested_model: baseMessage.model,
      status: 'success',
      duration_ms: baseMessage.duration_ms,
    };
    const requestRepo = {
      findOne: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(request),
    };
    const messageRepo = {
      createQueryBuilder: jest.fn(() => mockQb(linkedAttempt)),
      find: jest.fn().mockResolvedValue(attempts),
    };
    const requestAware = new MessageDetailsService(messageRepo as never, requestRepo as never);

    const result = await requestAware.getDetails('attempt-1', 't1');

    expect(requestRepo.findOne).toHaveBeenNthCalledWith(2, {
      where: { id: 'request-1', tenant_id: 't1' },
    });
    expect(result.message.id).toBe('request-1');
    expect(result.message.attempts?.map((attempt) => attempt.id)).toEqual([
      'attempt-1',
      'attempt-2',
    ]);
  });

  it('returns a zero-attempt request with request-level fallbacks', async () => {
    const requestAware = new MessageDetailsService(
      { find: jest.fn().mockResolvedValue([]) } as never,
      {
        findOne: jest.fn().mockResolvedValue({
          id: 'request-zero',
          tenant_id: 't1',
          timestamp: '2026-07-14T10:00:00Z',
          agent_name: null,
          requested_model: 'gpt-4o',
          status: 'error',
          error_message: 'No provider',
          error_code: 'THK001',
          error_http_status: 400,
          error_origin: 'config',
          error_class: 'no_provider',
          duration_ms: 15,
          trace_id: null,
          session_key: null,
          feedback_rating: null,
          feedback_tags: null,
          feedback_details: null,
          request_headers: null,
          request_params: null,
          caller_attribution: null,
        }),
      } as never,
    );

    const result = await requestAware.getDetails('request-zero', 't1');

    expect(result.message).toEqual(
      expect.objectContaining({
        id: 'request-zero',
        model: 'gpt-4o',
        status: 'error',
        error_code: 'THK001',
        input_tokens: 0,
        output_tokens: 0,
        cost_usd: 0,
        duration_ms: 15,
        attempts: [],
      }),
    );
  });

  it('strips network origin and userAgent from caller_attribution when includeHeaders is false', async () => {
    const fullAttribution = {
      sdk: 'openai-node',
      sdkVersion: '4.0.0',
      appName: 'my-app',
      clientIp: '203.0.113.7',
      clientIpSource: 'x-forwarded-for' as const,
      peerIp: '172.30.0.2',
      peerPort: 54321,
      userAgent: 'OpenAI/JS 4.0.0',
    };
    const requestAware = new MessageDetailsService(
      { find: jest.fn().mockResolvedValue([]) } as never,
      {
        findOne: jest.fn().mockResolvedValue({
          id: 'req-attr',
          tenant_id: 't1',
          timestamp: '2026-07-14T10:00:00Z',
          agent_name: 'agent-1',
          requested_model: 'gpt-4o',
          status: 'ok',
          duration_ms: 10,
          caller_attribution: fullAttribution,
        }),
      } as never,
    );

    const forMember = await requestAware.getDetails('req-attr', 't1', { includeHeaders: false });
    expect(forMember.message.caller_attribution).toEqual({
      sdk: 'openai-node',
      sdkVersion: '4.0.0',
      appName: 'my-app',
    });

    const forAdmin = await requestAware.getDetails('req-attr', 't1', { includeHeaders: true });
    expect(forAdmin.message.caller_attribution).toEqual(fullAttribution);
  });

  it('returns null caller_attribution for non-admins when only network fields were recorded', async () => {
    const requestAware = new MessageDetailsService(
      { find: jest.fn().mockResolvedValue([]) } as never,
      {
        findOne: jest.fn().mockResolvedValue({
          id: 'req-ip-only',
          tenant_id: 't1',
          timestamp: '2026-07-14T10:00:00Z',
          agent_name: 'agent-1',
          requested_model: 'gpt-4o',
          status: 'ok',
          duration_ms: 10,
          caller_attribution: {
            clientIp: '203.0.113.7',
            peerIp: '10.0.0.2',
            peerPort: 443,
            userAgent: 'curl/8.0',
          },
        }),
      } as never,
    );

    const forViewer = await requestAware.getDetails('req-ip-only', 't1', { includeHeaders: false });
    expect(forViewer.message.caller_attribution).toBeNull();
  });
});
