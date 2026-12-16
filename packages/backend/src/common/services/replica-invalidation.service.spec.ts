import {
  INVALIDATION_CHANNEL,
  ReplicaInvalidationService,
  type InvalidationMessage,
} from './replica-invalidation.service';

describe('ReplicaInvalidationService', () => {
  it('publishes pg_notify with an origin tag and ignores its own echo', () => {
    const query = jest.fn().mockResolvedValue([]);
    const bus = new ReplicaInvalidationService({ isInitialized: true, query } as never);
    const received: InvalidationMessage[] = [];
    bus.subscribe((msg) => received.push(msg));

    bus.publish({ kind: 'routing_agent', agentId: 'a-1' });

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith('SELECT pg_notify($1, $2)', [
      INVALIDATION_CHANNEL,
      expect.any(String),
    ]);
    const rawPayload = query.mock.calls[0]![1][1] as string;
    // Feeding the replica's own payload back must be ignored (no echo loop).
    bus.handlePayload(rawPayload);
    expect(received).toEqual([]);
  });

  it('dispatches notifications from peer replicas and ignores malformed payloads', () => {
    const bus = new ReplicaInvalidationService();
    const received: InvalidationMessage[] = [];
    const unsub = bus.subscribe((msg) => received.push(msg));

    bus.handlePayload('{not json');
    bus.handlePayload(
      JSON.stringify({ origin: 'peer-replica', kind: 'routing_tenant', tenantId: 't-1' }),
    );
    bus.handlePayload(JSON.stringify({ origin: 'peer-replica', kind: 'agent_keys' }));

    expect(received).toEqual([{ kind: 'routing_tenant', tenantId: 't-1' }, { kind: 'agent_keys' }]);

    unsub();
    bus.handlePayload(
      JSON.stringify({ origin: 'peer-replica', kind: 'routing_agent', agentId: 'a-2' }),
    );
    expect(received).toHaveLength(2);
  });
});
