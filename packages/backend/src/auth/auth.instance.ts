import { APIError, betterAuth } from 'better-auth';
import type { Auth } from 'better-auth';
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { recordAuthAlert, type AuthHookContext } from './auth-alerts';
import { jwt } from 'better-auth/plugins';
import { cimd } from '@better-auth/cimd';
import { mcp } from '@better-auth/mcp';
import { render } from '@react-email/render';
import { VerifyEmailEmail } from '../notifications/emails/verify-email';
import { ResetPasswordEmail } from '../notifications/emails/reset-password';
import { sendEmail } from '../notifications/services/email-providers/send-email';
import { optionalPositiveInteger } from '../config/env.util';
import { fetchClientMetadataResource } from './cimd-client-metadata-fetch';
import { authOriginFromEnv, mcpAvailability } from './mcp-availability';
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE, MCP_SCOPES } from './mcp-scopes';
import { DEFAULT_PORT } from '../common/constants/server.constants';
import { decideUserCreation, isSignupValveOpen } from './signup-policy';
import { pinSessionTimeZoneToUtc } from '../common/utils/utc-clock';
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SOURCE_HEADER,
  PEER_IP_HEADER,
} from '../common/utils/client-ip';

const port = process.env['PORT'] ?? String(DEFAULT_PORT);
const isDev = (process.env['NODE_ENV'] ?? '') !== 'production';
const hasEmailProvider = !!(
  (process.env['EMAIL_PROVIDER'] && process.env['EMAIL_API_KEY']) ||
  (process.env['MAILGUN_API_KEY'] && process.env['MAILGUN_DOMAIN'])
);

/**
 * OAuth 2.1 identity for the remote MCP server.
 *
 * The MCP resource and the authorization-server issuer must derive from the
 * same normalized origin (trailing slashes stripped) or a later change to one
 * silently splits them — MCP clients validate the advertised `resource`
 * against the URL they connected to, so a divergence breaks connection.
 */
export const authOrigin = authOriginFromEnv();
export const authIssuer = `${authOrigin}/api/auth`;
export const mcpResource = `${authOrigin}/api/v1/mcp`;

/**
 * The remote MCP server only exists when its resource URL can be served. An
 * install on plain HTTP behind a LAN or tailnet hostname runs without it
 * rather than refusing to boot — see `mcp-availability.ts`.
 */
const mcpDecision = mcpAvailability();
export const mcpEnabled = mcpDecision.enabled;
export const mcpDisabledReason = mcpDecision.reason;
export { MCP_READ_SCOPE, MCP_WRITE_SCOPE, MCP_SCOPES } from './mcp-scopes';

/** Host (with optional port) of an origin or bare hostname, or null when junk. */
function parseOriginHost(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.host || null;
  } catch {
    return null;
  }
}

/**
 * Better Auth pins the OAuth callback and the session cookie to its `baseURL`.
 * The dashboard and the API can answer on more than one host (for example a
 * LAN name and a public name), so a single static origin sends a user who started on host A
 * through a callback on host B, where the session cookie lands on an origin
 * the dashboard cannot read. When a second host is configured, resolve the
 * base URL from the request host instead, restricted to an allow-list.
 *
 * Hosts come from `BETTER_AUTH_URL` (canonical),
 * `CORS_ORIGIN` (the dashboard origin already trusted for cross-origin calls),
 * and the optional
 * `BETTER_AUTH_ALLOWED_HOSTS` (comma-separated patterns, `*.` wildcards
 * allowed). Unknown hosts fall back to the canonical origin, and dev keeps the
 * static origin so the Vite proxy on :3000 doesn't move the callback off the
 * registered backend port URL.
 */
