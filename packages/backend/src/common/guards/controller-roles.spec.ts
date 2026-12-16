import * as fs from 'node:fs';
import * as path from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import {
  INSTANCE_ADMIN_KEY,
  MIN_ROLE_KEY,
  type MinRoleMetadata,
} from '../decorators/roles.decorator';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { roleRank } from './roles.guard';

jest.mock('../../auth/auth.instance', () => ({
  auth: { $context: Promise.resolve({ baseURL: '', internalAdapter: {} }), api: {} },
  authIssuer: 'http://localhost:2099/api/auth',
  mcpResource: 'http://localhost:2099/api/v1/mcp',
  MCP_READ_SCOPE: 'mcp:read',
  betterAuthPool: null,
}));
jest.mock('better-auth/node', () => ({ fromNodeHeaders: jest.fn(() => new Headers()) }));
jest.mock('better-auth/oauth2', () => ({ createDpopReplayStore: jest.fn(() => ({})) }));
jest.mock('@better-auth/mcp', () => ({ createMcpProtectedRequestHandler: jest.fn() }));
jest.mock('@modelcontextprotocol/server', () => ({
  createMcpHandler: jest.fn(),
  McpServer: jest.fn(),
}));

interface DiscoveredController {
  /** Path relative to `packages/backend/src`, POSIX-normalized. */
  relPath: string;
  name: string;
  ctor: new (...args: unknown[]) => unknown;
}

interface DiscoveredHandler {
  controller: DiscoveredController;
  handlerName: string;
  handler: (...args: unknown[]) => unknown;
  method: RequestMethod;
}

const SRC_ROOT = path.resolve(__dirname, '..', '..');

const READ_REQUEST_METHODS = new Set<RequestMethod>([
  RequestMethod.GET,
  RequestMethod.HEAD,
  RequestMethod.OPTIONS,
]);

/**
 * Areas where organization configuration, routing, credentials, or external
 * delivery live (ADR 0006): every non-gateway controller must require at least
 * `admin` (or `owner` / `@InstanceAdminOnly()`), except the short documented
 * exceptions below.
 */
const ADMIN_AREA_PREFIXES = [
  'routing/',
  'notifications/',
  'triggers/',
  'proxy-servers/',
  'ip-prefixes/',
  'quota/',
  'auth/api-keys.controller.ts',
];

/**
 * Non-admin exceptions inside `ADMIN_AREA_PREFIXES`. Keep short and commented.
 * Key format: `ControllerName` (whole controller) or `ControllerName.handlerName`.
 */
const ADMIN_AREA_EXCEPTIONS = new Map<string, string>([
  // Members connect their own CLI/harness via the device-login flow.
  ['ClientLoginController', 'Harness login is open to member+ (reads included).'],
  // Members bind workspace triggers to the harnesses they edit.
  ['TriggersController.setBindings', 'Members bind existing triggers to harnesses.'],
]);

/**
 * Controllers outside `ADMIN_AREA_PREFIXES` whose write routes intentionally
 * inherit RolesGuard's default `member` role without a class/handler decorator.
 */
const MEMBER_DEFAULT_WRITE_CONTROLLERS = new Map<string, string>([
  ['AgentsController', 'Members manage harnesses and harness keys.'],
  ['MessagesController', 'Members submit/clear message feedback.'],
  ['PlaygroundController', 'Members run and star playground prompts.'],
  ['TriggersController.setBindings', 'Members bind workspace triggers to harnesses.'],
]);

/**
 * Intentionally `@Public()` routes that do NOT use `AgentKeyAuthGuard`.
 * Any new public route must be consciously added here with its rationale.
 */
const EXPLICIT_PUBLIC_ROUTES = new Map<string, string>([
  ['BrandingController', 'Public login/shell branding metadata.'],
  ['HealthController', 'Liveness/readiness health probe.'],
  [
    'MetricsController',
    'Opt-in local Prometheus /metrics endpoint; enforces THINKER_METRICS_TOKEN bearer or instance-admin auth internally.',
  ],
  ['VersionController', 'Harness server-classification version probe.'],
  ['SetupController', 'First-run setup check and initial admin bootstrap.'],
  ['OtlpDeprecatedController', '410 Gone tombstones for removed OTLP endpoints.'],
  ['McpController', 'Remote MCP authenticates via its own OAuth bearer guard.'],
  ['ClaudeCodeGatewayController.metadata', 'Public Claude Code gateway metadata discovery.'],
  ['ClientOAuthController', 'RFC 8628 device authorization/token/revoke endpoints.'],
  ['CliAuthController.token', 'CLI exchanges one-time authorization code for token.'],
  ['GeminiOauthController.done', 'Browser OAuth callback completion page.'],
  ['OpenaiOauthController.done', 'Browser OAuth callback completion page.'],
  ['XaiOauthController.done', 'Browser OAuth callback completion page.'],
]);

