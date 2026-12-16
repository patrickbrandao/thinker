import type { DataSource } from 'typeorm';
import type { RequestRecordingStorageService } from '../common/services/request-recording-storage.service';
import type { StoredAttemptRecording } from '../routing/proxy/attempt-recording.types';
import { LiveSessionHubService } from './live-session-hub.service';
import { LiveSessionHistoryService } from './live-session-history.service';

describe('LiveSessionHistoryService', () => {
  let hub: LiveSessionHubService;

  beforeEach(() => {
    hub = new LiveSessionHubService();
  });

  afterEach(() => {
    hub.onModuleDestroy();
  });

  it('pins synthesis across paginated /events calls even when request status changes between pages', async () => {
    let requestStatus = 'streaming';
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM requests')) {
        return [
          {
            id: 'req-1',
            timestamp: new Date('2026-01-01T00:00:00Z'),
            status: requestStatus,
            agent_name: 'demo',
            timeline: { events: [{ type: 'received', at: 1000 }] },
            request_headers: null,
          },
          {
            id: 'req-2',
            timestamp: new Date('2026-01-01T00:00:01Z'),
            status: 'ok',
            agent_name: 'demo',
            timeline: { events: [{ type: 'received', at: 2000 }] },
            request_headers: null,
          },
        ];
      }
      if (sql.includes('FROM agent_messages')) {
        return [
          {
            id: 'msg-1',
            request_id: 'req-1',
            attempt_number: 1,
            timestamp: new Date('2026-01-01T00:00:00Z'),
            duration_ms: 100,
            status: requestStatus,
            model: 'claude-3',
            provider: 'anthropic',
            routing_tier: null,
            virtual_model_name: null,
            error_message: null,
            error_http_status: null,
            error_class: null,
            input_tokens: 10,
            output_tokens: 5,
            cache_read_tokens: 0,
            cache_creation_tokens: 0,
            cost_usd: 0.01,
            recording_key: 'rec-1',
          },
          {
            id: 'msg-2',
            request_id: 'req-2',
            attempt_number: 1,
            timestamp: new Date('2026-01-01T00:00:01Z'),
            duration_ms: 100,
            status: 'ok',
            model: 'claude-3',
            provider: 'anthropic',
            routing_tier: null,
            virtual_model_name: null,
            error_message: null,
            error_http_status: null,
            error_class: null,
            input_tokens: 10,
            output_tokens: 5,
            cache_read_tokens: 0,
            cache_creation_tokens: 0,
            cost_usd: 0.01,
            recording_key: 'rec-2',
          },
        ];
      }
      if (sql.includes('FROM custom_providers')) return [];
      return [];
    });

    const recordingFor = (key: string): StoredAttemptRecording => ({
      version: 1,
      wire_format: 'openai_chat_completions',
      request_body: { messages: [{ role: 'user', content: `hi-${key}` }] },
      response_body: {
        type: 'json',
        body: { choices: [{ message: { role: 'assistant', content: 'ok' } }] },
      },
    });
    const loadRecording = jest.fn(async (key: string) => recordingFor(key));
    const storage = {
      backend: 'postgres',
      loadRecording,
    } as unknown as RequestRecordingStorageService;

    const svc = new LiveSessionHistoryService({ query } as unknown as DataSource, hub, storage);
    const access = { bodies: false, headers: false };

    const page1 = await svc.events('t1', 's1', access, { after: 0, until: null, limit: 2 });
    expect(page1.snapshot).toBeTruthy();
    expect(page1.next_after).not.toBeNull();
    // Each recording was read once during initial synthesis.
    expect(loadRecording).toHaveBeenCalledTimes(2);

    // Mutate request status between page 1 and page 2 (simulating an active session).
    requestStatus = 'ok';
    const page2 = await svc.events('t1', 's1', access, {
      after: page1.next_after!,
      until: null,
      limit: 100,
      snapshot: page1.snapshot,
    });
    expect(page2.snapshot).toBe(page1.snapshot);
    expect(page2.events.length).toBeGreaterThan(0);
    // Pinned snapshot avoided re-querying DB and re-reading recordings!
    expect(loadRecording).toHaveBeenCalledTimes(2);
  });

  it('stops loading attempt bodies once PAGE_BODY_BUDGET (8 MB) is exhausted', async () => {
    // 15 attempts with ~900 KB bodies each (> 13 MB total > 8 MB budget, each < 1 MB LIVE_MAX_BODY_BYTES).
    const count = 15;
    const reqRows = Array.from({ length: count }, (_, i) => ({
      id: `req-${i}`,
      timestamp: new Date(1_700_000_000_000 + i * 1000),
      status: 'ok',
      agent_name: 'demo',
      timeline: { events: [{ type: 'received', at: 1_700_000_000_000 + i * 1000 }] },
      request_headers: null,
    }));
    const msgRows = Array.from({ length: count }, (_, i) => ({
      id: `msg-${i}`,
      request_id: `req-${i}`,
      attempt_number: 1,
      timestamp: new Date(1_700_000_000_000 + i * 1000),
      duration_ms: 50,
      status: 'ok',
      model: 'claude-3',
      provider: 'anthropic',
      routing_tier: null,
      virtual_model_name: null,
      error_message: null,
      error_http_status: null,
      error_class: null,
      input_tokens: 1,
      output_tokens: 1,
      cache_read_tokens: 0,
      cache_creation_tokens: 0,
      cost_usd: 0,
      recording_key: `rec-${i}`,
    }));
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM requests')) return reqRows;
      if (sql.includes('FROM agent_messages')) return msgRows;
      return [];
    });

    const bigPayload = 'a'.repeat(900_000);
    const loadRecording = jest.fn(async (): Promise<StoredAttemptRecording> => ({
      version: 1,
      wire_format: 'openai_chat_completions',
      request_body: { messages: [{ role: 'user', content: 'hi' }], pad: bigPayload },
      response_body: {
        type: 'json',
        body: { choices: [{ message: { role: 'assistant', content: 'ok' } }] },
      },
    }));
    const storage = {
      backend: 'postgres',
      loadRecording,
    } as unknown as RequestRecordingStorageService;

    const svc = new LiveSessionHistoryService({ query } as unknown as DataSource, hub, storage);
    // Warm synthesis once with bodies=false so subsequent loadRecording calls come strictly from withBodies.
    const warmup = await svc.events(
      't1',
      's1',
      { bodies: false, headers: false },
      { after: 0, until: null, limit: 1 },
    );
    loadRecording.mockClear();

    const page = await svc.events(
      't1',
      's1',
      { bodies: true, headers: false },
      { after: 0, until: null, limit: 1000, snapshot: warmup.snapshot },
    );
    const started = page.events.filter((e) => e.type === 'request.started');
    expect(started).toHaveLength(count);
    // 8 MB / ~900 KB = 9 bodies fit; the 10th hits the budget and stops loading further recordings.
    expect(loadRecording.mock.calls.length).toBeLessThanOrEqual(10);
    expect(loadRecording.mock.calls.length).toBeLessThan(count);
    // Remaining request.started events carry the omitted marker instead of a full body.
    const omitted = started.filter(
      (e) =>
        typeof e.data.body === 'object' &&
        e.data.body !== null &&
        '_thinker' in (e.data.body as Record<string, unknown>),
    );
    expect(omitted.length).toBeGreaterThanOrEqual(5);
  });
});
