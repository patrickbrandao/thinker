// First: pin the process clock to UTC before any Date exists (#58).
import { overriddenTimeZone } from './common/utils/pin-utc';
import { logoOrigin, readBranding } from './branding/branding';
import { NestFactory } from '@nestjs/core';
import { ConsoleLogger, Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import compression from 'compression';
import * as express from 'express';
import { AppModule } from './app.module';
import { auth, mcpDisabledReason, mcpEnabled } from './auth/auth.instance';
import { ORGANIZATION_HEADER } from './auth/session.guard';
import { mcpOAuthResponse } from './auth/mcp-oauth-response';
import { mountMcpDiscovery, mountMcpUnavailable } from './mcp/mcp-discovery';
import { SpaFallbackFilter } from './common/filters/spa-fallback.filter';
import { httpErrorLogger } from './common/middleware/http-error-logger.middleware';
import { clientIpMiddleware } from './common/middleware/client-ip.middleware';
import {
  TrustedProxiesError,
  type TrustedProxies,
  loadTrustedProxies,
  normalizeIp,
  setTrustedProxies,
} from './common/utils/client-ip';
import {
  API_BODY_LIMIT,
  PROXY_BODY_LIMIT,
  bodyParserErrorHandler,
  createProxyBodyBudgetMiddleware,
  createProxyPreAuthMiddleware,
  onlyAuthenticatedProxyBodies,
  skipPassthroughBodies,
  skipRefusedProxyBodies,
} from './common/middleware/body-parser-limits';
import {
  createAzureDeploymentModelMiddleware,
  createProxyPathAliasMiddleware,
} from './common/middleware/proxy-path-aliases';
import {
  createProtocolRequestMiddleware,
  createProtocolRouteMiddleware,
} from './routing/protocols/protocol-middleware';
import { createSystemOneBodyMiddleware } from './common/middleware/systemone-body.middleware';
import { AgentKeyAuthGuard, isDevLoopbackAuthEnabled } from './otlp/guards/agent-key-auth.guard';
import {
  applyPrivateNetworkAllow,
  buildCorsOptions,
  buildDevAllowedOrigins,
  buildProdAllowedOrigins,
  parseFrameAncestors,
} from './cors-csp-config';
import { createRateLimitReachedHandler } from './common/middleware/rate-limit-log';
import { shouldCompress } from './routing/proxy/compression-filter';
import { checkLocalServerBaseUrls } from './common/constants/local-servers';
import { DEFAULT_PORT } from './common/constants/server.constants';
import { assertLegacyEncryptionKeyMigrated, warnLegacyEnvVars } from './common/utils/legacy-env';
import { assertEncryptionKeyConfig, StartupConfigError } from './common/utils/crypto.util';
import { overriddenTimeZoneWarning } from './common/utils/utc-clock';

export async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const tzWarning = overriddenTimeZoneWarning(overriddenTimeZone);
  if (tzWarning) logger.warn(tzWarning);
  assertLegacyEncryptionKeyMigrated(process.env);
  // Before anything touches the database: migrations and the re-encryption
  // pass both need the key, and it must never silently be the session secret.
  assertEncryptionKeyConfig(process.env);

  // Before the app (and its migrations) start: name any upstream-era
  // variables that are set and ignored, so a stale .env doesn't fail silently.
  warnLegacyEnvVars(process.env, logger);

  // Which TCP peers may set X-Forwarded-For / X-Real-IP. An invalid entry
  // stops the boot instead of silently trusting less (or more).
  let trusted: TrustedProxies;
  try {
    trusted = loadTrustedProxies(process.env['TRUSTED_PROXIES']);
  } catch (err) {
    if (err instanceof TrustedProxiesError) throw new StartupConfigError(err.message);
    throw err;
  }
  setTrustedProxies(trusted);
  if (trusted.mode === 'none') {
    logger.log('Trusted proxies (TRUSTED_PROXIES=none): disabled — forwarding headers are ignored');
  } else {
    logger.log(
      `Trusted proxies (${trusted.mode === 'env' ? 'TRUSTED_PROXIES' : 'default private ranges'}): ${trusted.prefixes.join(', ')}`,
    );
  }
  if (trusted.mode === 'default') {
    logger.warn(
      'TRUSTED_PROXIES is not set — all private/reserved ranges are trusted for X-Forwarded-For and X-Real-IP. Clients on a LAN, VPN, or Docker network can spoof source IP and bypass IP ACLs. Set TRUSTED_PROXIES=<proxy-ip> behind a reverse proxy or TRUSTED_PROXIES=none when exposed directly.',
    );
  }
  if (process.env['TRUST_PROXY']) {
    logger.warn('TRUST_PROXY is no longer read; set TRUSTED_PROXIES instead.');
  }

  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    logger: new ConsoleLogger({ prefix: 'Thinker' }),
    // Outside production, close open connections on shutdown: the dashboard's
    // long-lived streams otherwise keep server.close() pending, so a
    // `nest start --watch` restart never brings the new process up.
    // Production keeps the graceful close that lets in-flight streams finish.
    forceCloseConnections: process.env['NODE_ENV'] !== 'production',
  });
  // Before anything reads the client address.
  app.use(clientIpMiddleware);
  app.enableShutdownHooks();
  app.useGlobalFilters(new SpaFallbackFilter(process.env['BETTER_AUTH_URL']));

  const betterAuthUrl = process.env['BETTER_AUTH_URL'] || '';
  const hstsEnabled = /^https:\/\//i.test(betterAuthUrl);
  const isDev = process.env['NODE_ENV'] !== 'production';
  const customLogoOrigin = logoOrigin(readBranding().logoUrl);

  app.use(
    helmet({
      hsts: hstsEnabled,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', ...(customLogoOrigin ? [customLogoOrigin] : [])],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameSrc: ["'self'"],
          frameAncestors: parseFrameAncestors(process.env['FRAME_ANCESTORS']),
          // Disable helmet's default `upgrade-insecure-requests`: it breaks
          // HTTP-only LAN deployments (10.x / 192.168.x / 172.16-31.x) where
          // browsers don't treat the origin as trustworthy and rewrite
          // `/assets/*.js` to https://, which the server doesn't serve.
          // HTTPS deployments should enforce upgrades via HSTS at the proxy.
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  // Exclude SSE (`text/event-stream`) from compression: gzip buffering holds
  // tokens and wrecks streaming time-to-first-token. All other responses use
  // the package's default content-type filter.
  app.use(compression({ filter: shouldCompress }));

  // Dashboard responses depend on the active organization (ADR 0006): keep
  // the browser's HTTP cache from serving one organization's data to another.
  app.use('/api/', (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.vary(ORGANIZATION_HEADER);
    next();
  });

  // CORS: the dashboard is same-origin, so production allows no cross-origin
  // browser caller unless the operator lists it in `THINKER_CORS_ORIGINS`. Dev
  // also allows the Vite frontend (`CORS_ORIGIN`, default :3000).
  //
  // See `buildCorsOptions` for the rationale behind `credentials: false`, the
  // omitted `allowedHeaders`, and the preflight `maxAge`.
  const extraCorsOrigins = process.env['THINKER_CORS_ORIGINS'];
  const corsAllowedOrigins = isDev
    ? buildDevAllowedOrigins({
        configuredOrigin: process.env['CORS_ORIGIN'] || 'http://localhost:3000',
        extraOrigins: extraCorsOrigins,
      })
    : buildProdAllowedOrigins({ extraOrigins: extraCorsOrigins });
  // Legacy Private Network Access support, for browsers older than Chrome 138.
  // Newer Chrome replaced PNA with Local Network Access, a user permission that
  // no response header can satisfy — so this does *not* fix a blocked
  // public-HTTPS → loopback request on a current browser, however much the
  // browser's "CORS error" wording suggests it should. See the note on
  // `applyPrivateNetworkAllow` before reaching for it. Registered ahead of the
  // cors middleware because the preflight has to be answered before that
  // middleware ends the OPTIONS response; it only echoes the header for
  // already-allow-listed origins, so it's a no-op for a public gateway.
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    applyPrivateNetworkAllow(req, corsAllowedOrigins, (name, value) => res.setHeader(name, value));
    next();
  });
  app.enableCors(buildCorsOptions(corsAllowedOrigins));

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      // Reject requests carrying unknown fields with a 400 instead of silently
      // stripping them. `whitelist` alone drops extras without a signal, which
      // hides client/API misuse; forbidding them surfaces it and keeps the DTO
      // contract strict.
      forbidNonWhitelisted: true,
    }),
  );

  const expressApp = app.getHttpAdapter().getInstance();

  // Native Gemini, Ollama, Cohere, ElevenLabs, Mistral, Bedrock and Vertex
  // routes become a `/v1` one. Before the logger: it takes keys out of URLs.
  expressApp.use(createProtocolRouteMiddleware());
  expressApp.use(httpErrorLogger);

  // X-Forwarded-Proto / -Host and express-rate-limit follow the same trusted
  // set as the client address (clientIpMiddleware has already fixed `req.ip`).
  expressApp.set('trust proxy', (addr: string) => trusted.contains(normalizeIp(addr) ?? addr));

  // Rate limit auth endpoints (Better Auth runs outside NestJS, so
  // ThrottlerGuard doesn't apply). Each endpoint gets its own limiter so
  // sign-in attempts don't share a budget with sign-up / password-reset.
  const { default: rateLimit } = await import('express-rate-limit');
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Try again later.' },
    handler: createRateLimitReachedHandler('sign-in'),
  });
  const signupLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many sign-up attempts. Try again later.' },
    handler: createRateLimitReachedHandler('sign-up'),
  });
  // forget-password is the worst offender: each request sends an email and
  // can be used for account enumeration via timing differences. Tight cap.
  const forgetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many password reset requests. Try again later.' },
    handler: createRateLimitReachedHandler('password-reset'),
  });
  const verifyEmailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many verification requests. Try again later.' },
    handler: createRateLimitReachedHandler('verify-email'),
  });
  expressApp.use('/api/auth/sign-in', loginLimiter);
  expressApp.use('/api/auth/sign-up', signupLimiter);
  expressApp.use('/api/auth/forget-password', forgetPasswordLimiter);
  expressApp.use('/api/auth/forgot-password', forgetPasswordLimiter);
  expressApp.use('/api/auth/reset-password', forgetPasswordLimiter);
  expressApp.use('/api/auth/verify-email', verifyEmailLimiter);
  expressApp.use('/api/auth/send-verification-email', verifyEmailLimiter);

  // Harness logins are public: cap what one address may start. Polling is not counted.
  expressApp.use(
    '/connect/oauth/device_authorization',
    rateLimit({
      windowMs: 10 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'slow_down' },
      handler: createRateLimitReachedHandler('harness-login'),
    }),
  );

  // Mount Better Auth handler (needs raw body, before express.json)
  const { toNodeHandler } = await import('better-auth/node');
  const authHandler = (request: Request) =>
    auth.handler(request).then((response) => mcpOAuthResponse(request, response));
  expressApp.all(
    '/api/auth/*splat',
    // Better Auth's adapter checks for a handler property and delegates to it.
    toNodeHandler({ handler: authHandler } as typeof auth),
  );

  // Re-add body parsing for NestJS routes. The OpenAI-compatible proxy has a
  // separate parser because clients may legitimately send large inline image
  // payloads. Regular Thinker API/auth routes stay small. The agent key is
  // checked from the headers first: a caller without a valid key reserves no
  // body budget and its body is never read (the guard answers it as before).
  const agentKeyGuard = app.get(AgentKeyAuthGuard, { strict: false });
  // Azure OpenAI and Cohere v2 URL shapes become their `/v1` route first, so
  // everything below treats them like the route they stand for.
  expressApp.use(createProxyPathAliasMiddleware());
  expressApp.use(
    '/v1',
    createProxyPreAuthMiddleware((req) => agentKeyGuard.authenticate(req)),
  );
  expressApp.use(
    '/typesafe/v1',
    createProxyPreAuthMiddleware((req) => agentKeyGuard.authenticate(req)),
  );
  // System One routes accept single-layer zstd/gzip compression, multipart/form-data
  // with binary image parts, and chunked transfer encoding up to 32 MiB.
  const systemOneBodyMiddleware = createSystemOneBodyMiddleware();
  expressApp.use('/v1/systemone', onlyAuthenticatedProxyBodies(systemOneBodyMiddleware));
  expressApp.use('/typesafe/v1/systemone', onlyAuthenticatedProxyBodies(systemOneBodyMiddleware));
  expressApp.use('/v1', createProxyBodyBudgetMiddleware());
  expressApp.use(
    '/v1',
    onlyAuthenticatedProxyBodies(express.json({ limit: PROXY_BODY_LIMIT, inflate: false })),
  );
  expressApp.use(
    '/v1',
    onlyAuthenticatedProxyBodies(
      express.urlencoded({ extended: true, limit: PROXY_BODY_LIMIT, inflate: false }),
    ),
  );
  expressApp.use('/v1', createAzureDeploymentModelMiddleware());
  expressApp.use(createProtocolRequestMiddleware());
  expressApp.use(
    skipPassthroughBodies(skipRefusedProxyBodies(express.json({ limit: API_BODY_LIMIT }))),
  );
  // Only OAuth device/token endpoints accept form-urlencoded bodies outside
  // `/v1`; dashboard `/api/v1/*` routes take JSON only (CSRF hardening).
  expressApp.use('/connect/oauth', express.urlencoded({ extended: true, limit: API_BODY_LIMIT }));
  expressApp.use(bodyParserErrorHandler);

  // Both the OAuth discovery documents and the MCP module go together: with the
  // Better Auth MCP plugin unloaded there is no authorization server to
  // advertise, and publishing metadata for an endpoint that does not exist
  // sends clients into a flow that cannot complete.
  if (mcpEnabled) {
    mountMcpDiscovery(app);
  } else {
    mountMcpUnavailable(app);
    logger.warn(`Remote MCP server disabled: ${mcpDisabledReason}`);
  }

  const port = Number(process.env['PORT'] ?? DEFAULT_PORT);
  const host = process.env['BIND_ADDRESS'] ?? '127.0.0.1';
  await app.listen(port, host);
  logger.log(`Server running on http://${host}:${port}`);

  if (isDevLoopbackAuthEnabled()) {
    logger.warn(
      'THINKER_DEV_LOOPBACK_AUTH=1 is enabled in development mode — unauthenticated loopback ' +
        'requests to /v1 and /otlp are accepted as the seed tenant. Never enable this in ' +
        'production or shared environments.',
    );
  }

  if (isDev && host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    logger.warn(
      `Development mode with BIND_ADDRESS=${host} — ensure this server is not exposed to untrusted networks.`,
    );
  }

  // Warn loudly when HSTS is silently disabled in production. Operators
  // running behind an HTTPS reverse proxy without setting BETTER_AUTH_URL
  // (or with an http:// value) will otherwise lose HSTS protection
  // without realizing it.
  if (
    !isDev &&
    !hstsEnabled &&
    host !== '127.0.0.1' &&
    host !== 'localhost' &&
    host !== '::1' &&
    process.env['THINKER_DISABLE_HSTS'] !== '1'
  ) {
    logger.warn(
      'HSTS is disabled. Set BETTER_AUTH_URL to your https:// origin to enable it, or set ' +
        'THINKER_DISABLE_HSTS=1 to silence this warning for HTTP-only LAN deployments.',
    );
  }

  // A malformed THINKER_LMSTUDIO_BASE_URL / THINKER_LLAMACPP_BASE_URL is
  // ignored per request; surface it in the startup log too.
  checkLocalServerBaseUrls();

  return app;
}

// Only auto-start when run directly (not when embedded)
if (!process.env['THINKER_EMBEDDED']) {
  bootstrap().catch((err) => {
    if (err instanceof StartupConfigError) {
      // An operator error with its own remediation; the migration hint below
      // would only mislead.
      new Logger('Bootstrap').fatal(`Configuration error:\n${err.message}`);
      process.exit(1);
    }
    // The server never came up. The most common cause is a failed database
    // migration — TypeORM logs the specific "Migration X failed, error: ..."
    // line just above this. Surface a clear, intentional fatal message and
    // exit non-zero, rather than leaving an unhandled rejection (or, before
    // the toRetry change, a misleading "Unable to connect to the database").
    new Logger('Bootstrap').fatal(
      'Thinker failed to start — see the error above. A failed database migration is the most ' +
        'common cause; if it reports provider/config rows that "cannot be re-scoped", back up your ' +
        'database and re-run with THINKER_MIGRATION_FORCE=1.',
      err instanceof Error ? err.stack : String(err),
    );
    process.exit(1);
  });
}