/**
 * Instance-wide handlers/controllers that MUST require `@InstanceAdminOnly()`.
 */
const INSTANCE_ADMIN_REQUIRED: readonly string[] = [
  'AdminUsersController',
  'InstanceSettingsController.setUpstreamRetry',
  'InstanceSettingsController.setInvalidKey',
  'InstanceSettingsController.invalidKeyRequests',
  'OrganizationsController.create',
  'ModelController.refreshPricing',
];

function walkControllerFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkControllerFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.controller.ts')) {
      results.push(full);
    }
  }
  return results.sort();
}

function discoverControllers(): DiscoveredController[] {
  const controllers: DiscoveredController[] = [];
  for (const file of walkControllerFiles(SRC_ROOT)) {
    const relPath = path.relative(SRC_ROOT, file).split(path.sep).join('/');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require(file) as Record<string, unknown>;
    for (const exported of Object.values(mod)) {
      if (typeof exported !== 'function') continue;
      if (Reflect.getMetadata(PATH_METADATA, exported) === undefined) continue;
      controllers.push({
        relPath,
        name: exported.name,
        ctor: exported as new (...args: unknown[]) => unknown,
      });
    }
  }
  return controllers;
}

function discoverHandlers(controller: DiscoveredController): DiscoveredHandler[] {
  const proto = controller.ctor.prototype as Record<string, unknown>;
  const handlers: DiscoveredHandler[] = [];
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === 'constructor') continue;
    const desc = Object.getOwnPropertyDescriptor(proto, key);
    if (!desc || typeof desc.value !== 'function') continue;
    const method = Reflect.getMetadata(METHOD_METADATA, desc.value) as RequestMethod | undefined;
    if (method === undefined) continue;
    handlers.push({
      controller,
      handlerName: key,
      handler: desc.value as (...args: unknown[]) => unknown,
      method,
    });
  }
  return handlers;
}

function usesAgentKeyGuard(controller: DiscoveredController, handler?: DiscoveredHandler): boolean {
  const classGuards = (Reflect.getMetadata(GUARDS_METADATA, controller.ctor) ?? []) as unknown[];
  const handlerGuards = handler
    ? ((Reflect.getMetadata(GUARDS_METADATA, handler.handler) ?? []) as unknown[])
    : [];
  return [...classGuards, ...handlerGuards].includes(AgentKeyAuthGuard);
}

