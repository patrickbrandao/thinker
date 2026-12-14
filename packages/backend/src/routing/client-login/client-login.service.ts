import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThan, type Repository } from 'typeorm';
import { getDashboardBaseUrl } from '../../common/utils/dashboard-url';
import { Agent } from '../../entities/agent.entity';
import { HarnessLogin } from '../../entities/harness-login.entity';
import { ApiKeyGeneratorService, LOGIN_KEY_PREFIX } from '../../otlp/services/api-key.service';

export const LOGIN_CLIENTS = { claude_code: 'Claude Code', codex: 'Codex' } as const;
export type LoginClient = keyof typeof LOGIN_CLIENTS;

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const LOGIN_TTL_MS = 10 * 60_000;
const POLL_INTERVAL_S = 5;
/** Life of a key a login hands over; after it the harness logs in again. */
const KEY_TTL_DAYS = 90;
/** RFC 8628 6.1: no vowels, so no words, and no look-alikes. */
const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';

/** An answer of the token endpoint that is not a key (RFC 6749 5.2). */
export class LoginError extends Error {
  constructor(
    readonly code: string,
    description?: string,
  ) {
    super(description ?? code);
  }
}

export interface LoginToken {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

const isClient = (value: unknown): value is LoginClient =>
  typeof value === 'string' && Object.hasOwn(LOGIN_CLIENTS, value);

const normalizeUserCode = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .replace(/^(.{4})(.{4})$/, '$1-$2');

/** Native apps get their code on a loopback listener, nowhere else (RFC 8252). */
function isLoopbackRedirect(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.hash
    );
  } catch {
    return false;
  }
}

/**
 * Authorization server of the harnesses: Claude Code signs in with a device
 * code, Codex (`gateway_oauth`) with a device code or PKCE. A person picks the
 * harness on the dashboard page `/connect`, and the token is an ordinary extra
 * key of that harness, so the proxy, its limits and the key list need nothing
 * new. There is no refresh token: revoking the key ends the session.
 */
@Injectable()
export class ClientLoginService {
  constructor(
    @InjectRepository(HarnessLogin) private readonly logins: Repository<HarnessLogin>,
    @InjectRepository(Agent) private readonly agents: Repository<Agent>,
    private readonly keys: ApiKeyGeneratorService,
  ) {}

