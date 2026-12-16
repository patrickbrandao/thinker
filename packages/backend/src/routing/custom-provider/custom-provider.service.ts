import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Inject,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  CANONICAL_LOCAL_IDS,
  SHARED_PROVIDER_BY_ID_OR_ALIAS,
  deriveCustomProviderAlias,
  isReservedCustomProviderAlias,
  normalizeCustomProviderAlias,
  normalizeProviderName,
} from 'thinker-shared';
import { LOCAL_DEFAULT_CONTEXT_WINDOW, type AuthType } from 'thinker-shared';
import {
  CustomProvider,
  CustomProviderApiKind,
  CustomProviderModel,
  LocalManualField,
} from '../../entities/custom-provider.entity';
import type { TenantProvider } from '../../entities/tenant-provider.entity';
import { ProviderService } from '../routing-core/provider.service';
import { RoutingCacheService } from '../routing-core/routing-cache.service';
import {
  CreateCustomProviderDto,
  CUSTOM_PROVIDER_MODEL_LIMIT,
  UpdateCustomProviderDto,
} from '../dto/custom-provider.dto';
import { validatePublicUrl } from '../../common/utils/url-validation';
import { ssrfSafeFetch } from '../../common/utils/ssrf-safe-fetch';
import { decryptWithAny, getDecryptionSecrets } from '../../common/utils/crypto.util';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { ModelsDevSyncService } from '../../database/models-dev-sync.service';
import { IngestEventBusService } from '../../common/services/ingest-event-bus.service';
import { classifyProbeError } from './probe-error';
import { azureOpenAiV1Base, buildCustomEndpoint, googleApiRoot } from '../proxy/provider-endpoints';
import {
  defaultLocalServerConfig,
  invalidLocalServerConfigReason,
  localServerBaseUrl,
  localServerRootUrl,
  normalizePathPrefix,
  type LocalServerConfig,
  type LocalServerType,
} from '../../common/constants/local-servers';
import { samplingParams } from './local-model-facts';
import { providerTemplate, templateModel, type ProviderTemplate } from './provider-templates';
import { LocalProbeError, probeLocalServer, type LocalProbeResult } from './local-server-probe';
import { sameUrlOrigin } from '../provider-urls/provider-urls';

const PROBE_TIMEOUT_MS = 5000;

// Private and LAN destinations are a feature: operators point custom providers
// at Ollama, LM Studio or vLLM on their own network. Who may register one is
// THINKER_PROVIDER_PRIVATE_URLS (#78, common/utils/private-url-policy.ts); the
// controllers pass the caller's answer as `allowPrivate`. Cloud metadata
// endpoints stay blocked inside validatePublicUrl regardless, and every request
// to the URL goes through ssrfSafeFetch, which re-checks the address it
// actually connects to (DNS rebinding).
export interface CustomProviderUrlOptions {
  allowPrivate?: boolean;
  /** Whether the caller may redirect a stored credential to a different host (owner / instance admin). */
  canRedirectCredential?: boolean;
}

function urlPolicy(opts: CustomProviderUrlOptions): { allowPrivate: boolean } {
  return { allowPrivate: opts.allowPrivate ?? true };
}

/**
 * OpenAI-compatible `/v1/models` endpoints return every model the server
 * knows about — including embedding / reranker / moderation models that
 * can't serve `/v1/chat/completions`. LM Studio silently redirects chat
 * calls to its loaded LLM, masking the problem; strict OpenAI-compatible
 * servers reject the call with 400. Either way, surfacing embedders in
 * the routing UI is misleading, so we filter them out at probe time.
 */
const EMBEDDING_MODEL_PATTERN =
  /(?:^|[\/_\-])embed(?:ding|dings|ed)?(?:[\/_\-]|$)|text[_\-]embedding|embedder|reranker|moderation/i;

export function isEmbeddingModel(id: string): boolean {
  return EMBEDDING_MODEL_PATTERN.test(id);
}

/**
 * The connection that stands for a custom provider when a caller names none:
 * the first active row by priority, which is the key the proxy forwards an
 * unpinned route with. Inactive rows only count when nothing is active.
 */
export function primaryCustomConnection(
  rows: readonly TenantProvider[],
  providerKey: string,
): TenantProvider | undefined {
  return rows
    .filter((r) => r.provider === providerKey)
    .sort(
      (a, b) =>
        Number(b.is_active) - Number(a.is_active) ||
        a.priority - b.priority ||
        a.id.localeCompare(b.id),
    )[0];
}

/**
 * A custom provider whose display name resolves to a canonical local
 * runner (Ollama, LM Studio) belongs under the Local tab, not API Keys.
 * Used to stamp `auth_type: 'local'` on the companion tenant_providers row
 * so messages routed through it carry the grey-house badge in the UI.
 */
export function isLocalCustomProviderName(name: string): boolean {
  const normalized = normalizeProviderName(name);
  const shared =
    SHARED_PROVIDER_BY_ID_OR_ALIAS.get(normalized) ??
    SHARED_PROVIDER_BY_ID_OR_ALIAS.get(name) ??
    SHARED_PROVIDER_BY_ID_OR_ALIAS.get(name.toLowerCase());
  return !!shared && CANONICAL_LOCAL_IDS.has(shared.id);
}

