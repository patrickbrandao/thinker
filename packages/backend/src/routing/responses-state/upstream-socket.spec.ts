import type { AddressInfo } from 'node:net';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Json } from './responses-items';
import { UpstreamSocket } from './upstream-socket';

const item = (text: string): Json => ({
  type: 'message',
  role: 'user',
  content: [{ type: 'input_text', text }],
});
const init = { headers: { Authorization: 'Bearer k', 'Content-Type': 'application/json' } };

describe('UpstreamSocket', () => {
  let server: WebSocketServer;
  let upstream: UpstreamSocket;
  let connections = 0;
  let requests: Json[] = [];
  let answer: (socket: WebSocket, request: Json) => void;

  const output = { id: 'msg_1', status: 'completed', ...item('ok'), role: 'assistant' };
  const complete = (socket: WebSocket, id: string) => {
    const response = { id, status: 'completed', output: [output] };
    socket.send(JSON.stringify({ type: 'response.created', response: { id } }));
    socket.send(JSON.stringify({ type: 'response.completed', response }));
  };

  beforeEach(async () => {
    connections = 0;
    requests = [];
    answer = (socket) => complete(socket, `resp_${requests.length}`);
    server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    server.on('connection', (socket) => {
      connections += 1;
      socket.on('message', (data) => {
        const request = JSON.parse(String(data)) as Json;
        requests.push(request);
        answer(socket, request);
      });
    });
    await new Promise((resolve) => server.once('listening', resolve));
    upstream = new UpstreamSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });
  afterEach(() => {
    upstream.close();
    for (const client of server.clients) client.terminate();
    server.close();
  });

  const replayed = () => {
    const { id: _id, status: _status, ...rest } = output;
    return rest;
  };

  it('answers as SSE and sends only new items on the next turn', async () => {
    const first = await upstream.request(init, { model: 'm', stream: true, input: [item('a')] });
    expect(await first!.text()).toContain('event: response.completed');
    const input = [item('a'), replayed(), item('b')];
    await (await upstream.request(init, { model: 'm', stream: true, input }))!.text();

    expect(connections).toBe(1);
    expect(requests[0]).toEqual({ type: 'response.create', model: 'm', input: [item('a')] });
    expect(requests[1]).toMatchObject({ previous_response_id: 'resp_1', input: [item('b')] });
  });

  it('sends everything when the history differs or the provider forgot it', async () => {
    await (await upstream.request(init, { stream: true, input: [item('a')] }))!.text();
    await (await upstream.request(init, { stream: true, input: [item('z'), item('b')] }))!.text();
    expect(requests[1]).not.toHaveProperty('previous_response_id');

    answer = (socket, request) =>
      request.previous_response_id
        ? socket.send(
            JSON.stringify({
              type: 'error',
              status: 400,
              error: { code: 'previous_response_not_found' },
            }),
          )
        : complete(socket, 'resp_x');
    const input = [item('z'), item('b'), replayed(), item('c')];
    const res = await upstream.request(init, { stream: true, input });
    expect(res!.status).toBe(200);
    await res!.text();
    expect(requests).toHaveLength(4);
    expect((requests[3].input as Json[]).length).toBe(4);
  });

  it('reports a refusal as an HTTP error', async () => {
    answer = (socket) =>
      socket.send(JSON.stringify({ type: 'error', status: 429, error: { message: 'slow down' } }));
    const res = await upstream.request(init, { stream: true, input: [item('a')] });
    expect(res!.status).toBe(429);
    expect(await res!.json()).toEqual({ error: { message: 'slow down' } });
  });

  it('leaves the turn to HTTP when the socket dies before answering', async () => {
    answer = (socket) => socket.terminate();
    expect(await upstream.request(init, { stream: true, input: [item('a')] })).toBeNull();
    const dead = new UpstreamSocket('ws://127.0.0.1:1');
    expect(await dead.request(init, { stream: true, input: [] })).toBeNull();
  });

  it('stops with the caller', async () => {
    const abort = new AbortController();
    answer = () => abort.abort(new Error('gone'));
    await expect(
      upstream.request({ ...init, signal: abort.signal }, { stream: true, input: [item('a')] }),
    ).rejects.toThrow('gone');
  });
});
