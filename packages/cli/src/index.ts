import * as readline from 'readline';
import { Writable } from 'stream';
import { CliIo } from './context';
import { CliError } from './errors';
import { VERSION } from './version';
import { defaultOpenBrowser } from './oauth-login';
import * as auth from './commands/auth';
import * as agent from './commands/agent';
import * as provider from './commands/provider';
import * as customProvider from './commands/custom-provider';
import * as routing from './commands/routing';
import * as runCommand from './commands/run';
import * as models from './commands/models';
import * as configure from './commands/configure';
import * as requests from './commands/requests';
import * as doctorCommand from './commands/doctor';
import * as modelPrices from './commands/model-prices';
import * as skill from './commands/skill';
import * as manage from './commands/manage';
import { CATEGORY_CATALOG } from './provider-catalog.gen';

type Handler = (io: CliIo, argv: string[]) => Promise<number | void>;

function prefixed(prefix: string, handlers: Record<string, Handler>): Record<string, Handler> {
  return Object.fromEntries(Object.entries(handlers).map(([k, h]) => [`${prefix} ${k}`, h]));
}

/**
 * Command registry keyed by the longest verb path. Dispatch tries the
 * 3-word key, then 2-word, then 1-word.
 */
export const COMMANDS: Record<string, Handler> = {
  login: auth.login,
  logout: auth.logout,
  'auth status': auth.authStatus,
  whoami: auth.whoami,
  'config path': auth.configPath,

  'agent list': agent.agentList,
  'agent platforms': agent.agentPlatforms,
  'agent create': agent.agentCreate,
  'agent env': agent.agentEnv,
  'agent provider enable': provider.agentProviderEnable,
  'agent provider disable': provider.agentProviderDisable,
  'agent setup': agent.agentSetup,
  'agent key path': agent.agentKeyPathCmd,
  'agent key show': agent.agentKeyShow,
  'agent configure': configure.agentConfigure,
  'agent get': agent.agentGet,
  'agent update': agent.agentUpdate,
  'agent delete': agent.agentDelete,
  'agent rotate-key': agent.agentRotateKey,

  'provider list': provider.providerList,
  'provider catalog': provider.providerCatalog,
  'provider connect': provider.providerConnect,
  'provider custom add': customProvider.providerCustom.add,
  'provider custom list': customProvider.providerCustom.list,
  'provider custom remove': customProvider.providerCustom.remove,
  'provider disconnect': provider.providerDisconnect,
  'provider refresh': provider.providerRefresh,

  'routing status': routing.routingStatus,
  'routing test': routing.routingTest,
  'routing fallbacks get': routing.routingFallbacksGet,
  'routing fallbacks clear': routing.routingFallbacksClear,
  'routing virtual list': routing.routingVirtual.list,
  'routing virtual create': routing.routingVirtual.create,
  'routing virtual update': routing.routingVirtual.update,
  'routing virtual delete': routing.routingVirtual.delete,
  'routing virtual enable': routing.routingVirtual.enable,
  'routing virtual disable': routing.routingVirtual.disable,
  'routing global list': routing.routingGlobal.list,
  'routing global create': routing.routingGlobal.create,
  'routing global update': routing.routingGlobal.update,
  'routing global delete': routing.routingGlobal.delete,
  'routing global link': routing.routingGlobal.link,
  'routing recording get': routing.routingRecording.get,
  'routing recording set': routing.routingRecording.set,
  'routing params get': routing.routingParams.get,
  'routing params set': routing.routingParams.set,

  'requests get': requests.requestsGet,

  ...prefixed('trigger', manage.trigger),
  ...prefixed('proxy', manage.proxy),
  ...prefixed('alert', manage.alert),
  ...prefixed('key', manage.key),
  ...prefixed('limit', manage.limit),
  ...prefixed('provider local', manage.providerLocal),
  ...prefixed('connection', manage.connection),
  ...prefixed('org', manage.org),
  ...prefixed('user', manage.user),

  run: runCommand.runCmd,

  models: models.modelsList,
  'model prices': modelPrices.modelPrices,

  doctor: doctorCommand.doctor,

  'skill show': skill.skillShow,
  'skill install': skill.skillInstall,
  skill: skill.skillShow,
};