/**
 * Trim surrounding whitespace and trailing slashes without a regex, to avoid
 * polynomial backtracking on adversarial input (CodeQL js/polynomial-redos).
 */
function trimBaseUrl(baseUrl: string): string {
  const s = baseUrl.trim();
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47 /* '/' */) end--;
  return s.slice(0, end);
}

/** Where each wire protocol lists its models. `trimmed` has no trailing slash. */
function probeModelsUrl(trimmed: string, apiKind: CustomProviderApiKind): string {
  if (apiKind === 'anthropic') return `${trimmed}/v1/models`;
  if (apiKind === 'google') return `${googleApiRoot(trimmed)}/v1beta/models?pageSize=1000`;
  if (apiKind === 'azure') return `${azureOpenAiV1Base(trimmed)}/models`;
  return `${trimmed}/models`;
}

/** Headers a provider's key must never be sent in: they belong to the transport. */
const RESERVED_AUTH_HEADERS = new Set([
  'host',
  'content-type',
  'content-length',
  'transfer-encoding',
  'connection',
  'cookie',
  'accept',
  'accept-encoding',
  'user-agent',
]);

/** A stored `auth_header`: null for the default, else the scheme or header name. */
export function normalizeAuthHeader(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (RESERVED_AUTH_HEADERS.has(lower)) {
    throw new BadRequestException(`auth_header cannot be "${trimmed}"`);
  }
  if (lower === 'bearer' || lower === 'authorization-key') return lower;
  if (lower === 'authorization') return 'bearer';
  return trimmed;
}

function authTypeForCustomProvider(name: string, localType?: LocalServerType | null): AuthType {
  return localType || isLocalCustomProviderName(name) ? 'local' : 'api_key';
}

/**
 * Full settings of a local server: the type's defaults, then the stored
 * settings, then the submitted ones. Throws a 400 when the result is unusable.
 */
export function resolveLocalServerConfig(
  type: LocalServerType,
  submitted?: Partial<LocalServerConfig> | null,
  current?: LocalServerConfig | null,
): LocalServerConfig {
  const merged: LocalServerConfig = {
    ...defaultLocalServerConfig(type),
    ...(current ?? {}),
    ...Object.fromEntries(Object.entries(submitted ?? {}).filter(([, v]) => v !== undefined)),
  };
  merged.host = merged.host.trim();
  merged.path_prefix = normalizePathPrefix(merged.path_prefix);
  const reason = invalidLocalServerConfigReason(merged);
  if (reason) throw new BadRequestException(`Invalid server settings: ${reason}`);
  return merged;
}

/** The per-model facts of a local server, cleaned of anything a client made up. */
function localModelFields(model: CustomProviderModel): Partial<CustomProviderModel> {
  const unsupported = model.unsupported?.filter((c) => !model.capabilities?.includes(c));
  const params = samplingParams(model.params);
  return {
    ...(model.capabilities?.length ? { capabilities: [...model.capabilities] } : {}),
    ...(unsupported?.length ? { unsupported } : {}),
    ...(model.reasoning && model.capabilities?.includes('reasoning')
      ? { reasoning: model.reasoning }
      : {}),
    ...(params ? { params } : {}),
    ...(model.output_modalities?.length
      ? { output_modalities: [...new Set(model.output_modalities)] }
      : {}),
    ...(model.context_source && model.context_window !== undefined
      ? { context_source: model.context_source }
      : {}),
    ...(model.manual ? { manual: [...new Set(model.manual)] } : {}),
  };
}

/** Fields a client that does not say so changed by hand. */
function typedFields(
  model: CustomProviderModel,
  known: CustomProviderModel,
): LocalManualField[] | undefined {
  const typed = new Set(known.manual ?? []);
  if (model.context_window !== undefined && model.context_window !== known.context_window) {
    typed.add('context_window');
  }
  const same = (a: readonly string[] = [], b: readonly string[] = []) =>
    a.length === b.length && a.every((c) => b.includes(c));
  if (model.capabilities && !same(model.capabilities, known.capabilities)) {
    typed.add('capabilities');
  }
  if (typed.size === 0) return known.manual;
  // A row older than `manual`: its window may have been typed too.
  if (
    known.manual === undefined &&
    known.context_window !== undefined &&
    known.context_window !== LOCAL_DEFAULT_CONTEXT_WINDOW
  ) {
    typed.add('context_window');
  }
  return [...typed];
}

/**
 * A client that edits the model list without sending the probed facts back
 * (an older script, the CLI) does not erase them.
 */
function withStoredFacts(
  models: readonly CustomProviderModel[],
  stored: readonly CustomProviderModel[] | null,
): CustomProviderModel[] {
  const byName = new Map((stored ?? []).map((m) => [m.model_name, m]));
  return models.map((model) => {
    const known = byName.get(model.model_name);
    if (!known) return model;
    return {
      ...model,
      unsupported: model.unsupported ?? known.unsupported,
      reasoning: model.reasoning ?? known.reasoning,
      params: model.params ?? known.params,
      output_modalities: model.output_modalities ?? known.output_modalities,
      manual: model.manual ?? typedFields(model, known),
      context_source:
        model.context_source ??
        (model.context_window === known.context_window ? known.context_source : undefined),
    };
  });
}