function buildAuthBaseURL():
  string | { allowedHosts: string[]; fallback: string; protocol: 'http' | 'https' } {
  if (isDev) return authOrigin;
  const hosts = new Set<string>();
  const add = (value: string | undefined) => {
    const host = parseOriginHost(value);
    if (host) hosts.add(host);
  };
  add(process.env['BETTER_AUTH_URL']);
  add(process.env['CORS_ORIGIN']);
  for (const entry of (process.env['BETTER_AUTH_ALLOWED_HOSTS'] ?? '').split(',')) add(entry);
  if (hosts.size <= 1) return authOrigin;
  return {
    allowedHosts: [...hosts],
    fallback: authOrigin,
    protocol: authOrigin.startsWith('https://') ? 'https' : 'http',
  };
}

export const authBaseURL = buildAuthBaseURL();

function createDatabaseConnection() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pool } = require('pg');
  // No default URL: a silent fallback to localhost:5432 could point Better
  // Auth at an unrelated local database (issue #67).
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    throw new Error(
      'DATABASE_URL is required. Export it in the environment, or start through the npm scripts that preload .env (dotenv).',
    );
  }
  // Cap Better Auth's own pool (separate from the TypeORM pool) so the two
  // connection pools don't jointly exhaust Postgres's max_connections. Auth
  // traffic is light relative to ingest, hence a smaller default than the app
  // pool. Idle connections are reaped after 30s to free server-side slots.
  const max = optionalPositiveInteger(process.env['AUTH_DB_POOL_MAX']) ?? 5;
  // Sessions in UTC, like the process and the TypeORM pool (#58).
  return new Pool({
    connectionString: databaseUrl,
    max,
    idleTimeoutMillis: 30000,
    onConnect: pinSessionTimeZoneToUtc,
  });
}

const database = createDatabaseConnection();

async function databaseHasUsers(): Promise<boolean> {
  const result = (await database.query('SELECT EXISTS (SELECT 1 FROM "user") AS "exists"')) as {
    rows: Array<{ exists: boolean }>;
  };
  return result.rows[0]?.exists === true;
}

/**
 * Public sign-up is closed (#29): see `signup-policy.ts`. Throws a 403 that
 * Better Auth returns as-is from `/sign-up/email` and turns into an error
 * redirect on a social callback.
 */
export async function assertUserCreationAllowed(): Promise<void> {
  const decision = await decideUserCreation(databaseHasUsers);
  if (!decision.allowed) {
    throw new APIError('FORBIDDEN', { message: decision.message, code: 'SIGNUP_DISABLED' });
  }
}

/** Social sign-in may still link and log in existing accounts, never create one. */
const socialSignUpDisabled = !isSignupValveOpen();

const betterAuthSecret = process.env['BETTER_AUTH_SECRET'] ?? '';
const nodeEnv = process.env['NODE_ENV'] ?? '';

if (nodeEnv !== 'test' && (!betterAuthSecret || betterAuthSecret.length < 32)) {
  throw new Error('BETTER_AUTH_SECRET must be set to a value of at least 32 characters');
}

function buildTrustedOrigins(): string[] {
  const origins: string[] = [];
  if (process.env['BETTER_AUTH_URL']) {
    origins.push(process.env['BETTER_AUTH_URL']);
  }
  if (process.env['CORS_ORIGIN']) {
    origins.push(process.env['CORS_ORIGIN']);
  }
  if (isDev) {
    origins.push(
      `http://localhost:3000`,
      `http://127.0.0.1:3000`,
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
    );
  }
  if (process.env['FRONTEND_PORT']) {
    origins.push(
      `http://localhost:${process.env['FRONTEND_PORT']}`,
      `http://127.0.0.1:${process.env['FRONTEND_PORT']}`,
    );
  }
  return origins;
}

function buildPlugins() {
  // JWT access tokens are what the MCP resource route verifies: signature,
  // issuer, audience, and expiry, all against the plugin's JWKS. It stays on
  // unconditionally — it is not MCP-specific.
  //
  // The MCP plugin is the OAuth 2.1 authorization server behind the remote MCP
  // endpoint, and CIMD gives modern MCP clients a verified identity document
  // instead of anonymous dynamic registration. Both are skipped when MCP is
  // unavailable: `mcp()` validates its resource URL as it is constructed, so
  // building it on an HTTP-only install throws here and takes down the whole
  // process, and CIMD exists only to serve MCP clients.
  return [jwt(), ...(mcpEnabled ? buildMcpPlugins() : [])];
}