describe('Controller authorization metadata (ADR 0006)', () => {
  const reflector = new Reflector();
  const controllers = discoverControllers();
  const handlers = controllers.flatMap((c) => discoverHandlers(c));

  it('discovers all backend controllers', () => {
    expect(controllers.length).toBeGreaterThanOrEqual(50);
    expect(handlers.length).toBeGreaterThanOrEqual(100);
  });

  it('requires admin (or owner / instance-admin) on every controller in admin areas', () => {
    const failures: string[] = [];
    const matchedExceptions = new Set<string>();

    for (const controller of controllers) {
      const inAdminArea = ADMIN_AREA_PREFIXES.some((prefix) =>
        controller.relPath.startsWith(prefix),
      );
      if (!inAdminArea) continue;

      const classPublic = reflector.get<boolean>(IS_PUBLIC_KEY, controller.ctor) === true;
      if (classPublic) continue;

      if (ADMIN_AREA_EXCEPTIONS.has(controller.name)) {
        matchedExceptions.add(controller.name);
        continue;
      }

      const classMinRole = reflector.get<MinRoleMetadata>(MIN_ROLE_KEY, controller.ctor);
      const classInstanceAdmin =
        reflector.get<boolean>(INSTANCE_ADMIN_KEY, controller.ctor) === true;
      const classHasAdmin =
        classInstanceAdmin ||
        (classMinRole !== undefined && roleRank(classMinRole.role) >= roleRank('admin'));

      const controllerHandlers = discoverHandlers(controller);
      const writeHandlers = controllerHandlers.filter((h) => !READ_REQUEST_METHODS.has(h.method));

      // Read-only controllers in admin areas (e.g. ModelListController) must
      // still declare `@MinRole('admin')` on the class so future writes inherit it.
      if (writeHandlers.length === 0) {
        if (!classHasAdmin) {
          failures.push(
            `${controller.name} (${controller.relPath}) has no class-level @MinRole('admin') / @InstanceAdminOnly()`,
          );
        }
        continue;
      }

      for (const h of writeHandlers) {
        const key = `${controller.name}.${h.handlerName}`;
        if (ADMIN_AREA_EXCEPTIONS.has(key)) {
          matchedExceptions.add(key);
          continue;
        }
        const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
          h.handler,
          controller.ctor,
        ]);
        if (isPublic) continue;

        const isInstanceAdmin = reflector.getAllAndOverride<boolean>(INSTANCE_ADMIN_KEY, [
          h.handler,
          controller.ctor,
        ]);
        const minRole = reflector.getAllAndOverride<MinRoleMetadata>(MIN_ROLE_KEY, [
          h.handler,
          controller.ctor,
        ]);
        const hasAdmin =
          isInstanceAdmin === true ||
          (minRole !== undefined && roleRank(minRole.role) >= roleRank('admin'));

        if (!hasAdmin) {
          failures.push(
            `${key} (${controller.relPath}) is missing @MinRole('admin') or @InstanceAdminOnly()`,
          );
        }
      }
    }

    expect(failures).toEqual([]);
    for (const key of ADMIN_AREA_EXCEPTIONS.keys()) {
      expect(matchedExceptions.has(key)).toBe(true);
    }
  });

  it('requires @InstanceAdminOnly() on all instance-wide routes', () => {
    const byController = new Map(controllers.map((c) => [c.name, c]));
    const byHandler = new Map(handlers.map((h) => [`${h.controller.name}.${h.handlerName}`, h]));

    for (const target of INSTANCE_ADMIN_REQUIRED) {
      if (target.includes('.')) {
        const h = byHandler.get(target);
        expect(h).toBeDefined();
        const isInstanceAdmin = reflector.getAllAndOverride<boolean>(INSTANCE_ADMIN_KEY, [
          h!.handler,
          h!.controller.ctor,
        ]);
        expect(isInstanceAdmin).toBe(true);
      } else {
        const c = byController.get(target);
        expect(c).toBeDefined();
        expect(reflector.get<boolean>(INSTANCE_ADMIN_KEY, c!.ctor)).toBe(true);
      }
    }
  });

  it('declares explicit role/auth metadata on every write handler (or documents default member)', () => {
    const undocumented: string[] = [];
    const matchedDefaults = new Set<string>();

    for (const h of handlers) {
      if (READ_REQUEST_METHODS.has(h.method)) continue;

      const targets = [h.handler, h.controller.ctor];
      const hasExplicit =
        reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets) === true ||
        reflector.getAllAndOverride<boolean>(INSTANCE_ADMIN_KEY, targets) === true ||
        reflector.getAllAndOverride<MinRoleMetadata>(MIN_ROLE_KEY, targets) !== undefined;
      if (hasExplicit) continue;

      const handlerKey = `${h.controller.name}.${h.handlerName}`;
      if (MEMBER_DEFAULT_WRITE_CONTROLLERS.has(handlerKey)) {
        matchedDefaults.add(handlerKey);
        continue;
      }
      if (MEMBER_DEFAULT_WRITE_CONTROLLERS.has(h.controller.name)) {
        matchedDefaults.add(h.controller.name);
        continue;
      }

      undocumented.push(`${handlerKey} (${h.controller.relPath})`);
    }

    expect(undocumented).toEqual([]);
    for (const key of MEMBER_DEFAULT_WRITE_CONTROLLERS.keys()) {
      expect(matchedDefaults.has(key)).toBe(true);
    }
  });

  it('accounts for every @Public() route (either AgentKeyAuthGuard or documented allowlist)', () => {
    const unexpectedPublic: string[] = [];
    const matchedPublic = new Set<string>();

    for (const h of handlers) {
      const isPublic =
        reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [h.handler, h.controller.ctor]) ===
        true;
      if (!isPublic) continue;

      if (usesAgentKeyGuard(h.controller, h)) continue;

      const handlerKey = `${h.controller.name}.${h.handlerName}`;
      if (EXPLICIT_PUBLIC_ROUTES.has(handlerKey)) {
        matchedPublic.add(handlerKey);
        continue;
      }
      if (EXPLICIT_PUBLIC_ROUTES.has(h.controller.name)) {
        matchedPublic.add(h.controller.name);
        continue;
      }

      unexpectedPublic.push(`${handlerKey} (${h.controller.relPath})`);
    }

    expect(unexpectedPublic).toEqual([]);
    for (const key of EXPLICIT_PUBLIC_ROUTES.keys()) {
      expect(matchedPublic.has(key)).toBe(true);
    }
  });
});