export const USAGE = `thinker ${VERSION} — Thinker management CLI (JSON output, agent-first)
${skill.SKILL_NUDGE}

Auth
  thinker login [--token-stdin | --token-env <name>] [--url <base>] (no flags: browser login)
  thinker logout [--url <base>]
  thinker auth status | thinker whoami | thinker config path

Diagnostics
  thinker doctor [--url <base>]                        (config, host, credential, connections, agents — run this first when something is wrong)

Agents
  thinker agent list [--include-playground]
  thinker agent platforms
  thinker agent create --name <name> --platform <p> [--category <${CATEGORY_CATALOG.join('|')}>] [--key-file <path>] [--if-absent]
  thinker agent configure <name> --models <primary,fb1,fb2> --provider <p> [--auth-type <a>] [--key-label <l>] [--recording true|false] [--force]
    (--models is the full chain of the default route: first = route, rest = fallbacks, one entry clears fallbacks;
     models are checked against the agent's discovered set — --force writes them anyway)
  thinker agent env <name> [--export]                   (dotenv/shell lines: KEY + URL; append to .env or eval)
  thinker agent setup <name> [--reveal]                 (platform setup instructions, same content as the dashboard)
  thinker agent provider enable <name> <provider> [--auth-type <a>] [--label <l>]
  thinker agent provider disable <name> <provider> [--auth-type <a>] [--label <l>] --yes
  thinker agent key path <name> | thinker agent key show <name> [--raw]
  thinker agent get <name> | thinker agent update <name> [--name|--category|--platform]
  thinker agent delete <name> --yes
  thinker agent rotate-key <name> --yes [--key-file <path>]

Providers
  thinker provider list [--agent <name>]               (connections; --agent annotates enabled per agent)
  thinker provider catalog                             (everything connectable: ids + auth types)
  thinker provider connect <provider> [--credential-stdin | --credential-env <name>] [--agent <name>] [--label <l>] [--region <r>] [--auth-type <a>]
    (interactive terminals are prompted for the key, input hidden; agent auto-picked — the connection is tenant-wide)
  thinker provider refresh [<provider>] [--agent <name>] [--auth-type <a>]
    (re-runs model discovery tenant-wide and reports each connection's model count;
     the fix for a connection that is active with 0 cached models)
  thinker provider disconnect <provider> --yes [--agent <name>] [--auth-type <a>] [--label <l>]
  thinker provider custom add --name <n> --endpoint <url> [--api openai|anthropic] [--credential-stdin|--credential-env <e>] [--agent <name>]
  thinker provider custom list [--agent <name>]
  thinker provider custom remove <name> --yes [--agent <name>]
    (custom providers are tenant-wide; --agent only picks which agent performs the discovery call)

Models
  thinker models <agent> [--provider <p>] [--cost] [--capabilities] (like /v1/models: bare ids; flags opt into metadata)
  thinker model prices [--provider <p>]                (install-wide price list — no agent needed)

Routing readouts and virtual models (default-route writes go through thinker agent configure; params set writes model params)
  thinker routing status <agent>                      (default route, virtual models, recording)
  thinker routing test <agent> [prompt...] [--model <m>] [--as <platform>]
    (one real request through the surface the agent's platform uses — anthropic-family via /v1/messages;
     --model may name a virtual model: the output then shows virtual_model and routing_reason)
  thinker routing fallbacks get|clear <agent> [--yes]
  thinker routing virtual list <agent>
  thinker routing virtual create <agent> --name <n> [--model <m>] [--provider <p>] [--auth-type <a>] [--key-label <l>] [--fallback <m> ...] [--continue-on-default] [--response-mode buffered|stream]
  thinker routing virtual update <agent> <name> [--name <new>] [--model <m> [--provider <p>] [--auth-type <a>] [--key-label <l>]] [--fallback <m> ... | --clear-fallbacks] [--clear-model] [--[no-]continue-on-default] [--response-mode <r>]
  thinker routing virtual enable|disable <agent> <name>
  thinker routing virtual delete <agent> <name> --yes
  thinker routing global list
  thinker routing global create --name <n> [--model <m>] [--provider <p>] [--auth-type <a>] [--key-label <l>] [--fallback <m> ...] [--continue-on-default] [--response-mode buffered|stream] [--all-harnesses] [--agent <a> ...]
  thinker routing global update <name> [same flags] [--clear-fallbacks] [--clear-model] [--no-continue-on-default] [--no-all-harnesses] [--enable | --disable]
  thinker routing global link <agent> <name> [--name <alias>]
  thinker routing global delete <name> --yes
    (a global virtual model is one chain for the whole organization; a harness links it under its own
     alias and cannot edit the chain. --agent on update sets the whole set of linked harnesses.)
    (a virtual model is a name the harness sends as model, listed by /v1/models after auto; its chain is
     the primary, up to 9 fallbacks, then the Default chain with --continue-on-default; routes are checked server-side)
  thinker routing recording get <agent> | thinker routing recording set <agent> --enabled true|false
  thinker routing params get <agent> [--tier <t> | --virtual <v>] [--model <m>]
  thinker routing params set <agent> [--tier <t> | --virtual <v>] [--model <m>] [--set <path>=<value> ...] [--unset <path> ...]

Local servers and connection settings
  thinker provider local defaults [--agent <name>]     (types, default host/port and config per runtime)
  thinker provider local add --type ollama|lmstudio|llamacpp|vllm|sglang|generic|searxng --name <n> [--host <h>] [--port <p>] [--scheme http|https]
      [--path-prefix <p>] [--alias <a>] [--request-timeout-ms <ms>] [--probe-timeout-ms <ms>] [--credential-stdin|--credential-env <e>] [--agent <name>]
    (probes the runtime's native API — models, context, capabilities — then registers it; remove with provider custom remove)
  thinker connection set <connection-id> [--base-url <url>|default] [--stream-idle-ms <ms>|default] [--stream-warmup-ms <ms>|default] [--loop-guard on|off]

Body flags (create/update below): --data '<json>' | --data-file <path> | --data-stdin, then --set <path>=<value> (repeatable;
  dotted paths nest, values parse as JSON when they can). Typed flags fill the same fields; every API field is reachable.

Triggers (admin)
  thinker trigger list | thinker trigger get <id|name>
  thinker trigger create --name <n> --type email|webhook|telegram|syslog|gelf|relp [--enabled true|false] [--event <e> ...]
      [--max-retries <n>] [--retry-delay <s>] [--timeout <s>] [body flags: --set config.<field>=<v> --set secrets.<field>=<v>]
  thinker trigger update <id|name> [same flags] | thinker trigger delete <id|name> --yes
  thinker trigger test <id|name> [body flags]
  thinker trigger events [--trigger-id <id>] [--status <s>] [--event-type <t>] [--agent <a>] [--before <cursor>] [--limit <n>]
  thinker trigger event get|retry <event-id>
  thinker trigger bind get <agent> | thinker trigger bind set <agent> <body flags>

Outbound proxies
  thinker proxy server list | get <id|name> | test <id|name> [--target <url>] | logs <id|name> [--result <r>] [--source-type <t>] [--limit <n>] [--before <c>] | stats <id|name> [--days <n>]
  thinker proxy server create --name <n> --scheme <s> --host <h> --port <p> [--username <u>] [--password-stdin|--password-env <e>]
      [--enabled true|false] [--connect-timeout-ms <ms>] [--debug off|1h|24h|7d|forever] [--log-retention-days <n>] [body flags]
  thinker proxy server update <id|name> [same flags] [--no-auth] | thinker proxy server delete <id|name> --yes [--mode <m>] [--replace-with <id>]
  thinker proxy profile list | create --name <n> --hop <line> ... | update <id|name> [...] | delete <id|name> --yes
    (each --hop is one line, at most 6: <proxy-id>, direct, or balanced affinity:<id>,<id> / request:<id>,<id>
     with ?on_failure=next_member|next_line&no_session=request|agent|first; a proxy appears once per profile)
  thinker proxy assign list [--target-type <t>] | get <target-type> <target-id>
  thinker proxy assign set <target-type> <target-id> --mode inherit|global|direct|profile|proxy [--profile <id|name>] [--proxy <id|name>]

API keys (REST API, CLI and MCP; every use is logged)
  thinker key list | thinker key create --name <n> [--expires-days <d>] [--key-file <path>] (default: never expires)
  thinker key revoke <id|name> --yes

Alerts
  thinker alert list [--level <l>] [--category <c>] [--unread] [--page <n>] [--limit <n>]
  thinker alert read <alert-id> | thinker alert read-all [--level <l>] [--category <c>]

Limits (per agent: notify, block or both when a threshold is crossed)
  thinker limit list <agent> | thinker limit logs <agent>
  thinker limit create <agent> --metric tokens|cost --threshold <n> --period hour|day|week|month [--action notify|block|both] [--warnings 50,80,100]
  thinker limit update <limit-id> [--metric ...] [--threshold ...] [--period ...] [--action ...] [--warnings 50,80|none] [--active true|false]
  thinker limit delete <limit-id> --yes

Organizations (workspaces) and users
  thinker org list | create --name <n> | rename <id|name> --name <n> | delete <id|name> --yes
  thinker org retention get <id|name> | thinker org retention set <id|name> --days <n>|default
  thinker org members <id|name>
  thinker org member add <id|name> --email <e> [--name <n>] [--role owner|admin|member|viewer]
  thinker org member role <id|name> <user-id> --role <r> | thinker org member remove <id|name> <user-id> --yes
  thinker user list | create --email <e> --name <n> [--instance-admin] [--org <id|name> [--role <r>]]   (instance admins only)
  thinker user reset-password <id|email> --yes | thinker user set-admin <id|email> --enabled true|false
    (create and reset-password print a temporary password — hand it to the user, it is shown once)

Requests (paginated, mirrors the API: opaque cursor, one page per call)
  thinker requests get [--agent <name>] [--range <r>] [--status <s>] [--provider <p>] [--origin <o>] [--limit <1-200>] [--cursor <c>] [--full]

Agent skill (this CLI ships the operating guide it wants an agent to read)
  thinker skill show                                   (raw markdown on stdout, NOT JSON — like agent env)
  thinker skill install [--agents-dir | --project]      (writes <dir>/thinker-cli/SKILL.md; --agents-dir ~/.agents/skills,
                                                        --project ./.claude/skills; otherwise the detected agent
                                                        runtime's own skills dir, else ~/.claude/skills)

Run (key injection, 1Password-style)
  thinker run --agent <name> [--env <VAR>] -- <command...>
    Runs the command with the agent's key injected as THINKER_AGENT_KEY (or <VAR>) plus
    THINKER_AGENT_URL (already ends in /v1 — append /chat/completions directly).
    The key never crosses stdout or your transcript.

Environment: THINKER_URL, THINKER_API_KEY (overrides stored login)
Credentials are stored per-host in ~/.config/thinker/config.json (mode 0600).
With the server's own environment (inside the container, or docker run with its
env file) no login is needed: THINKER_ENCRYPTION_KEY mints a root token that acts
as the instance admin (THINKER_ROOT_USER=<email> picks another account).`;