async function resolveActiveTenantIdForUser(userId: string): Promise<string | undefined> {
  try {
    const result = (await database.query(
      `SELECT COALESCE(
         (SELECT up.active_tenant_id FROM user_profiles up
            JOIN tenants t ON t.id = up.active_tenant_id AND t.is_active = true
           WHERE up.user_id = $1 AND up.active_tenant_id IS NOT NULL),
         (SELECT om.tenant_id FROM organization_members om
            JOIN tenants t ON t.id = om.tenant_id AND t.is_active = true
           WHERE om.user_id = $1
           ORDER BY om.created_at ASC LIMIT 1)
       ) AS tenant_id`,
      [userId],
    )) as { rows: Array<{ tenant_id: string | null }> };
    return result.rows[0]?.tenant_id ?? undefined;
  } catch {
    return undefined;
  }
}

function buildMcpPlugins() {
  return [
    mcp({
      loginPage: '/login',
      consentPage: '/consent',
      resource: mcpResource,
      scopes: [...MCP_SCOPES, 'offline_access'],
      resources: [mcpResource].map((identifier) => ({
        identifier,
        name: 'Thinker MCP',
        // Short-lived bearer tokens; the refresh token (offline_access) is
        // how an editor stays connected across a session.
        accessTokenTtl: 15 * 60,
        allowedScopes: [...MCP_SCOPES, 'offline_access'],
      })),
      // Pin the organization chosen at consent onto the OAuth grant/refresh
      // token (`referenceId`) and embed it as `tenant_id` in every minted
      // access token so switching active organizations in the dashboard never
      // redirects an already-authorized MCP client to another organization.
      postLogin: {
        page: '/consent',
        shouldRedirect: async () => false,
        consentReferenceId: async ({ user }) => resolveActiveTenantIdForUser(user.id),
      },
      customAccessTokenClaims: async ({ user, referenceId }) => {
        const tenantId =
          referenceId || (user?.id ? await resolveActiveTenantIdForUser(user.id) : undefined);
        return tenantId ? { tenant_id: tenantId } : {};
      },
      clientRegistrationDefaultResources: [mcpResource],
      resourceSeedMode: 'overwrite',
      clientRegistrationDefaultScopes: [MCP_READ_SCOPE],
      clientRegistrationAllowedScopes: [MCP_WRITE_SCOPE, 'offline_access'],
      // DCR stays available to signed-in users, but anonymous registration is
      // off: a client that can point a URL at a verified metadata document
      // (CIMD) identifies itself, and everyone else must be added by an
      // operator. This is the MCP 2026-07-28 posture.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: false,
      clientRegistrationRequirePKCE: true,
    }),
    cimd({
      fetchClientMetadataResource,
      metadataProfile: 'mcp-2026-07-28',
    }),
  ];
}

