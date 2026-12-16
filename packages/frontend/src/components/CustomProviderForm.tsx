import { useEffect, useId, useRef, useState } from 'react';
import { ChevronLeft, ListPlus, X } from 'lucide-react';
import { deriveCustomProviderAlias, normalizeCustomProviderAlias } from 'thinker-shared';
import {
  createCustomProvider,
  deleteCustomProvider,
  getProviders,
  getProviderTemplate,
  getProviderTemplates,
  probeCustomProvider,
  updateCustomProvider,
  type CustomProviderApiKind,
  type CustomProviderModel,
  type CustomProviderData,
  type RoutingProvider,
} from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { t } from '../i18n/index.js';
import {
  MAX_STREAM_WARMUP_SECONDS,
  MIN_STREAM_WARMUP_SECONDS,
  MAX_STREAM_IDLE_SECONDS,
  MIN_STREAM_IDLE_SECONDS,
  parseWarmupSeconds,
  parseIdleSeconds,
  warmupMsToSecondsInput,
  idleMsToSecondsInput,
  streamWarmupError,
  streamIdleError,
} from '../services/stream-warmup.js';
import { customProviderColor } from '../services/formatters.js';
import type { ProviderDef } from '../services/providers.js';
import type { CustomProviderPrefill } from '../services/routing-params.js';
import { useResource } from '../lib/use-resource.js';
import InfoTooltip from './InfoTooltip.js';
import ProviderKeyForm, { MAX_KEYS_PER_PROVIDER } from './ProviderKeyForm.js';
import { Button, Modal, cx, WindowFooter } from './ui.js';
import { maskedKeyLabel } from '../services/key-mask.js';
import { SectionTabs, type FormLayout, type WindowSection } from './TabbedWindow.js';

const BASE_URL_PLACEHOLDERS: Record<CustomProviderApiKind, string> = {
  openai: 'https://api.example.com/v1',
  anthropic: 'https://api.anthropic.com',
  responses: 'https://api.example.com/v1',
  google: 'https://generativelanguage.googleapis.com',
  azure: 'https://my-resource.openai.azure.com',
};

/** Header each format sends the key in when none is chosen. */
const DEFAULT_AUTH_HEADER: Record<CustomProviderApiKind, string> = {
  openai: 'Authorization: Bearer',
  anthropic: 'x-api-key',
  responses: 'Authorization: Bearer',
  google: 'x-goog-api-key',
  azure: 'api-key',
};

const AUTH_HEADER_PRESETS = ['bearer', 'x-api-key', 'api-key', 'authorization-key'] as const;
const AUTH_HEADER_PRESET_LABELS: Record<(typeof AUTH_HEADER_PRESETS)[number], string> = {
  bearer: 'Authorization: Bearer',
  'x-api-key': 'x-api-key',
  'api-key': 'api-key',
  'authorization-key': 'Authorization: Key',
};

function authHeaderMode(value: string | null | undefined): string {
  if (!value) return '';
  const lower = value.toLowerCase();
  return (AUTH_HEADER_PRESETS as readonly string[]).includes(lower) ? lower : 'custom';
}

interface Props {
  agentName: string;
  onCreated: () => void;
  onBack: () => void;
  initialData?: CustomProviderData;
  prefill?: CustomProviderPrefill;
  onDeleted?: () => void;
  /** Inside a window whose title already names the form: no back button or title. */
  embedded?: boolean;
  /** Lay the form out as window tabs with its actions in a footer. */
  layout?: FormLayout;
}

interface ModelRow {
  model_name: string;
  input_price: string;
  output_price: string;
  context_window: string;
  price_estimated: boolean;
  /** Model an Azure deployment serves. */
  base_model: string;
}

const emptyRow = (): ModelRow => ({
  model_name: '',
  input_price: '',
  output_price: '',
  context_window: '',
  price_estimated: false,
  base_model: '',
});

const toModelRows = (models: CustomProviderModel[] | undefined): ModelRow[] =>
  (models ?? []).map((m) => ({
    model_name: m.model_name,
    input_price:
      m.input_price_per_million_tokens != null ? String(m.input_price_per_million_tokens) : '',
    output_price:
      m.output_price_per_million_tokens != null ? String(m.output_price_per_million_tokens) : '',
    context_window: m.context_window != null ? String(m.context_window) : '',
    price_estimated: m.price_estimated === true,
    base_model: m.base_model ?? '',
  }));

const prefillRows = (prefill: CustomProviderPrefill | undefined): ModelRow[] => {
  if (!prefill?.models?.length) return [emptyRow()];
  return prefill.models.map((m) => ({
    model_name: m.model_name,
    input_price: m.input_price ?? '',
    output_price: m.output_price ?? '',
    context_window: '',
    price_estimated: false,
    base_model: '',
  }));
};

const parsePrice = (v: string): number => Number(v.replace(',', '.'));
// Digits only (thousands separators dropped); blank or invalid means unknown.
const parseContextWindow = (v: string): number | null => {
  const n = Number(v.replace(/[\s,._]/g, ''));
  return Number.isInteger(n) && n >= 1 ? n : null;
};

