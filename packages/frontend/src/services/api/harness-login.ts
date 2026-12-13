import { fetchJson, fetchMutate } from './core.js';

const send = <T>(path: string, body: unknown) =>
  fetchMutate<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export function describeDeviceLogin(userCode: string) {
  return fetchJson<{ client: string }>('/harness-login/device', { user_code: userCode });
}

export function decideDeviceLogin(body: { user_code: string; agent?: string; approve: boolean }) {
  return send<{ client: string }>('/harness-login/device', body);
}

export function authorizeHarnessLogin(body: {
  client_id: string;
  agent: string;
  redirect_uri: string;
  code_challenge: string;
}) {
  return send<{ code: string }>('/harness-login/authorize', body);
}