const pluginAuth = betterAuth({
  database,
  baseURL: authBaseURL,
  basePath: '/api/auth',
  secret: betterAuthSecret,
  logger: { level: 'debug' },
  telemetry: { enabled: false },
  // The runtime check runs at init, before the boot migration creates the
  // Better Auth tables, so a fresh database always logged a false "schema
  // mismatch". The same check runs after the migration instead
  // (auth/better-auth-schema.ts).
  advanced: {
    database: { validateSchema: false },
    // clientIpMiddleware resolves the address behind the trusted proxies and
    // stamps it here (overwriting anything a client sent), so sessions and
    // Better Auth's rate limiter never read a forgeable X-Forwarded-For.
    ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
  },
  plugins: buildPlugins(),
  session: {
    // Validate sessions from a signed cookie instead of the database. The two
    // statements behind a lookup take 0.3 ms, but on the production path they
    // cost ~0.5 s per call, paid by the browser's get-session probe and by
    // every SessionGuard cache miss, before any page can load. A revoked
    // session stays valid for at most maxAge; sign-out clears the cookie.
    cookieCache: { enabled: true, maxAge: 5 * 60 },
    // Audit next to `ipAddress` (the resolved client): how it was resolved and
    // the TCP peer (the reverse proxy) that delivered the sign-in.
    additionalFields: {
      ipAddressSource: { type: 'string', required: false, input: false },
      peerIpAddress: { type: 'string', required: false, input: false },
    },
  },
  hooks: {
    // Rejects `/sign-up/email` before the endpoint runs. The database hook
    // below is the authoritative check, but on installs that require email
    // verification Better Auth answers a 403 from user creation with a fake
    // success (anti-enumeration), so the explicit refusal happens here.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === '/sign-up/email') await assertUserCreationAllowed();
      // The session is gone after sign-out: read who is leaving first.
      if (ctx.path === '/sign-out') {
        const session = await getSessionFromCtx(ctx).catch(() => null);
        if (session?.user) recordAuthAlert(ctx as unknown as AuthHookContext, session.user);
      }
    }),
    // Alerts: sign-in (and failed sign-in) and password changes.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-out') recordAuthAlert(ctx as unknown as AuthHookContext);
    }),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session, ctx) => {
          const header = (name: string) =>
            ctx?.headers?.get(name) ?? ctx?.request?.headers.get(name);
          return {
            data: {
              ...session,
              ipAddressSource: header(CLIENT_IP_SOURCE_HEADER) ?? null,
              peerIpAddress: header(PEER_IP_HEADER) ?? null,
            },
          };
        },
      },
    },
    user: {
      create: {
        // Every user creation path (email/password, social, plugins) goes
        // through here.
        before: async () => {
          await assertUserCreationAllowed();
        },
      },
    },
  },
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google', 'github', 'discord'],
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    requireEmailVerification: !isDev && hasEmailProvider,
    sendResetPassword: async ({ user, url }) => {
      const element = ResetPasswordEmail({
        userName: user.name,
        resetUrl: url,
      });
      const html = await render(element);
      const text = await render(element, { plainText: true });
      void sendEmail({
        to: user.email,
        subject: 'Reset your password',
        html,
        text,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: hasEmailProvider,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      const element = VerifyEmailEmail({
        userName: user.name,
        verificationUrl: url,
      });
      const html = await render(element);
      const text = await render(element, { plainText: true });
      void sendEmail({
        to: user.email,
        subject: 'Verify your email address',
        html,
        text,
      });
    },
  },
  socialProviders: {
    google: {
      clientId: process.env['GOOGLE_CLIENT_ID'] ?? '',
      clientSecret: process.env['GOOGLE_CLIENT_SECRET'] ?? '',
      enabled: !!(process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']),
      disableSignUp: socialSignUpDisabled,
    },
    github: {
      clientId: process.env['GITHUB_CLIENT_ID'] ?? '',
      clientSecret: process.env['GITHUB_CLIENT_SECRET'] ?? '',
      enabled: !!(process.env['GITHUB_CLIENT_ID'] && process.env['GITHUB_CLIENT_SECRET']),
      disableSignUp: socialSignUpDisabled,
      scope: ['user:email'],
    },
    discord: {
      clientId: process.env['DISCORD_CLIENT_ID'] ?? '',
      clientSecret: process.env['DISCORD_CLIENT_SECRET'] ?? '',
      enabled: !!(process.env['DISCORD_CLIENT_ID'] && process.env['DISCORD_CLIENT_SECRET']),
      disableSignUp: socialSignUpDisabled,
      scope: ['identify', 'email'],
    },
  },
  trustedOrigins: buildTrustedOrigins(),
});

// `auth` stays typed as the generic `Auth` for the many existing consumers that
// only need the common surface (session, api). The concrete instance is exported
// separately because plugin-aware helpers (OAuth discovery, MCP auth) need the
// plugin-augmented API types that the generic widens away.
export type AuthInstance = typeof pluginAuth;
export const authInstance = pluginAuth;
export const auth = pluginAuth as unknown as Auth;

export type AuthSession = typeof auth.$Infer.Session;
export type AuthUser = typeof auth.$Infer.Session.user;