export default function CustomProviderForm(props: Props) {
  const formId = useId();
  const { initialData, agentName } = props;
  const isEdit = !!initialData;

  const [name, setName] = useState(initialData?.name ?? props.prefill?.name ?? '');
  // The alias follows the name while creating, until the user edits it by
  // hand. In edit mode it is the stored value: a rename must never rewrite
  // the model ids clients already use.
  const [alias, setAlias] = useState(() =>
    initialData ? (initialData.alias ?? '') : (deriveCustomProviderAlias(name) ?? ''),
  );
  const [aliasTouched, setAliasTouched] = useState(isEdit);
  const normalizedAlias = normalizeCustomProviderAlias(alias);
  const modelIdPreview = normalizedAlias
    ? `${normalizedAlias}/<model>`
    : 'custom:<provider-id>/<model>';
  const [baseUrl, setBaseUrl] = useState(initialData?.base_url ?? props.prefill?.baseUrl ?? '');
  const [apiKind, setApiKind] = useState<CustomProviderApiKind>(initialData?.api_kind ?? 'openai');
  const [authMode, setAuthMode] = useState(() => authHeaderMode(initialData?.auth_header));
  const [authCustom, setAuthCustom] = useState(() =>
    authHeaderMode(initialData?.auth_header) === 'custom' ? (initialData?.auth_header ?? '') : '',
  );
  const authHeader = authMode === 'custom' ? authCustom.trim() || null : authMode || null;
  const [decisionFormat, setDecisionFormat] = useState<string>(
    initialData?.decision_api_format ?? '',
  );
  const [decisionPath, setDecisionPath] = useState(initialData?.decision_path ?? '');
  const [apiKey, setApiKey] = useState(props.prefill?.apiKey ?? '');
  const [editingKey, setEditingKey] = useState(false);
  const initialWarmupMs = initialData?.stream_warmup_ms ?? null;
  const [warmupSeconds, setWarmupSeconds] = useState(() => warmupMsToSecondsInput(initialWarmupMs));
  const initialIdleMs = initialData?.stream_idle_timeout_ms ?? null;
  const [idleSeconds, setIdleSeconds] = useState(() => idleMsToSecondsInput(initialIdleMs));
  const [rows, setRows] = useState<ModelRow[]>(() =>
    initialData ? toModelRows(initialData.models) : prefillRows(props.prefill),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [formTab, setFormTab] = useState('general');

  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => nameRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  // In edit mode an API-key provider manages its keys the way native providers
  // do: each key is a connection, added, renamed, replaced and removed on the
  // spot through ProviderKeyForm, independently of "Save changes". Local-style
  // providers (LM Studio, Ollama names) keep the single optional key field.
  const connectionsRef = useRef<RoutingProvider[] | undefined>(undefined);
  const connections = useResource(
    async () => {
      // A failed refresh after a key change keeps the list already on screen.
      try {
        return await getProviders(agentName);
      } catch (err) {
        if (connectionsRef.current) return connectionsRef.current;
        throw err;
      }
    },
    [agentName],
    { enabled: isEdit },
  );
  connectionsRef.current = connections.data;
  const loadedConnections = connections.error ? undefined : connections.data;
  const ownConnections = (loadedConnections ?? []).filter(
    (p) => p.provider === `custom:${initialData?.id}`,
  );
  const isLocalConnection = ownConnections.some((p) => p.auth_type === 'local');
  const showConnections = isEdit && ownConnections.length > 0 && !isLocalConnection;
  // Fall back to the single field whenever the connection list can't drive
  // the key section (fetch failed, or no row for this provider).
  const showKeyField =
    !isEdit ||
    isLocalConnection ||
    (!!connections.error && !connections.loading) ||
    (loadedConnections !== undefined && ownConnections.length === 0);
  const activeKeys = ownConnections
    .filter((p) => p.auth_type === 'api_key' && p.is_active && p.has_api_key)
    .sort((a, b) => a.priority - b.priority);
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [keyEditing, setKeyEditing] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const keysConnected = activeKeys.length > 0;
  const showAddKeyButton =
    keysConnected && activeKeys.length < MAX_KEYS_PER_PROVIDER && !addKeyOpen;
  const cpName = initialData?.name ?? '';
  const keyProviderDef: ProviderDef = {
    id: `custom:${initialData?.id}`,
    name: cpName,
    color: customProviderColor(cpName),
    initial: cpName.charAt(0).toUpperCase(),
    subtitle: '',
    models: [],
    keyPrefix: '',
    minKeyLength: 0,
    keyPlaceholder: 'sk-...',
  };
  const keyPrefixDisplay = () => maskedKeyLabel(activeKeys[0]);

  const handleProbe = async () => {
    const url = baseUrl.trim();
    if (!url) {
      setProbeError(t('providers.customForm.enterBaseUrl'));
      return;
    }
    setProbeBusy(true);
    setProbeError(null);
    try {
      // Edit mode: forward provider_id so the backend can probe with the
      // stored key (the form never sees plaintext). A user-typed key still
      // wins so freshly entered keys can be verified before saving.
      const typedKey = apiKey.trim() || undefined;
      const probeId = !typedKey && isEdit ? initialData?.id : undefined;
      const { models } = await probeCustomProvider(
        agentName,
        url,
        typedKey,
        apiKind,
        name.trim() || undefined,
        probeId,
        ...(authHeader ? [authHeader] : []),
      );
      if (models.length === 0) {
        setProbeError(t('providers.customForm.noModels'));
        return;
      }
      setRows(toModelRows(models));
    } catch (e) {
      setProbeError(e instanceof Error ? e.message : t('providers.customForm.probeFailed'));
    } finally {
      setProbeBusy(false);
    }
  };

  // Nothing to offer without the public catalog: the picker stays hidden.
  const templates = useResource(
    async () => {
      try {
        return await getProviderTemplates(agentName);
      } catch {
        return [];
      }
    },
    [agentName],
    { enabled: !isEdit && !props.prefill },
  );
  const [templateId, setTemplateId] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);
  const template = templates.data?.find((item) => item.id === templateId);

  const applyTemplate = async (id: string) => {
    setTemplateId(id);
    if (!id) return;
    setTemplateBusy(true);
    setError(null);
    try {
      const chosen = await getProviderTemplate(agentName, id);
      setName(chosen.name);
      if (!aliasTouched) setAlias(deriveCustomProviderAlias(chosen.name) ?? '');
      setBaseUrl(chosen.base_url ?? '');
      setApiKind(chosen.api_kind);
      setRows(chosen.models.length > 0 ? toModelRows(chosen.models) : [emptyRow()]);
    } catch (e) {
      setTemplateId('');
      setError(e instanceof Error ? e.message : t('providers.customForm.templateFailed'));
    } finally {
      setTemplateBusy(false);
    }
  };

  const templateField = templates.data?.length ? (
    <div>
      <label className="label" htmlFor="cp-template">
        {t('providers.customForm.template')}
      </label>
      <select
        id="cp-template"
        className="field"
        value={templateId}
        disabled={templateBusy || busy}
        onChange={(e) => void applyTemplate(e.currentTarget.value)}
      >
        <option value="">{t('providers.customForm.templateNone')}</option>
        {templates.data.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name} ({t('providers.customForm.templateModels', item.model_count)})
          </option>
        ))}
      </select>
      <p className="hint">
        {t('providers.customForm.templateHint')}
        {template?.doc_url ? (
          <>
            {' '}
            <a href={template.doc_url} target="_blank" rel="noopener noreferrer">
              {t('providers.customForm.templateDocs', { name: template.name })}
            </a>
          </>
        ) : null}
      </p>
    </div>
  ) : null;

  const updateRow = (
    index: number,
    field: 'model_name' | 'input_price' | 'output_price' | 'context_window' | 'base_model',
    value: string,
  ) => {
    // The context window is not a price, so editing it keeps the estimate flag.
    setRows((prev) =>
      prev.map((r, i) =>
        i === index
          ? {
              ...r,
              [field]: value,
              price_estimated:
                field === 'input_price' || field === 'output_price' || field === 'model_name'
                  ? false
                  : r.price_estimated,
            }
          : r,
      ),
    );
  };

  const addRow = () => setRows((prev) => [...prev, emptyRow()]);

  const removeRow = (index: number) => {
    setRows((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  };

  const validModels = rows.filter((r) => r.model_name.trim());
  const hasEstimatedPrices = rows.some((r) => r.price_estimated);

  // The base URL sits on the URLs tab; Connect stays clickable without it
  // and points there instead (see handleSubmit).
  const canSubmit = !!name.trim() && validModels.length > 0 && !busy;

  const buildModels = (): CustomProviderModel[] =>
    validModels.map((r) => {
      const contextWindow = parseContextWindow(r.context_window);
      return {
        model_name: r.model_name.trim(),
        ...(r.input_price !== ''
          ? { input_price_per_million_tokens: parsePrice(r.input_price) }
          : {}),
        ...(r.output_price !== ''
          ? { output_price_per_million_tokens: parsePrice(r.output_price) }
          : {}),
        ...(contextWindow !== null ? { context_window: contextWindow } : {}),
        ...(r.price_estimated && (r.input_price !== '' || r.output_price !== '')
          ? { price_estimated: true }
          : {}),
        ...(apiKind === 'azure' && r.base_model.trim() ? { base_model: r.base_model.trim() } : {}),
      };
    });

  const handleCreate = async () => {
    setError(null);
    setBusy(true);
    try {
      await createCustomProvider(agentName, {
        name: name.trim(),
        alias: normalizedAlias,
        base_url: baseUrl.trim(),
        api_kind: apiKind,
        ...(authHeader ? { auth_header: authHeader } : {}),
        ...(decisionFormat
          ? {
              decision_api_format: decisionFormat as 'systemone' | 'openai_decisions',
              ...(decisionPath.trim() ? { decision_path: decisionPath.trim() } : {}),
            }
          : {}),
        apiKey: apiKey.trim() || undefined,
        models: buildModels(),
      });
      toast.success(t('providers.customForm.connectedToast', { name: name.trim() }));
      props.onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('providers.customForm.createFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async () => {
    setError(null);
    const data: Record<string, unknown> = {
      name: name.trim(),
      alias: normalizedAlias,
      base_url: baseUrl.trim(),
      models: buildModels(),
    };
    if ((initialData?.auth_header ?? null) !== authHeader) data.auth_header = authHeader ?? '';
    if ((initialData?.decision_api_format ?? '') !== decisionFormat) {
      data.decision_api_format = decisionFormat;
    }
    const nextDecisionPath = decisionFormat ? decisionPath.trim() : '';
    if ((initialData?.decision_path ?? '') !== nextDecisionPath) {
      data.decision_path = nextDecisionPath;
    }
    if (editingKey) {
      data.apiKey = apiKey.trim() || undefined;
    }
    const warmupMs = parseWarmupSeconds(warmupSeconds);
    if (warmupMs === undefined) {
      setError(streamWarmupError());
      return;
    }
    if (warmupMs !== initialWarmupMs) data.stream_warmup_ms = warmupMs;
    const idleMs = parseIdleSeconds(idleSeconds);
    if (idleMs === undefined) {
      setError(streamIdleError());
      return;
    }
    if (idleMs !== initialIdleMs) data.stream_idle_timeout_ms = idleMs;

    setBusy(true);
    try {
      await updateCustomProvider(agentName, initialData!.id, data as never);
      toast.success(t('providers.customForm.updatedToast', { name: name.trim() }));
      props.onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('providers.customForm.updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await deleteCustomProvider(agentName, initialData!.id);
      toast.success(t('providers.customForm.removedToast', { name: initialData!.name }));
      props.onDeleted?.();
    } catch {
      // error toast from fetchMutate
    } finally {
      setBusy(false);
      setShowDeleteConfirm(false);
    }
  };

  const handleSubmit = () => {
    if (!baseUrl.trim()) {
      setError(t('providers.customForm.baseUrlOnUrlsTab'));
      setFormTab('urls');
      return;
    }
    if (isEdit) void handleUpdate();
    else void handleCreate();
  };

  const formatOption = (kind: CustomProviderApiKind, title: string, path: string) => (
    <label
      className={cx(
        'flex flex-col gap-0.5 rounded-control border px-3 py-2',
        apiKind === kind ? 'border-accent bg-accent-tint' : 'border-line bg-elev',
        isEdit ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium text-ink">
        <input
          type="radio"
          name="cp-api-format"
          value={kind}
          checked={apiKind === kind}
          disabled={isEdit}
          onChange={() => setApiKind(kind)}
          className="accent-[var(--accent)]"
        />
        {title}
      </span>
      <span className="font-mono text-xs text-muted">{path}</span>
    </label>
  );

  const formatOptions = (
    <>
      {/* i18n-ignore: API path */}
      {formatOption('openai', 'OpenAI', '/v1/chat/completions')}
      {/* i18n-ignore: API path */}
      {formatOption('anthropic', 'Anthropic', '/v1/messages')}
      {/* i18n-ignore: API path */}
      {formatOption('responses', 'OpenAI Responses', '/v1/responses')}
      {/* i18n-ignore: API path */}
      {formatOption('google', 'Google Gemini', '/v1beta/models/{model}:generateContent')}
      {/* i18n-ignore: API path */}
      {formatOption('azure', 'Azure OpenAI', '/openai/v1/chat/completions')}
    </>
  );

  const authHeaderField = (
    <div>
      <label className="label" htmlFor="cp-auth-header">
        {t('providers.customForm.authHeader')}
      </label>
      <div className="flex items-center gap-2">
        <select
          id="cp-auth-header"
          className="field"
          value={authMode}
          onChange={(e) => setAuthMode(e.currentTarget.value)}
        >
          <option value="">
            {t('providers.customForm.authHeaderDefault', { header: DEFAULT_AUTH_HEADER[apiKind] })}
          </option>
          {AUTH_HEADER_PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {AUTH_HEADER_PRESET_LABELS[preset]}
            </option>
          ))}
          <option value="custom">{t('providers.customForm.authHeaderCustom')}</option>
        </select>
        {authMode === 'custom' ? (
          <input
            className="field font-mono"
            type="text"
            aria-label={t('providers.customForm.authHeaderName')}
            placeholder="X-Custom-Key" // i18n-ignore: header name
            maxLength={64}
            value={authCustom}
            onChange={(e) => setAuthCustom(e.currentTarget.value)}
          />
        ) : null}
      </div>
      <p className="hint">{t('providers.customForm.authHeaderHint')}</p>
      <label className="label mt-4" htmlFor="cp-decision-format">
        {t('providers.customForm.decisionApi')}
      </label>
      <div className="flex items-center gap-2">
        <select
          id="cp-decision-format"
          className="field"
          value={decisionFormat}
          onChange={(e) => setDecisionFormat(e.currentTarget.value)}
        >
          <option value="">{t('providers.customForm.decisionApiNone')}</option>
          {/* i18n-ignore: API name */}
          <option value="systemone">System One (/v1/systemone)</option>
          {/* i18n-ignore: API name */}
          <option value="openai_decisions">OpenAI Decisions (/v1/decisions)</option>
        </select>
        {decisionFormat ? (
          <input
            className="field font-mono"
            type="text"
            aria-label={t('providers.customForm.decisionPath')}
            // i18n-ignore: API path
            placeholder={decisionFormat === 'systemone' ? '/v1/systemone' : '/v1/decisions'}
            maxLength={200}
            value={decisionPath}
            onChange={(e) => setDecisionPath(e.currentTarget.value)}
          />
        ) : null}
      </div>
      <p className="hint">{t('providers.customForm.decisionApiHint')}</p>
    </div>
  );

  const baseModelField = (row: ModelRow, i: number) =>
    apiKind === 'azure' ? (
      <input
        className="field col-span-full"
        type="text"
        placeholder={t('providerSetup.azure.servedPlaceholder')}
        aria-label={t('providerSetup.azure.servedAria', { n: i + 1 })}
        value={row.base_model}
        onChange={(e) => updateRow(i, 'base_model', e.currentTarget.value)}
      />
    ) : null;

  // The base URL lives on the URLs tab (ADR 0012), with its model probe.
  const urlsSection = (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-sm text-muted">{t('providers.customForm.urlsIntro')}</p>
      <div>
        <label className="label" htmlFor="cp-base-url">
          {t('providers.customForm.baseUrl')}
        </label>
        <div className="flex items-center gap-2">
          <input
            id="cp-base-url"
            className="field"
            type="url"
            placeholder={BASE_URL_PLACEHOLDERS[apiKind]}
            value={baseUrl}
            onChange={(e) => {
              setBaseUrl(e.currentTarget.value);
              setError(null);
              setProbeError(null);
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={() => void handleProbe()}
            disabled={probeBusy || !baseUrl.trim()}
            aria-label={
              apiKind === 'anthropic'
                ? t('providers.customForm.fetchModelsAnthropic')
                : t('providers.customForm.fetchModelsOpenai')
            }
          >
            {probeBusy ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              t('providers.customForm.fetchModels')
            )}
          </Button>
        </div>
        <p className="hint">
          {t('providers.customForm.localHintBefore')}
          <code className="font-mono">http://host.docker.internal:&lt;port&gt;</code>
          {t('providers.customForm.localHintDocker')}{' '}
          <code className="font-mono">http://host.containers.internal:&lt;port&gt;</code>
          {t('providers.customForm.localHintPodman')}{' '}
          <code className="font-mono">http://localhost:&lt;port&gt;</code>
          {t('providers.customForm.localHintAfter')}
        </p>
        {probeError ? (
          <p className="mt-1 text-xs text-danger" role="alert">
            {probeError}
          </p>
        ) : null}
      </div>
    </div>
  );

  if (props.layout) {
    const sections: WindowSection[] = [
      {
        key: 'general',
        label: t('providers.detail.manageTab.general'),
        content: (
          <div className="flex flex-col gap-4">
            {templateField}
            <div>
              <label className="label" htmlFor="cp-name">
                {t('providers.customForm.providerName')}
              </label>
              <input
                ref={nameRef}
                id="cp-name"
                className="field"
                type="text"
                placeholder={t('providers.customForm.providerNamePlaceholder')}
                value={name}
                onChange={(e) => {
                  const value = e.currentTarget.value;
                  setName(value);
                  if (!aliasTouched) setAlias(deriveCustomProviderAlias(value) ?? '');
                  setError(null);
                }}
              />
            </div>

            <div>
              <label className="label" htmlFor="cp-alias">
                {t('providers.customForm.alias')}
              </label>
              <input
                id="cp-alias"
                className="field"
                type="text"
                placeholder={t('providers.customForm.aliasPlaceholder')}
                value={alias}
                onChange={(e) => {
                  setAlias(e.currentTarget.value);
                  setAliasTouched(true);
                  setError(null);
                }}
              />
              <p className="hint" data-testid="cp-alias-hint">
                {t('providers.customForm.aliasHintBefore')}
                <code className="font-mono">{modelIdPreview}</code>
                {t('providers.customForm.aliasHintMiddle')}
                <code className="font-mono">/v1/models</code>
                {t('providers.customForm.aliasHintAfter')}
                {isEdit ? t('providers.customForm.aliasHintEdit') : null}
              </p>
            </div>

            <fieldset
              className="m-0 border-0 p-0"
              aria-describedby="cp-format-help"
              disabled={isEdit}
            >
              <legend className="label">{t('providers.customForm.apiFormat')}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup">
                {formatOptions}
              </div>
              <p id="cp-format-help" className="hint">
                {isEdit
                  ? t('providers.customForm.formatHelpEdit')
                  : t('providers.customForm.formatHelpCreate')}
              </p>
            </fieldset>

            {showKeyField ? authHeaderField : null}

            {showKeyField ? (
              <div>
                <label className="label" htmlFor="cp-api-key">
                  {t('providers.customForm.apiKey')}{' '}
                  <span className="font-normal text-muted">
                    {t('providers.customForm.apiKeyOptional')}
                  </span>
                </label>
                {isEdit && !editingKey ? (
                  <div className="flex items-center gap-2">
                    <input
                      id="cp-api-key"
                      className="field font-mono"
                      type="text"
                      value={
                        initialData?.has_api_key
                          ? '••••••••••••'
                          : t('providers.customForm.noKeySet')
                      }
                      disabled
                      aria-label={t('providers.customForm.currentKeyAria')}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      onClick={() => {
                        setEditingKey(true);
                        setApiKey('');
                      }}
                    >
                      {t('providers.customForm.change')}
                    </Button>
                  </div>
                ) : (
                  <input
                    id="cp-api-key"
                    className="field provider-detail__input--masked font-mono"
                    type="password"
                    autoComplete="new-password"
                    // i18n-ignore: key format sample
                    placeholder="sk-..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.currentTarget.value)}
                  />
                )}
              </div>
            ) : null}
          </div>
        ),
      },
      { key: 'urls', label: t('providerSetup.urls.tab'), content: urlsSection },
    ];
    if (isEdit) {
      sections.push({
        key: 'streaming',
        label: t('providers.detail.manageTab.streaming'),
        content: (
          <div className="flex flex-col gap-4">
            {isEdit ? (
              <div>
                <label className="label" htmlFor="cp-stream-warmup">
                  {t('providers.customForm.streamWarmup')}{' '}
                  <span className="font-normal text-muted">
                    {t('providers.customForm.optional')}
                  </span>
                </label>
                <input
                  id="cp-stream-warmup"
                  className="field"
                  type="number"
                  min={MIN_STREAM_WARMUP_SECONDS}
                  max={MAX_STREAM_WARMUP_SECONDS}
                  step="1"
                  placeholder={t('providers.customForm.inherit')}
                  value={warmupSeconds}
                  onChange={(e) => {
                    setWarmupSeconds(e.currentTarget.value);
                    setError(null);
                  }}
                />
                <p className="hint">{t('providers.customForm.warmupHint')}</p>
              </div>
            ) : null}

            {isEdit ? (
              <div>
                <label className="label" htmlFor="cp-stream-idle">
                  {t('providers.customForm.streamIdle')}{' '}
                  <span className="font-normal text-muted">
                    {t('providers.customForm.optional')}
                  </span>
                </label>
                <input
                  id="cp-stream-idle"
                  className="field"
                  type="number"
                  min={MIN_STREAM_IDLE_SECONDS}
                  max={MAX_STREAM_IDLE_SECONDS}
                  step="1"
                  placeholder={t('providers.customForm.inherit')}
                  value={idleSeconds}
                  onChange={(e) => {
                    setIdleSeconds(e.currentTarget.value);
                    setError(null);
                  }}
                />
                <p className="hint">{t('providers.customForm.idleHint')}</p>
              </div>
            ) : null}
          </div>
        ),
      });
    }
    sections.push({
      key: 'models',
      label: t('providers.detail.manageTab.models'),
      content: (
        <>
          <div>
            <div id="cp-models-label" className="label flex items-center gap-1">
              {t('providers.customForm.models')}
              {hasEstimatedPrices ? (
                <InfoTooltip text={t('providers.customForm.estimatedPrice')} />
              ) : null}
            </div>
            <div className="flex flex-col gap-2" aria-labelledby="cp-models-label">
              <div
                className="hidden grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_28px] gap-2 text-xs text-muted sm:grid"
                aria-hidden="true"
              >
                <span>{t('providers.customForm.modelName')}</span>
                <span>{t('providers.customForm.inputPerM')}</span>
                <span>{t('providers.customForm.outputPerM')}</span>
                <span>{t('providers.customForm.contextWindow')}</span>
                <span />
              </div>
              {rows.map((row, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[repeat(3,minmax(0,1fr))_28px] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_28px]"
                >
                  <input
                    className="field col-span-3 sm:col-span-1"
                    type="text"
                    placeholder={t('providers.customForm.modelName')}
                    aria-label={t('providers.customForm.modelNameAria', { n: i + 1 })}
                    value={row.model_name}
                    onChange={(e) => updateRow(i, 'model_name', e.currentTarget.value)}
                  />
                  <input
                    className="field col-start-1 sm:col-start-auto"
                    type="text"
                    inputMode="decimal"
                    placeholder={t('providers.customForm.inputPlaceholder')}
                    aria-label={t('providers.customForm.inputAria', { n: i + 1 })}
                    value={row.input_price}
                    onChange={(e) => updateRow(i, 'input_price', e.currentTarget.value)}
                  />
                  <input
                    className="field"
                    type="text"
                    inputMode="decimal"
                    placeholder={t('providers.customForm.outputPlaceholder')}
                    aria-label={t('providers.customForm.outputAria', { n: i + 1 })}
                    value={row.output_price}
                    onChange={(e) => updateRow(i, 'output_price', e.currentTarget.value)}
                  />
                  <input
                    className="field"
                    type="text"
                    inputMode="numeric"
                    placeholder={t('providers.customForm.tokensPlaceholder')}
                    aria-label={t('providers.customForm.contextAria', { n: i + 1 })}
                    value={row.context_window}
                    onChange={(e) => updateRow(i, 'context_window', e.currentTarget.value)}
                  />
                  <button
                    type="button"
                    className="icon-btn row-start-1 col-start-4 sm:row-start-auto sm:col-start-auto"
                    onClick={() => removeRow(i)}
                    disabled={rows.length <= 1}
                    aria-label={t('providers.customForm.removeModelAria', { n: i + 1 })}
                    title={t('providers.customForm.remove')}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                  {baseModelField(row, i)}
                </div>
              ))}
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={addRow}
                disabled={!rows.at(-1)?.model_name.trim()}
              >
                {t('providers.customForm.addModel')}
              </Button>
            </div>
          </div>
        </>
      ),
    });
    if (showConnections) {
      sections.push({
        key: 'keys',
        label: t('providers.detail.manageTab.keys'),
        content: (
          <>
            {showConnections ? (
              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    {t('providers.customForm.keyPoolHint')}
                  </span>
                  {showAddKeyButton ? (
                    <Button size="sm" className="shrink-0" onClick={() => setAddKeyOpen(true)}>
                      <ListPlus size={14} aria-hidden="true" />
                      {t('providers.customForm.addAnotherKey')}
                    </Button>
                  ) : null}
                </div>
                <ProviderKeyForm
                  provDef={keyProviderDef}
                  provId={`custom:${initialData!.id}`}
                  agentName={agentName}
                  isSubMode={false}
                  connected={keysConnected}
                  selectedAuthType="api_key"
                  busy={keyBusy}
                  setBusy={setKeyBusy}
                  keyInput={keyInput}
                  setKeyInput={setKeyInput}
                  editing={keyEditing}
                  setEditing={setKeyEditing}
                  validationError={keyError}
                  setValidationError={setKeyError}
                  getKeyPrefixDisplay={keyPrefixDisplay}
                  providers={loadedConnections ?? []}
                  addKeyOpen={addKeyOpen}
                  setAddKeyOpen={setAddKeyOpen}
                  canDisconnect={false}
                  onBack={() => {
                    setKeyEditing(false);
                    setKeyInput('');
                  }}
                  onUpdate={() => void connections.reload()}
                />
              </div>
            ) : null}
          </>
        ),
      });
    }
    return props.layout({
      sections,
      notice: error ? (
        <div className="form-error mb-3" role="alert">
          {error}
        </div>
      ) : null,
      actions: (
        <div className="flex w-full items-center justify-end gap-2">
          {isEdit ? (
            <Button
              variant="danger"
              size="sm"
              className="mr-auto"
              disabled={busy}
              onClick={() => setShowDeleteConfirm(true)}
            >
              {t('providers.customForm.deleteProvider')}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={props.onBack}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            busy={busy}
            disabled={!canSubmit}
            onClick={() => {
              if (canSubmit) handleSubmit();
            }}
          >
            {isEdit ? t('providers.customForm.saveChanges') : t('providers.customForm.connect')}
          </Button>
        </div>
      ),
      extra: (
        <>
          <Modal
            open={showDeleteConfirm}
            title={t('providers.customForm.deleteProvider')}
            onClose={() => setShowDeleteConfirm(false)}
          >
            <p className="text-sm text-dim">
              {t('providers.customForm.deleteConfirmBefore')}{' '}
              <strong className="text-ink">{initialData?.name}</strong>
              {t('providers.customForm.deleteConfirmAfter')}
            </p>
            <div className="actions mt-4 flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={busy}
              >
                {t('providers.customForm.cancel')}
              </Button>
              <Button variant="danger" size="sm" onClick={() => void handleDelete()} busy={busy}>
                {t('providers.customForm.delete')}
              </Button>
            </div>
          </Modal>
        </>
      ),
    });
  }

  return (
    <div className="flex flex-col">
      {props.embedded ? (
        <p className="mb-5 text-sm text-muted">{t('providers.customForm.subtitle')}</p>
      ) : (
        <>
          <button
            type="button"
            className="icon-btn modal-back-btn mb-2 self-start"
            onClick={props.onBack}
            aria-label={t('providers.customForm.backToProviders')}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>

          <div className="mb-5">
            <h2 className="text-base font-semibold text-ink">
              {isEdit ? t('providers.customForm.editTitle') : t('providers.customForm.addTitle')}
            </h2>
            <p className="mt-0.5 text-sm text-muted">{t('providers.customForm.subtitle')}</p>
          </div>
        </>
      )}

      <form
        id={formId}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) handleSubmit();
        }}
      >
        <SectionTabs
          label={t('providers.customForm.addTitle')}
          tab={formTab}
          onTabChange={setFormTab}
          sections={[
            {
              key: 'general',
              label: t('providers.detail.manageTab.general'),
              content: (
                <div className="flex flex-col gap-4">
                  {templateField}
                  <div>
                    <label className="label" htmlFor="cp-name">
                      {t('providers.customForm.providerName')}
                    </label>
                    <input
                      ref={nameRef}
                      id="cp-name"
                      className="field"
                      type="text"
                      placeholder={t('providers.customForm.providerNamePlaceholder')}
                      value={name}
                      onChange={(e) => {
                        const value = e.currentTarget.value;
                        setName(value);
                        if (!aliasTouched) setAlias(deriveCustomProviderAlias(value) ?? '');
                        setError(null);
                      }}
                    />
                  </div>

                  <div>
                    <label className="label" htmlFor="cp-alias">
                      {t('providers.customForm.alias')}
                    </label>
                    <input
                      id="cp-alias"
                      className="field"
                      type="text"
                      placeholder={t('providers.customForm.aliasPlaceholder')}
                      value={alias}
                      onChange={(e) => {
                        setAlias(e.currentTarget.value);
                        setAliasTouched(true);
                        setError(null);
                      }}
                    />
                    <p className="hint" data-testid="cp-alias-hint">
                      {t('providers.customForm.aliasHintBefore')}
                      <code className="font-mono">{modelIdPreview}</code>
                      {t('providers.customForm.aliasHintMiddle')}
                      <code className="font-mono">/v1/models</code>
                      {t('providers.customForm.aliasHintAfter')}
                      {isEdit ? t('providers.customForm.aliasHintEdit') : null}
                    </p>
                  </div>

                  <fieldset
                    className="m-0 border-0 p-0"
                    aria-describedby="cp-format-help"
                    disabled={isEdit}
                  >
                    <legend className="label">{t('providers.customForm.apiFormat')}</legend>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup">
                      {formatOptions}
                    </div>
                    <p id="cp-format-help" className="hint">
                      {isEdit
                        ? t('providers.customForm.formatHelpEdit')
                        : t('providers.customForm.formatHelpCreate')}
                    </p>
                  </fieldset>

                  {showKeyField ? authHeaderField : null}

                  {isEdit ? (
                    <div>
                      <label className="label" htmlFor="cp-stream-warmup">
                        {t('providers.customForm.streamWarmup')}{' '}
                        <span className="font-normal text-muted">
                          {t('providers.customForm.optional')}
                        </span>
                      </label>
                      <input
                        id="cp-stream-warmup"
                        className="field"
                        type="number"
                        min={MIN_STREAM_WARMUP_SECONDS}
                        max={MAX_STREAM_WARMUP_SECONDS}
                        step="1"
                        placeholder={t('providers.customForm.inherit')}
                        value={warmupSeconds}
                        onChange={(e) => {
                          setWarmupSeconds(e.currentTarget.value);
                          setError(null);
                        }}
                      />
                      <p className="hint">{t('providers.customForm.warmupHint')}</p>
                    </div>
                  ) : null}

                  {isEdit ? (
                    <div>
                      <label className="label" htmlFor="cp-stream-idle">
                        {t('providers.customForm.streamIdle')}{' '}
                        <span className="font-normal text-muted">
                          {t('providers.customForm.optional')}
                        </span>
                      </label>
                      <input
                        id="cp-stream-idle"
                        className="field"
                        type="number"
                        min={MIN_STREAM_IDLE_SECONDS}
                        max={MAX_STREAM_IDLE_SECONDS}
                        step="1"
                        placeholder={t('providers.customForm.inherit')}
                        value={idleSeconds}
                        onChange={(e) => {
                          setIdleSeconds(e.currentTarget.value);
                          setError(null);
                        }}
                      />
                      <p className="hint">{t('providers.customForm.idleHint')}</p>
                    </div>
                  ) : null}

                  {showKeyField ? (
                    <div>
                      <label className="label" htmlFor="cp-api-key">
                        {t('providers.customForm.apiKey')}{' '}
                        <span className="font-normal text-muted">
                          {t('providers.customForm.apiKeyOptional')}
                        </span>
                      </label>
                      {isEdit && !editingKey ? (
                        <div className="flex items-center gap-2">
                          <input
                            id="cp-api-key"
                            className="field font-mono"
                            type="text"
                            value={
                              initialData?.has_api_key
                                ? '••••••••••••'
                                : t('providers.customForm.noKeySet')
                            }
                            disabled
                            aria-label={t('providers.customForm.currentKeyAria')}
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            className="shrink-0"
                            onClick={() => {
                              setEditingKey(true);
                              setApiKey('');
                            }}
                          >
                            {t('providers.customForm.change')}
                          </Button>
                        </div>
                      ) : (
                        <input
                          id="cp-api-key"
                          className="field provider-detail__input--masked font-mono"
                          type="password"
                          autoComplete="new-password"
                          // i18n-ignore: key format sample
                          placeholder="sk-..."
                          value={apiKey}
                          onChange={(e) => setApiKey(e.currentTarget.value)}
                        />
                      )}
                    </div>
                  ) : null}

                  <div>
                    <div id="cp-models-label" className="label flex items-center gap-1">
                      {t('providers.customForm.models')}
                      {hasEstimatedPrices ? (
                        <InfoTooltip text={t('providers.customForm.estimatedPrice')} />
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-2" aria-labelledby="cp-models-label">
                      <div
                        className="hidden grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_28px] gap-2 text-xs text-muted sm:grid"
                        aria-hidden="true"
                      >
                        <span>{t('providers.customForm.modelName')}</span>
                        <span>{t('providers.customForm.inputPerM')}</span>
                        <span>{t('providers.customForm.outputPerM')}</span>
                        <span>{t('providers.customForm.contextWindow')}</span>
                        <span />
                      </div>
                      {rows.map((row, i) => (
                        <div
                          key={i}
                          className="grid grid-cols-[repeat(3,minmax(0,1fr))_28px] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_28px]"
                        >
                          <input
                            className="field col-span-3 sm:col-span-1"
                            type="text"
                            placeholder={t('providers.customForm.modelName')}
                            aria-label={t('providers.customForm.modelNameAria', { n: i + 1 })}
                            value={row.model_name}
                            onChange={(e) => updateRow(i, 'model_name', e.currentTarget.value)}
                          />
                          <input
                            className="field col-start-1 sm:col-start-auto"
                            type="text"
                            inputMode="decimal"
                            placeholder={t('providers.customForm.inputPlaceholder')}
                            aria-label={t('providers.customForm.inputAria', { n: i + 1 })}
                            value={row.input_price}
                            onChange={(e) => updateRow(i, 'input_price', e.currentTarget.value)}
                          />
                          <input
                            className="field"
                            type="text"
                            inputMode="decimal"
                            placeholder={t('providers.customForm.outputPlaceholder')}
                            aria-label={t('providers.customForm.outputAria', { n: i + 1 })}
                            value={row.output_price}
                            onChange={(e) => updateRow(i, 'output_price', e.currentTarget.value)}
                          />
                          <input
                            className="field"
                            type="text"
                            inputMode="numeric"
                            placeholder={t('providers.customForm.tokensPlaceholder')}
                            aria-label={t('providers.customForm.contextAria', { n: i + 1 })}
                            value={row.context_window}
                            onChange={(e) => updateRow(i, 'context_window', e.currentTarget.value)}
                          />
                          <button
                            type="button"
                            className="icon-btn row-start-1 col-start-4 sm:row-start-auto sm:col-start-auto"
                            onClick={() => removeRow(i)}
                            disabled={rows.length <= 1}
                            aria-label={t('providers.customForm.removeModelAria', { n: i + 1 })}
                            title={t('providers.customForm.remove')}
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                          {baseModelField(row, i)}
                        </div>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="self-start"
                        onClick={addRow}
                        disabled={!rows.at(-1)?.model_name.trim()}
                      >
                        {t('providers.customForm.addModel')}
                      </Button>
                    </div>
                  </div>
                </div>
              ),
            },
            { key: 'urls', label: t('providerSetup.urls.tab'), content: urlsSection },
          ]}
        />

        {error ? (
          <div className="form-error" role="alert">
            {error}
          </div>
        ) : null}

        <WindowFooter>
          <div className="flex w-full items-center justify-between gap-2">
            {isEdit ? (
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => setShowDeleteConfirm(true)}
              >
                {t('providers.customForm.deleteProvider')}
              </Button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              {props.embedded ? (
                <Button variant="ghost" size="sm" onClick={props.onBack}>
                  {t('common.cancel')}
                </Button>
              ) : null}
              <Button
                type="submit"
                // In a window this row renders in the footer, outside the form.
                form={formId}
                size="sm"
                className="provider-detail__action"
                busy={busy}
                disabled={!canSubmit}
              >
                {isEdit ? t('providers.customForm.saveChanges') : t('providers.customForm.connect')}
              </Button>
            </div>
          </div>
        </WindowFooter>
      </form>

      {showConnections ? (
        <div className="mt-5 border-t border-line pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs text-muted">{t('providers.customForm.keyPoolHint')}</span>
            {showAddKeyButton ? (
              <Button size="sm" className="shrink-0" onClick={() => setAddKeyOpen(true)}>
                <ListPlus size={14} aria-hidden="true" />
                {t('providers.customForm.addAnotherKey')}
              </Button>
            ) : null}
          </div>
          <ProviderKeyForm
            provDef={keyProviderDef}
            provId={`custom:${initialData!.id}`}
            agentName={agentName}
            isSubMode={false}
            connected={keysConnected}
            selectedAuthType="api_key"
            busy={keyBusy}
            setBusy={setKeyBusy}
            keyInput={keyInput}
            setKeyInput={setKeyInput}
            editing={keyEditing}
            setEditing={setKeyEditing}
            validationError={keyError}
            setValidationError={setKeyError}
            getKeyPrefixDisplay={keyPrefixDisplay}
            providers={loadedConnections ?? []}
            addKeyOpen={addKeyOpen}
            setAddKeyOpen={setAddKeyOpen}
            canDisconnect={false}
            onBack={() => {
              setKeyEditing(false);
              setKeyInput('');
            }}
            onUpdate={() => void connections.reload()}
          />
        </div>
      ) : null}

      <Modal
        open={showDeleteConfirm}
        title={t('providers.customForm.deleteProvider')}
        onClose={() => setShowDeleteConfirm(false)}
      >
        <p className="text-sm text-dim">
          {t('providers.customForm.deleteConfirmBefore')}{' '}
          <strong className="text-ink">{initialData?.name}</strong>
          {t('providers.customForm.deleteConfirmAfter')}
        </p>
        <div className="actions mt-4 flex justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowDeleteConfirm(false)}
            disabled={busy}
          >
            {t('providers.customForm.cancel')}
          </Button>
          <Button variant="danger" size="sm" onClick={() => void handleDelete()} busy={busy}>
            {t('providers.customForm.delete')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