  /** `POST /connect/oauth/device_authorization`. */
  async startDevice(client: unknown): Promise<Record<string, string | number>> {
    if (!isClient(client)) throw new LoginError('invalid_client', 'Unknown client_id');
    await this.logins.delete({ expires_at: LessThan(new Date()) });
    const deviceCode = randomBytes(32).toString('base64url');
    const letters = Array.from(
      { length: 8 },
      () => USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)],
    ).join('');
    const userCode = normalizeUserCode(letters);
    await this.logins.insert({
      id: randomUUID(),
      client,
      status: 'pending',
      code_hash: sha256(deviceCode),
      user_code: userCode,
      expires_at: new Date(Date.now() + LOGIN_TTL_MS),
    });
    const page = `${getDashboardBaseUrl()}/connect`;
    return {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: page,
      verification_uri_complete: `${page}?user_code=${userCode}`,
      expires_in: LOGIN_TTL_MS / 1000,
      interval: POLL_INTERVAL_S,
    };
  }

  /** What the page shows before the person decides. */
  async describeDevice(userCode: string): Promise<{ client: string }> {
    return { client: LOGIN_CLIENTS[(await this.pending(userCode)).client as LoginClient] };
  }

  async decideDevice(
    owner: { tenantId: string; userId: string },
    input: { user_code: string; agent?: string; approve: boolean },
  ): Promise<{ client: string }> {
    const login = await this.pending(input.user_code);
    const decision = input.approve
      ? {
          status: 'approved' as const,
          agent_id: await this.agentId(owner.tenantId, input.agent),
          approved_by: owner.userId,
        }
      : { status: 'denied' as const };
    const updated = await this.logins.update({ id: login.id, status: 'pending' }, decision);
    if (!updated.affected) throw new NotFoundException('This code was already used');
    return { client: LOGIN_CLIENTS[login.client as LoginClient] };
  }

  /** The PKCE half: where to send the browser once the person approved. */
  async authorize(
    owner: { tenantId: string; userId: string },
    input: { client_id: string; agent: string; redirect_uri: string; code_challenge: string },
  ): Promise<{ code: string }> {
    if (!isClient(input.client_id)) throw new BadRequestException('Unknown client_id');
    if (!isLoopbackRedirect(input.redirect_uri)) {
      throw new BadRequestException('redirect_uri must be an http address on this machine');
    }
    await this.logins.delete({ expires_at: LessThan(new Date()) });
    const code = randomBytes(32).toString('base64url');
    await this.logins.insert({
      id: randomUUID(),
      client: input.client_id,
      status: 'approved',
      code_hash: sha256(code),
      code_challenge: input.code_challenge,
      redirect_uri: input.redirect_uri,
      agent_id: await this.agentId(owner.tenantId, input.agent),
      approved_by: owner.userId,
      expires_at: new Date(Date.now() + LOGIN_TTL_MS),
    });
    return { code };
  }

  /** `POST /connect/oauth/token`. */
  async token(form: Record<string, unknown>): Promise<LoginToken> {
    if (form.grant_type === DEVICE_GRANT) {
      const login = await this.byCode(form.device_code);
      if (!login || login.code_challenge) throw new LoginError('expired_token');
      if (login.status === 'pending') throw new LoginError('authorization_pending');
      if (login.status === 'denied') throw new LoginError('access_denied');
      return this.handOver(login);
    }
    if (form.grant_type === 'authorization_code') {
      const login = await this.byCode(form.code);
      const verifier = typeof form.code_verifier === 'string' ? form.code_verifier : '';
      const challenge = createHash('sha256').update(verifier).digest('base64url');
      if (
        !login?.code_challenge ||
        login.client !== form.client_id ||
        login.redirect_uri !== form.redirect_uri ||
        !sameText(challenge, login.code_challenge)
      ) {
        throw new LoginError('invalid_grant', 'Invalid or expired authorization code');
      }
      return this.handOver(login);
    }
    // Logins issue no refresh token.
    if (form.grant_type === 'refresh_token') throw new LoginError('invalid_grant');
    throw new LoginError('unsupported_grant_type');
  }

  /** `POST /connect/oauth/revoke`: signing out ends only keys a login made. */
  async revoke(token: unknown): Promise<void> {
    if (typeof token === 'string' && token) await this.keys.revokeLoginKey(token);
  }

  /** Deleting the row first makes a second use of the code lose. */
  private async handOver(login: HarnessLogin): Promise<LoginToken> {
    const agent = await this.agents.findOneBy({
      id: login.agent_id ?? '',
      deleted_at: IsNull(),
    });
    if (!agent) throw new LoginError('access_denied');
    const deleted = await this.logins.delete({ id: login.id });
    if (!deleted.affected) throw new LoginError('invalid_grant');
    const { apiKey } = await this.keys.createKey(agent.tenant_id, agent.name, {
      name: `${LOGIN_KEY_PREFIX}${LOGIN_CLIENTS[login.client as LoginClient]}`,
      expiresAt: new Date(Date.now() + KEY_TTL_DAYS * 86_400_000).toISOString(),
    });
    return { access_token: apiKey, token_type: 'Bearer', expires_in: KEY_TTL_DAYS * 86_400 };
  }

  private async byCode(code: unknown): Promise<HarnessLogin | null> {
    if (typeof code !== 'string' || !code) return null;
    return this.logins.findOneBy({ code_hash: sha256(code), expires_at: MoreThan(new Date()) });
  }

  private async pending(userCode: string): Promise<HarnessLogin> {
    const login = await this.logins.findOneBy({
      user_code: normalizeUserCode(userCode),
      status: 'pending',
      expires_at: MoreThan(new Date()),
    });
    if (!login) throw new NotFoundException('This code is wrong, expired or already used');
    return login;
  }

  private async agentId(tenantId: string, name: string | undefined): Promise<string> {
    const agent = name
      ? await this.agents.findOneBy({
          tenant_id: tenantId,
          name,
          is_playground: false,
          deleted_at: IsNull(),
        })
      : null;
    if (!agent) throw new NotFoundException(`Agent "${name ?? ''}" not found`);
    return agent.id;
  }
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