const ALIAS_UNIQUE_INDEX = 'IDX_custom_providers_tenant_alias';
const NAME_UNIQUE_INDEX = 'IDX_custom_providers_tenant_name';
const PG_UNIQUE_VIOLATION = '23505';

/**
 * Two requests can both pass the in-memory alias check and race to the
 * partial unique index. TypeORM copies the pg error's `code` and
 * `constraint` onto the QueryFailedError it throws, so the loser is
 * recognisable and gets the same 409 the pre-check would have produced.
 */
function isUniqueViolation(err: unknown, index: string): boolean {
  const pg = err as { code?: unknown; constraint?: unknown } | null;
  return pg?.code === PG_UNIQUE_VIOLATION && pg.constraint === index;
}

function isAliasUniqueViolation(err: unknown): boolean {
  return isUniqueViolation(err, ALIAS_UNIQUE_INDEX);
}

/** Same race as the alias, on the (tenant_id, LOWER(name)) index. */
function isNameUniqueViolation(err: unknown): boolean {
  return isUniqueViolation(err, NAME_UNIQUE_INDEX);
}

@Injectable()
export class CustomProviderService {
  private readonly logger = new Logger(CustomProviderService.name);

  constructor(
    @InjectRepository(CustomProvider)
    private readonly repo: Repository<CustomProvider>,
    private readonly providerService: ProviderService,
    private readonly routingCache: RoutingCacheService,
    private readonly pricingCache: ModelPricingCacheService,
    private readonly eventBus: IngestEventBusService,
    @Optional()
    @Inject(ModelsDevSyncService)
    private readonly modelsDevSync: ModelsDevSyncService | null = null,
  ) {}

