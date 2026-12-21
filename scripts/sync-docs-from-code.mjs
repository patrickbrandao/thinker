#!/usr/bin/env node
/**
 * Keeps generated documentation snippets synchronized with canonical code
 * constants (`MAX_VIRTUAL_MODEL_FALLBACKS`, `SUBSCRIPTION_PROVIDER_CONFIGS`,
 * and `LOCAL_SERVER_TYPE_DEFAULTS`).
 *
 * Usage:
 *   node scripts/sync-docs-from-code.mjs          # update markers in place
 *   node scripts/sync-docs-from-code.mjs --check  # exit 1 if any marker drifts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGET_FILES = [
  'README.md',
  'docs/usuario/provedores-e-roteamento.md',
  'docs/providers/subscription-based-providers.md',
];

const PROVIDER_META = {
  openai: { name: 'OpenAI', url: 'https://openai.com' },
  anthropic: { name: 'Anthropic', url: 'https://www.anthropic.com' },
  copilot: { name: 'GitHub Copilot', url: 'https://github.com/features/copilot' },
  byteplus: { name: 'BytePlus', url: 'https://www.byteplus.com/en/activity/codingplan' },
  commandcode: { name: 'Command Code', url: 'https://commandcode.ai/studio' },
  'cline-pass': { name: 'ClinePass', url: 'https://app.cline.bot' },
  mistral: { name: 'Mistral', url: 'https://mistral.ai' },
  qwen: { name: 'Qwen', url: 'https://home.qwencloud.com/api-keys' },
  xiaomi: { name: 'Xiaomi MiMo', url: 'https://platform.xiaomimimo.com' },
  moonshot: { name: 'Moonshot', url: 'https://www.kimi.com/code/console' },
  zai: { name: 'Z.ai', url: 'https://z.ai' },
  gemini: { name: 'Google', url: 'https://ai.google.dev' },
  minimax: { name: 'MiniMax', url: 'https://www.minimax.io' },
  kiro: { name: 'Kiro', url: 'https://app.kiro.dev' },
  xai: { name: 'xAI', url: 'https://x.ai' },
  nous: { name: 'NousResearch', url: 'https://portal.nousresearch.com' },
  'ollama-cloud': { name: 'Ollama Cloud', url: 'https://ollama.com' },
  'opencode-go': { name: 'OpenCode Go', url: 'https://opencode.ai' },
  opencode: { name: 'OpenCode', url: 'https://opencode.ai' },
};

const AUTH_MODE_PT = {
  popup_oauth: 'OAuth (navegador)',
  device_code: 'Código de dispositivo',
  token: 'Token de assinatura',
  popup_paste: 'OAuth (copiar código)',
};

export function readMaxFallbacks(root = ROOT) {
  const src = fs.readFileSync(path.join(root, 'packages/shared/src/virtual-model.ts'), 'utf8');
  const match = src.match(/export const MAX_VIRTUAL_MODEL_FALLBACKS\s*=\s*(\d+)\s*;/);
  if (!match) throw new Error('Could not read MAX_VIRTUAL_MODEL_FALLBACKS');
  return Number(match[1]);
}

export function readLocalServerDefaults(root = ROOT) {
  const src = fs.readFileSync(
    path.join(root, 'packages/backend/src/common/constants/local-servers.ts'),
    'utf8',
  );
  const blockMatch = src.match(
    /export const LOCAL_SERVER_TYPE_DEFAULTS[\s\S]*?=\s*\{([\s\S]*?)\n\};/,
  );
  if (!blockMatch) throw new Error('Could not read LOCAL_SERVER_TYPE_DEFAULTS');
  const entries = [];
  const entryRe =
    /(\w+):\s*\{\s*type:\s*'([^']+)',\s*displayName:\s*'([^']+)',\s*env:\s*'([^']+)',\s*defaultPort:\s*(\d+),\s*healthPath:\s*'([^']+)',\s*modelsPath:\s*'([^']+)',?\s*\}/g;
  for (const m of blockMatch[1].matchAll(entryRe)) {
    entries.push({
      key: m[1],
      type: m[2],
      displayName: m[3],
      env: m[4],
      defaultPort: Number(m[5]),
      healthPath: m[6],
      modelsPath: m[7],
    });
  }
  if (entries.length === 0) throw new Error('No entries parsed from LOCAL_SERVER_TYPE_DEFAULTS');
  return entries;
}

export function readSubscriptionConfigs(root = ROOT) {
  const src = fs.readFileSync(
    path.join(root, 'packages/shared/src/subscription/configs.ts'),
    'utf8',
  );
  const blockMatch = src.match(
    /export const SUBSCRIPTION_PROVIDER_CONFIGS[\s\S]*?Object\.freeze\(\{([\s\S]*?)\n\}\);/,
  );
  if (!blockMatch) throw new Error('Could not read SUBSCRIPTION_PROVIDER_CONFIGS');
  const body = blockMatch[1];
  const starts = [...body.matchAll(/^  (?:'([^']+)'|([a-z0-9-]+)):\s*Object\.freeze\(\{/gm)];
  const configs = [];
  for (let i = 0; i < starts.length; i++) {
    const id = starts[i][1] ?? starts[i][2];
    const startIdx = starts[i].index;
    const endIdx = i + 1 < starts.length ? starts[i + 1].index : body.length;
    const chunk = body.slice(startIdx, endIdx);
    const label = chunk.match(/subscriptionLabel:\s*'([^']+)'/)?.[1] ?? id;
    const authMode = chunk.match(/subscriptionAuthMode:\s*'([^']+)'/)?.[1] ?? 'token';
    const hasKnownModels = /\bknownModels:\s*Object\.freeze\(/.test(chunk);
    const billedByUsage = /\bbilledByUsage:\s*true\b/.test(chunk);
    const hasKeyPlaceholder = /\bsubscriptionKeyPlaceholder:/.test(chunk);
    configs.push({ id, label, authMode, hasKnownModels, billedByUsage, hasKeyPlaceholder });
  }
  if (configs.length === 0) throw new Error('No entries parsed from SUBSCRIPTION_PROVIDER_CONFIGS');
  return configs;
}

export function buildGenerators(root = ROOT) {
  const maxFallbacks = readMaxFallbacks(root);
  const maxChain = maxFallbacks + 1;
  const maxCombined = maxChain * 2;
  const localServers = readLocalServerDefaults(root);
  const subscriptions = readSubscriptionConfigs(root);

  const subscriptionsTable = [
    '| Provedor | Plano | Autenticação | Catálogo de modelos |',
    '| --- | --- | --- | --- |',
    ...subscriptions.map((cfg) => {
      const meta = PROVIDER_META[cfg.id] ?? { name: cfg.id, url: null };
      const providerCell = meta.url ? `[${meta.name}](${meta.url})` : meta.name;
      const planCell = cfg.billedByUsage ? `${cfg.label} (por uso)` : cfg.label;
      let authCell = AUTH_MODE_PT[cfg.authMode] ?? cfg.authMode;
      if (cfg.authMode === 'device_code' && cfg.hasKeyPlaceholder) {
        authCell = 'Código de dispositivo ou chave de API';
      }
      const catalogCell = cfg.hasKnownModels ? 'Lista fixa' : 'Catálogo dinâmico do provedor';
      return `| ${providerCell} | ${planCell} | ${authCell} | ${catalogCell} |`;
    }),
  ].join('\n');

  const localPortsTable = [
    '| Tipo | Variável de pré-preenchimento | Porta padrão | Health | Modelos |',
    '| --- | --- | --- | --- | --- |',
    ...localServers.map(
      (srv) =>
        `| ${srv.displayName} | \`${srv.env}\` | \`${srv.defaultPort}\` | \`${srv.healthPath}\` | \`${srv.modelsPath}\` |`,
    ),
  ].join('\n');

  const map = {
    'max-fallbacks': String(maxFallbacks),
    'max-chain-models': String(maxChain),
    'max-combined-attempts': String(maxCombined),
    subscriptions: `\n${subscriptionsTable}\n`,
    'local-ports': `\n${localPortsTable}\n`,
  };
  for (const srv of localServers) {
    map[`local-port:${srv.type}`] = String(srv.defaultPort);
  }
  return map;
}

export function syncContent(content, generators) {
  const markerRe = /<!--\s*gen:([a-z0-9:_-]+)\s*-->([\s\S]*?)<!--\s*\/gen:\1\s*-->/g;
  const unknown = [];
  const next = content.replace(markerRe, (full, name) => {
    if (!(name in generators)) {
      unknown.push(name);
      return full;
    }
    return `<!-- gen:${name} -->${generators[name]}<!-- /gen:${name} -->`;
  });
  return { next, unknown };
}

export function runSync({ check = false, root = ROOT } = {}) {
  const generators = buildGenerators(root);
  const drifted = [];
  const unknownErrors = [];
  let matchedMarkers = 0;

  for (const rel of TARGET_FILES) {
    const abs = path.join(root, rel);
    const current = fs.readFileSync(abs, 'utf8');
    const count = (current.match(/<!--\s*gen:[a-z0-9:_-]+\s*-->/g) ?? []).length;
    matchedMarkers += count;
    const { next, unknown } = syncContent(current, generators);
    for (const name of unknown) unknownErrors.push(`${rel}: unknown generator "${name}"`);
    if (next !== current) {
      drifted.push(rel);
      if (!check) fs.writeFileSync(abs, next, 'utf8');
    }
  }

  return { drifted, unknownErrors, matchedMarkers };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const { drifted, unknownErrors, matchedMarkers } = runSync({ check });
  if (unknownErrors.length > 0) {
    console.error('sync-docs-from-code errors:');
    for (const e of unknownErrors) console.error(`  - ${e}`);
    process.exit(1);
  }
  if (matchedMarkers === 0) {
    console.error('sync-docs-from-code: no <!-- gen:... --> markers found');
    process.exit(1);
  }
  if (check && drifted.length > 0) {
    console.error(
      `Generated doc snippets are out of sync in: ${drifted.join(', ')}. Run "npm run docs:sync".`,
    );
    process.exit(1);
  }
  console.log(
    check
      ? `✓ generated doc snippets in sync (${matchedMarkers} markers across ${TARGET_FILES.length} files)`
      : `✓ synced ${matchedMarkers} generated doc markers (${drifted.length} file(s) updated)`,
  );
}