export function resolveCommand(
  argv: readonly string[],
): { handler: Handler; key: string; rest: string[] } | null {
  for (let words = Math.min(3, argv.length); words >= 1; words--) {
    const key = argv.slice(0, words).join(' ');
    // hasOwnProperty guard: `key in COMMANDS` would also match prototype
    // members like "toString".
    const handler = Object.prototype.hasOwnProperty.call(COMMANDS, key) ? COMMANDS[key] : undefined;
    if (handler) return { handler, key, rest: argv.slice(words) };
  }
  return null;
}

export async function run(io: CliIo, argv: string[]): Promise<number> {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === 'help') {
    io.stdout(USAGE);
    return 0;
  }
  if (argv[0] === '--version') {
    io.stdout(JSON.stringify({ version: VERSION }));
    return 0;
  }
  const resolved = resolveCommand(argv);
  if (!resolved) {
    io.stdout(
      JSON.stringify(
        {
          error: 'unknown_command',
          message: `Unknown command: ${argv.join(' ')}`,
          hint: 'Run thinker --help',
        },
        null,
        2,
      ),
    );
    return 1;
  }
  try {
    const code = await resolved.handler(io, resolved.rest);
    const ok = (code ?? 0) === 0;
    // Only after a success: a failing command's stderr belongs to the failure.
    if (ok) skill.maybeNudgeSkill(io, resolved.key);
    return code ?? 0;
  } catch (error) {
    if (error instanceof CliError) {
      io.stdout(JSON.stringify(error.toJSON(), null, 2));
      return 1;
    }
    io.stdout(
      JSON.stringify(
        {
          error: 'internal_error',
          message: error instanceof Error ? error.message : String(error),
          hint: 'This is a thinker CLI bug — please report it',
        },
        null,
        2,
      ),
    );
    return 1;
  }
}

/**
 * Entry point used by bin/thinker.js — pure process wiring, excluded from
 * coverage like the backend's main.ts.
 */
/* istanbul ignore next */
export async function main(argv: string[]): Promise<number> {
  const io: CliIo = {
    env: process.env,
    fetchImpl: fetch,
    stdout: (line) => process.stdout.write(line + '\n'),
    stderr: (line) => process.stderr.write(line + '\n'),
    readStdin: async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) {
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks).toString('utf8');
    },
    isTTY: Boolean(process.stderr.isTTY),
    openBrowser: defaultOpenBrowser,
    readLine: (promptText) =>
      new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
        rl.question(promptText, (answer) => {
          rl.close();
          resolve(answer);
        });
      }),
    readSecret: (promptText) =>
      new Promise((resolve) => {
        process.stderr.write(promptText);
        const muted = new Writable({ write: (_c, _e, cb) => cb() });
        const rl = readline.createInterface({
          input: process.stdin,
          output: muted,
          terminal: true,
        });
        rl.question('', (answer) => {
          rl.close();
          process.stderr.write('\n');
          resolve(answer);
        });
      }),
  };
  return run(io, argv);
}