  /**
   * Providers of the models.dev catalog that can be added as custom providers.
   * Reads what the sync (or the build snapshot) already loaded; never fetches.
   */
  listTemplates(): ProviderTemplate[] {
    return (this.modelsDevSync?.listCatalogProviders() ?? [])
      .flatMap((p) => providerTemplate(p) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * One template with its models. `azure` carries no base URL (each resource
   * has its own): its models are the ones a deployment can serve.
   */
  getTemplate(id: string) {
    const provider = this.modelsDevSync?.getCatalogProvider(id);
    const template = provider ? providerTemplate(provider) : null;
    if (!provider || (!template && id !== 'azure')) {
      throw new NotFoundException('Provider template not found');
    }
    return {
      ...(template ?? {
        id,
        name: provider.name,
        base_url: null,
        api_kind: 'azure' as const,
        doc_url: null,
        model_count: provider.modelCount,
      }),
      models: this.modelsDevSync!.getCatalogModels(id)
        .filter((m) => m.id.length <= 100)
        .slice(0, CUSTOM_PROVIDER_MODEL_LIMIT)
        .map(templateModel),
    };
  }

  /**
   * Custom providers are tenant-global, so a create/update/delete from one agent
   * changes the list every other agent sees. Emit a `routing` SSE so
   * already-open clients (sibling agents, other tabs) drop their cached
   * custom-provider list instead of showing stale data until a full reload.
   * The bus is tenant-keyed; the acting user's id rides along as attribution.
   */
  private notifyChange(tenantId: string, actorUserId?: string | null): void {
    this.eventBus.emit(tenantId, 'routing', actorUserId);
  }

  /**
   * Reject an explicit alias that would shadow a built-in provider route or
   * another custom provider of the tenant (case-insensitive, like the name).
   */
  private assertAliasAvailable(
    alias: string,
    allForTenant: CustomProvider[],
    excludeId?: string,
  ): void {
    if (isReservedCustomProviderAlias(alias)) {
      throw new BadRequestException(`Alias "${alias}" is reserved for a built-in provider`);
    }
    const dup = allForTenant.find((r) => r.id !== excludeId && r.alias?.toLowerCase() === alias);
    if (dup) {
      throw new ConflictException(`Alias "${alias}" is already used by "${dup.name}"`);
    }
  }

  /** Default alias for a new provider: derived from the name, or none when taken. */
  private defaultAlias(name: string, allForTenant: CustomProvider[]): string | null {
    const derived = deriveCustomProviderAlias(name);
    if (!derived) return null;
    return allForTenant.some((r) => r.alias?.toLowerCase() === derived) ? null : derived;
  }

  /** Provider key used in TenantProvider tables. */
  static providerKey(id: string): string {
    return `custom:${id}`;
  }

  /** The primary connection of one custom provider (see primaryCustomConnection). */
  async primaryConnection(tenantId: string, id: string): Promise<TenantProvider | undefined> {
    return primaryCustomConnection(
      await this.providerService.getProviders(tenantId),
      CustomProviderService.providerKey(id),
    );
  }

  /** Unique model name for model lookups. */
  static modelKey(id: string, modelName: string): string {
    return `custom:${id}/${modelName}`;
  }

  /** Strip the custom prefix to get the raw model name for upstream API. */
  static rawModelName(prefixedName: string): string {
    const slash = prefixedName.indexOf('/');
    return slash !== -1 ? prefixedName.substring(slash + 1) : prefixedName;
  }

  /** Check if a provider key is a custom provider. */
  static isCustom(provider: string): boolean {
    return provider.startsWith('custom:');
  }

  /** Extract the custom provider UUID from a provider key. */
  static extractId(providerKey: string): string {
    return providerKey.replace('custom:', '');
  }

  /**
   * If `name` matches a `tileOnly: true` canonical provider from the shared
   * registry (llama.cpp → `llamacpp`, LM Studio → `lmstudio`), return that
   * canonical id. Otherwise return null. Used to surface tile-connected
   * local servers as first-class providers in user-visible columns
   * (`agent_messages.provider` / `.model`, dashboard aggregations) even
   * though they're physically stored in `custom_providers`.
   */
  static canonicalTileIdForName(name: string): string | null {
    const entry = SHARED_PROVIDER_BY_ID_OR_ALIAS.get(normalizeProviderName(name));
    return entry?.tileOnly ? entry.id : null;
  }

  /**
   * Rewrite a `(provider, model)` pair for the agent_messages log. When the
   * pair resolves to a tile-connected canonical provider, substitute the
   * canonical id so the DB / dashboard never exposes the internal
   * `custom:<uuid>` key. Passthrough for every other case (non-custom
   * providers, and user-defined custom providers that don't match a
   * tile-only canonical).
   */
  // Overloads: narrow the output model type to whatever nullability the
  // caller passed in for the input model. When `model` is a non-null
  // string the rewrite path can only ever produce a non-null string, so
  // downstream call sites don't need defensive `?? model` fallbacks.
  async canonicalizeAgentMessageKeys(
    tenantId: string,
    provider: string | null | undefined,
    model: string,
  ): Promise<{ provider: string | null; model: string }>;
  async canonicalizeAgentMessageKeys(
    tenantId: string,
    provider: string | null | undefined,
    model: string | null | undefined,
  ): Promise<{ provider: string | null; model: string | null }>;
  async canonicalizeAgentMessageKeys(
    tenantId: string,
    provider: string | null | undefined,
    model: string | null | undefined,
  ): Promise<{ provider: string | null; model: string | null }> {
    const providerIsCustom = !!provider && CustomProviderService.isCustom(provider);
    const modelMatch = model?.match(/^custom:([^/]+)\//);
    if (!providerIsCustom && !modelMatch) {
      return { provider: provider ?? null, model: model ?? null };
    }

    // Pick the UUID to look up: prefer the provider string, fall back to
    // the `custom:<uuid>/` prefix on the model (fallback_from_model is the
    // only place where we see a custom model without a matching provider
    // on the same row).
    const cpId = providerIsCustom
      ? CustomProviderService.extractId(provider!)
      : (modelMatch?.[1] ?? null);
    if (!cpId) return { provider: provider ?? null, model: model ?? null };

    const rows = await this.list(tenantId);
    const row = rows.find((r) => r.id === cpId);
    if (!row) return { provider: provider ?? null, model: model ?? null };

    // Local servers keep their own key: several servers of one type must stay
    // apart in logs and dashboards.
    const canonical = row.local_type
      ? null
      : CustomProviderService.canonicalTileIdForName(row.name);
    if (!canonical) return { provider: provider ?? null, model: model ?? null };

    const rewrittenProvider = providerIsCustom ? canonical : (provider ?? null);
    const rewrittenModel =
      model && model.startsWith(`custom:${cpId}/`)
        ? `${canonical}/${CustomProviderService.rawModelName(model)}`
        : (model ?? null);
    return { provider: rewrittenProvider, model: rewrittenModel };
  }

  async list(tenantId: string): Promise<CustomProvider[]> {
    const cached = this.routingCache.getCustomProviders(tenantId);
    if (cached) return cached;

    const result = await this.repo.find({ where: { tenant_id: tenantId } });
    this.routingCache.setCustomProviders(tenantId, result);
    return result;
  }

  async create(
    tenantId: string,
    dto: CreateCustomProviderDto,
    createdByUserId?: string | null,
    urlOpts: CustomProviderUrlOptions = {},
  ): Promise<CustomProvider> {
    // Use case-insensitive comparison to match the DB unique index on
    // (tenant_id, LOWER(name)) — an exact findOne would miss "My Provider"
    // vs "my provider" and fall through to a raw constraint 500.
    const allForTenant = await this.repo.find({ where: { tenant_id: tenantId } });
    const existing = allForTenant.find((r) => r.name.toLowerCase() === dto.name.toLowerCase());
    if (existing) {
      throw new ConflictException(`Custom provider "${dto.name}" already exists`);
    }

    // An omitted alias gets a default derived from the name, silently left
    // empty when that default is unusable or taken — the user can set one
    // later. An explicit alias (including null, meaning "none") is honoured
    // as sent and validated like the name is.
    const alias =
      dto.alias === undefined
        ? this.defaultAlias(dto.name, allForTenant)
        : normalizeCustomProviderAlias(dto.alias);
    if (alias && dto.alias !== undefined) this.assertAliasAvailable(alias, allForTenant);

    const localType = dto.local_type ?? null;
    if (localType && dto.base_url !== undefined) {
      throw new BadRequestException('A local server takes local_config, not base_url');
    }
    const localConfig = localType ? resolveLocalServerConfig(localType, dto.local_config) : null;
    const baseUrl = localConfig ? localServerBaseUrl(localConfig) : dto.base_url;
    try {
      await validatePublicUrl(baseUrl, urlPolicy(urlOpts));
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const id = randomUUID();
    const provKey = CustomProviderService.providerKey(id);

    const cp = Object.assign(new CustomProvider(), {
      id,
      tenant_id: tenantId,
      created_by_user_id: createdByUserId ?? null,
      name: dto.name,
      alias,
      base_url: baseUrl,
      // What the private-URL policy allowed the registrant: checked again at
      // every connection, so a later DNS change cannot reach the LAN.
      allow_private_destination: urlPolicy(urlOpts).allowPrivate,
      // Local servers speak OpenAI Chat Completions under `/v1`.
      api_kind: localType ? 'openai' : (dto.api_kind ?? 'openai'),
      auth_header: localType ? null : normalizeAuthHeader(dto.auth_header),
      decision_api_format: dto.decision_api_format ?? null,
      decision_path: dto.decision_path ?? null,
      local_type: localType,
      local_config: localConfig,
      models: this.enrichCustomProviderModels(dto.name, dto.models, {
        local: !!localType,
        azure: !localType && dto.api_kind === 'azure',
      }),
      created_at: new Date().toISOString(),
    });
    // A custom provider is two rows that must exist together: the
    // custom_providers config row and its companion tenant_providers row
    // (provider = 'custom:<id>', FK-backed via the generated
    // custom_provider_id column). Insert both in ONE transaction so a failed
    // companion insert can't strand a custom_providers row that squats the
    // name while being invisible to routing.
    //
    // Inside the transaction: create TenantProvider + enable it for every
    // owned agent (custom providers are tenant-global). When the display name
    // resolves to Ollama / LM Studio we tag the row `'local'` so routed
    // messages carry the grey-house badge and the row shows up under the
    // Local tab. A null agentId tells the provider service the change is
    // tenant-global rather than tied to one agent.
    try {
      await this.repo.manager.transaction(async (manager) => {
        await manager.getRepository(CustomProvider).insert(cp);
        await this.providerService.upsertProvider(
          null,
          tenantId,
          provKey,
          dto.apiKey,
          authTypeForCustomProvider(dto.name, localType),
          undefined,
          undefined,
          createdByUserId,
          manager,
        );
      });
    } catch (err) {
      if (isAliasUniqueViolation(err)) {
        throw new ConflictException(`Alias "${alias}" is already used by another provider`);
      }
      if (isNameUniqueViolation(err)) {
        throw new ConflictException(`Custom provider "${dto.name}" already exists`);
      }
      throw err;
    }

    // Rebuild the shared pricing cache so the proxy can compute cost for
    // requests routed to this custom provider's models immediately (without
    // waiting for the daily 5am reload).
    await this.pricingCache.reload();

    this.notifyChange(tenantId, createdByUserId);
    return cp;
  }

  async update(
    id: string,
    tenantId: string,
    dto: UpdateCustomProviderDto,
    actorUserId?: string | null,
    urlOpts: CustomProviderUrlOptions = {},
  ): Promise<CustomProvider> {
    const cp = await this.repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!cp) {
      throw new NotFoundException('Custom provider not found');
    }

    const previousName = cp.name;
    if (dto.name !== undefined && dto.name !== cp.name) {
      // Use case-insensitive comparison to match the DB unique index on
      // (tenant_id, LOWER(name)) so "My Provider" → "my provider" returns
      // a ConflictException instead of hitting a raw DB constraint 500.
      const allForTenant = await this.repo.find({ where: { tenant_id: tenantId } });
      const dup = allForTenant.find(
        (r) => r.id !== id && r.name.toLowerCase() === dto.name!.toLowerCase(),
      );
      if (dup) {
        throw new ConflictException(`Custom provider "${dto.name}" already exists`);
      }
      cp.name = dto.name;
    }

    // Renaming never touches the alias: client configs carry
    // `<alias>/<model>` and must survive a display-name change. Only an
    // explicit alias field changes it (null or '' clears it).
    if (dto.alias !== undefined) {
      const alias = normalizeCustomProviderAlias(dto.alias);
      if (alias && alias !== cp.alias) {
        const allForTenant = await this.repo.find({ where: { tenant_id: tenantId } });
        this.assertAliasAvailable(alias, allForTenant, id);
      }
      cp.alias = alias;
    }

    // A local server's URL is always derived from its settings.
    if (cp.local_type && dto.base_url !== undefined) {
      throw new BadRequestException('Change a local server through local_config, not base_url');
    }
    if (!cp.local_type && dto.local_config !== undefined) {
      throw new BadRequestException('local_config only applies to local servers');
    }
    let nextBaseUrl = dto.base_url;
    if (cp.local_type && dto.local_config !== undefined) {
      cp.local_config = resolveLocalServerConfig(cp.local_type, dto.local_config, cp.local_config);
      nextBaseUrl = localServerBaseUrl(cp.local_config);
    }
    if (nextBaseUrl !== undefined) {
      if (
        urlOpts.canRedirectCredential === false &&
        !sameUrlOrigin(cp.base_url, nextBaseUrl) &&
        !('apiKey' in dto)
      ) {
        const providerKey = CustomProviderService.providerKey(id);
        const connections = await this.providerService.getProviders(tenantId);
        const hasStoredKey = connections.some(
          (c) => c.provider === providerKey && Boolean(c.api_key_encrypted),
        );
        if (hasStoredKey) {
          throw new ForbiddenException(
            'Only the organization owner or an instance admin can redirect the base URL of a custom provider with a stored key',
          );
        }
      }
      try {
        await validatePublicUrl(nextBaseUrl, urlPolicy(urlOpts));
      } catch (err) {
        throw new BadRequestException((err as Error).message);
      }
      cp.base_url = nextBaseUrl;
      cp.allow_private_destination = urlPolicy(urlOpts).allowPrivate;
    }

    if (dto.api_kind !== undefined && !cp.local_type) {
      cp.api_kind = dto.api_kind;
    }
    if (dto.auth_header !== undefined && !cp.local_type) {
      cp.auth_header = normalizeAuthHeader(dto.auth_header);
    }
    if (dto.decision_api_format !== undefined) cp.decision_api_format = dto.decision_api_format;
    if (dto.decision_path !== undefined) cp.decision_path = dto.decision_path;

    if (dto.models !== undefined) {
      cp.models = this.enrichCustomProviderModels(
        cp.name,
        cp.local_type ? withStoredFacts(dto.models, cp.models) : dto.models,
        { local: !!cp.local_type, azure: cp.api_kind === 'azure' },
      );
    }

    try {
      // Models not edited here are left out: a refresh may have updated them
      // since this row was read.
      const { models } = cp;
      if (dto.models === undefined) delete (cp as Partial<CustomProvider>).models;
      await this.repo.save(cp);
      cp.models = models;
    } catch (err) {
      if (isAliasUniqueViolation(err)) {
        throw new ConflictException(`Alias "${cp.alias}" is already used by another provider`);
      }
      if (isNameUniqueViolation(err)) {
        throw new ConflictException(`Custom provider "${cp.name}" already exists`);
      }
      throw err;
    }
    // Fans out to the discovered-model cache of every agent in the tenant, so
    // an alias or model-list edit shows in /v1/models on the next request.
    this.routingCache.invalidateTenant(tenantId);

    // Reload pricing cache when the model list changes so explicit routes to
    // these models have fresh cost metadata.
    if (dto.models !== undefined) {
      await this.pricingCache.reload();
    }

    // Retag auth_type when the name changes categories (freeform ↔ canonical
    // local). This path fires even without an apiKey update because renaming
    // "LM Studio" to "My Home Server" should move the row off the Local tab,
    // and the reverse should light up the grey-house badge.
    const nextAuthType = authTypeForCustomProvider(cp.name, cp.local_type);
    const nameCategoryChanged =
      previousName !== cp.name &&
      authTypeForCustomProvider(previousName, cp.local_type) !== nextAuthType;

    // Flip auth_type in place first, so the rows keep their stored keys and
    // tier overrides. Going through upsertProvider alone would insert a second
    // row, since the unique index is keyed on (tenant_id, provider, auth_type).
    if (nameCategoryChanged) {
      await this.providerService.retagAuthType(
        null,
        tenantId,
        CustomProviderService.providerKey(id),
        nextAuthType,
      );
    }

    // Update API key if explicitly provided, under the auth_type derived from
    // the (possibly renamed) display name. Pin the write to the primary
    // connection: the unlabeled path matches a row named 'Default' and would
    // add a second connection once the primary one has been renamed.
    // An empty or null key removes the stored one (keyless local servers).
    if ('apiKey' in dto && !dto.apiKey?.trim()) {
      const primary = await this.primaryConnection(tenantId, id);
      if (primary) await this.providerService.clearApiKey(tenantId, primary.id);
    } else if ('apiKey' in dto) {
      const primary = await this.primaryConnection(tenantId, id);
      await this.providerService.upsertProvider(
        null,
        tenantId,
        CustomProviderService.providerKey(id),
        dto.apiKey ?? undefined,
        nextAuthType,
        undefined,
        primary?.label,
        actorUserId,
      );
    }

    // The stream warm-up override (#244) lives on the primary connection,
    // the row the proxy selects. Undefined leaves it alone; null clears it.
    if (dto.stream_warmup_ms !== undefined) {
      const primary = await this.primaryConnection(tenantId, id);
      if (primary) {
        await this.providerService.setStreamWarmup(tenantId, primary.id, dto.stream_warmup_ms);
        this.routingCache.invalidateTenant(tenantId);
      }
    }
    if (dto.stream_idle_timeout_ms !== undefined) {
      const primary = await this.primaryConnection(tenantId, id);
      if (primary) {
        await this.providerService.setStreamIdleTimeout(
          tenantId,
          primary.id,
          dto.stream_idle_timeout_ms,
        );
        this.routingCache.invalidateTenant(tenantId);
      }
    }

    this.notifyChange(tenantId, actorUserId);
    return cp;
  }

  async remove(tenantId: string, id: string, actorUserId?: string | null): Promise<void> {
    const cp = await this.repo.findOne({ where: { id, tenant_id: tenantId } });
    if (!cp) {
      throw new NotFoundException('Custom provider not found');
    }

    const provKey = CustomProviderService.providerKey(id);

    // Tear down both rows in ONE transaction so a failure between them can't
    // leave a custom provider listed without its companion tenant_providers row
    // (or vice versa). The DB-level FK on tenant_providers.custom_provider_id
    // additionally cascade-deletes any companion row the application pass
    // missed once the custom_providers row goes.
    await this.repo.manager.transaction(async (manager) => {
      // Remove the tenant-global TenantProvider. ProviderService blocks removal
      // while any explicit routes still point at this custom provider.
      // A null agentId tells the provider service the removal is tenant-global.
      try {
        await this.providerService.removeProvider(
          null,
          tenantId,
          provKey,
          undefined,
          undefined,
          manager,
        );
      } catch (err) {
        // Provider may not exist if creation partially failed; every other
        // failure (notably "provider is still routed") must block deletion.
        if (!(err instanceof NotFoundException)) throw err;
      }

      // Delete CustomProvider row
      await manager.getRepository(CustomProvider).remove(cp);
    });

    // Drop the now-deleted provider from the tenant-scoped custom-provider cache
    // so a subsequent list() doesn't serve it from a warm cache (mirrors update).
    this.routingCache.invalidateTenant(tenantId);

    // Drop stale pricing entries for this provider's models from the cache.
    await this.pricingCache.reload();

    this.notifyChange(tenantId, actorUserId);
  }

  async getById(id: string, tenantId: string): Promise<CustomProvider | null> {
    // Tenant-scoped to match list/update/remove — a bare `{ id }` lookup would
    // let one tenant read another's custom provider row if a caller ever passed
    // an attacker-controlled id. No in-repo callers today; scoped defensively.
    return this.repo.findOne({ where: { id, tenant_id: tenantId } });
  }

  /**
   * Probes the `/models` endpoint of a custom provider and returns the
   * discovered model IDs. Used by the "Fetch models" button in the form so
   * users don't have to type each model name by hand. Both OpenAI's
   * `GET {base}/models` and Anthropic's `GET {base}/v1/models` return a
   * `{ data: [{ id }] }` shape — we only need to vary the path and the
   * auth header scheme.
   */
  async probeModels(
    baseUrl: string,
    apiKey?: string,
    apiKind: CustomProviderApiKind = 'openai',
    providerName?: string,
    urlOpts: CustomProviderUrlOptions = {},
    authHeader?: string | null,
  ): Promise<CustomProviderModel[]> {
    try {
      await validatePublicUrl(baseUrl, urlPolicy(urlOpts));
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const trimmed = trimBaseUrl(baseUrl);
    const url = probeModelsUrl(trimmed, apiKind);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const headers = buildCustomEndpoint(
        trimmed,
        apiKind,
        undefined,
        normalizeAuthHeader(authHeader),
      ).buildHeaders(apiKey ?? '');
      if (!apiKey) {
        for (const name of Object.keys(headers)) {
          if (/^(authorization|x-api-key|api-key|x-goog-api-key)$/i.test(name)) {
            delete headers[name];
          }
        }
      }
      // User-controlled URL is intentional here — this endpoint exists to
      // connect to operator-chosen LLM servers. validatePublicUrl() above is
      // the early check and ssrfSafeFetch pins the connection to a validated
      // address: cloud metadata is always blocked; private and LAN hosts are
      // allowed by design (local models). `redirect: 'error'`
      // ensures a hostile server can't redirect the probe to a destination
      // that would bypass validation.
      // codeql[js/request-forgery]
      const res = await ssrfSafeFetch(
        url,
        { headers, signal: controller.signal, redirect: 'error' },
        urlPolicy(urlOpts),
      );
      if (!res.ok) {
        throw new BadRequestException(classifyProbeError({ url, status: res.status }).message);
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new BadRequestException(classifyProbeError({ url, contentType }).message);
      }
      const body = (await res.json()) as {
        data?: { id?: string }[];
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const items =
        apiKind === 'google'
          ? (body?.models ?? [])
              .filter((m) => m.supportedGenerationMethods?.includes('generateContent') !== false)
              .map((m) => ({ id: m.name?.replace(/^models\//, '') }))
          : (body?.data ?? []);
      const filtered = items.filter(
        (m): m is { id: string } =>
          typeof m.id === 'string' && m.id.length > 0 && !isEmbeddingModel(m.id),
      );
      return this.enrichCustomProviderModels(
        providerName,
        filtered.map((m) => ({ model_name: m.id })),
        { defaultContextWindow: false, azure: apiKind === 'azure' },
      );
    } catch (err) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(classifyProbeError({ url, error: err as Error }).message);
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * Test a local server with its own software's endpoints (see
   * local-server-probe.ts) and list its chat models. Same URL policy as
   * `probeModels`: validated up front, then every request pinned through
   * ssrfSafeFetch with redirects refused.
   */
  async probeLocal(
    type: LocalServerType,
    config: LocalServerConfig,
    apiKey?: string,
    urlOpts: CustomProviderUrlOptions = {},
  ): Promise<LocalProbeResult> {
    try {
      await validatePublicUrl(localServerRootUrl(config), urlPolicy(urlOpts));
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    try {
      // codeql[js/request-forgery] — operator-chosen local server, see probeModels.
      return await probeLocalServer(type, config, apiKey, (url, init) =>
        ssrfSafeFetch(url, init, urlPolicy(urlOpts)),
      );
    } catch (err) {
      if (err instanceof LocalProbeError) throw new BadRequestException(err.message);
      throw err;
    }
  }

  /**
   * Decrypt the stored API key of an existing custom provider for a single
   * server-side probe. The edit form never has the plaintext key (list() only
   * exposes `has_api_key:bool`), so "Fetch models" relies on this when the
   * user hasn't re-typed one.
   *
   * The key is only released for the endpoint it was saved for: the row is
   * loaded tenant-scoped, and the submitted base URL (after trimming) and
   * api_kind must match the stored ones. Otherwise any credential holder
   * could point the probe at their own server and receive the key.
   * Returns undefined on any miss so the caller probes without a key.
   */
  /** Primary `tenant_providers.id` for an existing custom provider, or null when missing. */
  async primaryConnectionId(tenantId: string, providerId: string): Promise<string | null> {
    const row = await this.primaryConnection(tenantId, providerId);
    return row?.id ?? null;
  }

  async loadStoredApiKey(
    tenantId: string,
    providerId: string,
    baseUrl: string,
    apiKind: CustomProviderApiKind = 'openai',
  ): Promise<string | undefined> {
    const cp = await this.getById(providerId, tenantId);
    if (!cp) return undefined;
    if (trimBaseUrl(cp.base_url) !== trimBaseUrl(baseUrl) || cp.api_kind !== apiKind) {
      return undefined;
    }
    const row = await this.primaryConnection(tenantId, providerId);
    if (!row?.api_key_encrypted) return undefined;
    try {
      return decryptWithAny(row.api_key_encrypted, getDecryptionSecrets()).plaintext;
    } catch (err) {
      this.logger.warn(
        `Could not decrypt the stored API key of custom provider ${providerId}; probing without it: ${(err as Error).message}`,
      );
      return undefined;
    }
  }

  private enrichCustomProviderModels(
    providerName: string | undefined,
    models: readonly CustomProviderModel[],
    options: { defaultContextWindow?: boolean; local?: boolean; azure?: boolean } = {},
  ): CustomProviderModel[] {
    // Local inference is never billed: prices are pinned to zero whatever the
    // client sent, and no catalogue price is looked up.
    if (options.local) {
      return models.map((model) => ({
        model_name: model.model_name,
        input_price_per_million_tokens: 0,
        output_price_per_million_tokens: 0,
        context_window: model.context_window ?? LOCAL_DEFAULT_CONTEXT_WINDOW,
        ...localModelFields(model),
      }));
    }
    // An Azure resource is priced at Azure's rates of the deployed model,
    // whatever the connection and the deployment are called.
    const catalogName = options.azure ? 'azure' : providerName;
    return models.map((model) => {
      const baseModel = options.azure ? model.base_model : undefined;
      const modelsDevMatch =
        catalogName && this.modelsDevSync
          ? this.modelsDevSync.lookupCustomProviderModel(catalogName, baseModel ?? model.model_name)
          : null;
      const modelOnlyMatch =
        !modelsDevMatch && this.modelsDevSync
          ? ((this.modelsDevSync as Partial<ModelsDevSyncService>).lookupModelAcrossProviders?.(
              baseModel ?? model.model_name,
            ) ?? null)
          : null;
      const priceSource = modelsDevMatch ?? modelOnlyMatch;
      const inputWasFilled =
        model.input_price_per_million_tokens == null && priceSource?.inputPricePerToken != null;
      const outputWasFilled =
        model.output_price_per_million_tokens == null && priceSource?.outputPricePerToken != null;
      const inputPrice =
        model.input_price_per_million_tokens ??
        this.toPricePerMillion(priceSource?.inputPricePerToken);
      const outputPrice =
        model.output_price_per_million_tokens ??
        this.toPricePerMillion(priceSource?.outputPricePerToken);
      const contextWindow =
        model.context_window ??
        priceSource?.contextWindow ??
        (options.defaultContextWindow === false ? undefined : 128000);
      const priceEstimated =
        !modelsDevMatch &&
        (inputPrice !== undefined || outputPrice !== undefined) &&
        (model.price_estimated === true || inputWasFilled || outputWasFilled);

      const enriched: CustomProviderModel = {
        model_name: model.model_name,
        ...(baseModel ? { base_model: baseModel } : {}),
      };
      if (inputPrice !== undefined) enriched.input_price_per_million_tokens = inputPrice;
      if (outputPrice !== undefined) enriched.output_price_per_million_tokens = outputPrice;
      if (contextWindow !== undefined) enriched.context_window = contextWindow;
      if (priceEstimated) enriched.price_estimated = true;
      return enriched;
    });
  }

  private toPricePerMillion(pricePerToken: number | null | undefined): number | undefined {
    if (pricePerToken == null) return undefined;
    return Number((pricePerToken * 1_000_000).toFixed(12));
  }
}
