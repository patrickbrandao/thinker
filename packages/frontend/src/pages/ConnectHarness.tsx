import { useState } from 'react';
import { useSearchParams } from 'react-router';
import AuthLayout from '../layouts/AuthLayout.jsx';
import { AuthHeader } from '../components/auth-ui.jsx';
import Select from '../components/Select.js';
import { Button } from '../components/ui.jsx';
import { useResource } from '../lib/use-resource.js';
import { getAgents } from '../services/api.js';
import {
  authorizeHarnessLogin,
  decideDeviceLogin,
  describeDeviceLogin,
} from '../services/api/harness-login.js';
import { t } from '../i18n/index.js';

const CODE_RE = /^[A-Z]{4}-?[A-Z]{4}$/i;
/** Names of the clients that log in with a redirect (PKCE). */
const CLIENT_NAMES: Record<string, string> = { codex: 'Codex', claude_code: 'Claude Code' };

/** The harness listens on this machine; a code is sent nowhere else. */
function isLoopback(uri: string | null): boolean {
  try {
    const url = new URL(uri ?? '');
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

interface HarnessOption {
  agent_name: string;
  display_name?: string | null;
}

/**
 * Browser half of a harness login: a device code (Claude Code, Codex) or a
 * PKCE redirect (Codex). The person picks the harness the session belongs to.
 * The code is never submitted by itself: the click is the security boundary.
 */
export default function ConnectHarness() {
  const [params] = useSearchParams();
  const redirect = params.get('response_type') === 'code' ? params : null;
  const [typed, setTyped] = useState(params.get('user_code') ?? '');
  const [userCode, setUserCode] = useState('');
  const [client, setClient] = useState(
    redirect ? (CLIENT_NAMES[redirect.get('client_id') ?? ''] ?? '') : '',
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'approved' | 'denied' | null>(null);

  const harnesses = useResource(
    () => getAgents().then((res) => (res as { agents: HarnessOption[] }).agents),
    [],
  );
  const options = (harnesses.data ?? []).map((item) => ({
    value: item.agent_name,
    label: item.display_name || item.agent_name,
  }));
  const agent = picked ?? options[0]?.value ?? '';

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const findCode = () =>
    run(async () => {
      const found = await describeDeviceLogin(typed.trim());
      setUserCode(typed.trim());
      setClient(found.client);
    });

  const decide = (approve: boolean) =>
    run(async () => {
      if (redirect) {
        const redirectUri = redirect.get('redirect_uri') ?? '';
        const target = new URL(redirectUri);
        const state = redirect.get('state');
        if (state) target.searchParams.set('state', state);
        if (approve) {
          const { code } = await authorizeHarnessLogin({
            client_id: redirect.get('client_id') ?? '',
            agent,
            redirect_uri: redirectUri,
            code_challenge: redirect.get('code_challenge') ?? '',
          });
          target.searchParams.set('code', code);
        } else {
          target.searchParams.set('error', 'access_denied');
        }
        window.location.assign(target.toString());
      } else {
        await decideDeviceLogin({ user_code: userCode, approve, ...(approve ? { agent } : {}) });
      }
      setDone(approve ? 'approved' : 'denied');
    });

  const badRedirect =
    redirect &&
    (!client ||
      redirect.get('code_challenge_method') !== 'S256' ||
      !isLoopback(redirect.get('redirect_uri')));

  return (
    <AuthLayout>
      <title>{t('common.pageTitle', { page: t('auth.connect.pageTitle') })}</title>
      {badRedirect ? (
        <AuthHeader title={t('auth.cli.invalidTitle')} subtitle={t('auth.connect.invalid')} />
      ) : done ? (
        <AuthHeader
          title={t(done === 'approved' ? 'auth.cli.connected' : 'auth.connect.denied')}
          subtitle={t('auth.cli.closePage')}
        />
      ) : (
        <>
          <AuthHeader
            title={client ? t('auth.connect.title', { client }) : t('auth.connect.codeTitle')}
            subtitle={t(client ? 'auth.connect.grant' : 'auth.connect.codeHint')}
          />
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void (client ? decide(true) : findCode());
            }}
          >
            {error ? (
              <div className="form-error" role="alert">
                {error}
              </div>
            ) : null}
            {client ? (
              <>
                {userCode ? (
                  <p className="text-sm text-muted">
                    {t('auth.connect.checkCode')} <code>{userCode.toUpperCase()}</code>
                  </p>
                ) : null}
                <Select
                  label={t('auth.connect.harness')}
                  value={agent}
                  onChange={setPicked}
                  options={options}
                />
                <Button block type="submit" disabled={busy || !agent}>
                  {t('auth.cli.authorize')}
                </Button>
                <Button
                  block
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void decide(false)}
                >
                  {t('auth.connect.deny')}
                </Button>
              </>
            ) : (
              <>
                <input
                  className="field"
                  aria-label={t('auth.connect.code')}
                  value={typed}
                  autoFocus
                  onChange={(event) => setTyped(event.target.value)}
                />
                <Button block type="submit" disabled={busy || !CODE_RE.test(typed.trim())}>
                  {t('auth.connect.continue')}
                </Button>
              </>
            )}
          </form>
        </>
      )}
    </AuthLayout>
  );
}
