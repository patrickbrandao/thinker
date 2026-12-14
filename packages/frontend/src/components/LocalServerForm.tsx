import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Server, Trash2 } from 'lucide-react';
import { LOCAL_DEFAULT_CONTEXT_WINDOW, mergeLocalModel } from 'thinker-shared';
import {
  createCustomProvider,
  deleteCustomProvider,
  getCustomProviders,
  getLocalServerDefaults,
  invalidateCustomProvidersCache,
  probeLocalServer,
  refreshProviderModels,
  updateCustomProvider,
  type CustomProviderData,
  type CustomProviderModel,
  type LocalModelCapability,
  type LocalProbeModel,
  type LocalServerConfig,
  type LocalServerType,
} from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { t } from '../i18n/index.js';
import { useResource } from '../lib/use-resource.js';
import { providerIcon } from './ProviderIcon.js';
import { Badge, Button, Field, cx, WindowFooter } from './ui.js';
import { SectionTabs, type FormLayout } from './TabbedWindow.js';

export const LOCAL_SERVER_TYPE_NAMES: Record<LocalServerType, string> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  llamacpp: 'llama.cpp',
  vllm: 'vLLM',
  sglang: 'SGLang',
  generic: 'OpenAI-compatible',
  searxng: 'SearXNG',
};

interface Props {
  agentName: string;
  type: LocalServerType;
  /** Edit an existing server; omitted for "Add server". */
  editData?: CustomProviderData;
  /** Names already taken in the organization (new servers get a free default). */
  takenNames?: readonly string[];
  onSaved: () => void;
  /** False stops the save: another tab of the window has an invalid field. */
  canSave?: () => boolean;
  /** After Remove server; defaults to onSaved. */
  onDeleted?: () => void;
  onCancel: () => void;
  /** Inside a window whose title already names the server: no title row. */
  embedded?: boolean;
  /** Lay the form out as window tabs (server, models) with its actions in a footer. */
  layout?: FormLayout;
}

interface FormState {
  name: string;
  scheme: 'http' | 'https';
  host: string;
  port: string;
  path_prefix: string;
  apiKey: string;
  request_timeout_s: string;
  probe_timeout_s: string;
}

interface ProbeState {
  version?: string;
  base_url: string;
  models: LocalProbeModel[];
}

const CAPABILITIES: LocalModelCapability[] = ['tools', 'vision', 'reasoning'];

/** A model as first picked from what the server reports: nothing typed yet. */
function pickedModel({
  loaded: _loaded,
  aliases: _aliases,
  ...model
}: LocalProbeModel): CustomProviderModel {
  return { ...model, manual: [] };
}

/** The model being added (index null) or edited in the Models tab. */
interface ModelDraft {
  index: number | null;
  name: string;
  /** The entry when the edit began: what differs from it was typed. */
  before?: CustomProviderModel;
  ctx: string;
  caps: LocalModelCapability[];
}

function freeName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!lower.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

function toForm(name: string, config: LocalServerConfig): FormState {
  return {
    name,
    scheme: config.scheme,
    host: config.host,
    port: String(config.port),
    path_prefix: config.path_prefix,
    apiKey: '',
    request_timeout_s: String(Math.round(config.request_timeout_ms / 1000)),
    probe_timeout_s: String(Math.round(config.probe_timeout_ms / 1000)),
  };
}

function toConfig(form: FormState): Partial<LocalServerConfig> {
  return {
    scheme: form.scheme,
    host: form.host.trim(),
    port: Number(form.port),
    path_prefix: form.path_prefix.trim(),
    request_timeout_ms: Math.round(Number(form.request_timeout_s) * 1000),
    probe_timeout_ms: Math.round(Number(form.probe_timeout_s) * 1000),
  };
}

function formError(form: FormState): string | null {
  if (!form.name.trim()) return t('providerSetup.localServer.errName');
  if (!form.host.trim()) return t('providerSetup.localServer.errHost');
  const port = Number(form.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return t('providerSetup.localServer.errPort');
  }
  for (const v of [form.request_timeout_s, form.probe_timeout_s]) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 1 || n > 3600) return t('providerSetup.localServer.errTimeout');
  }
  return null;
}

/**
 * Add or edit one local server (Ollama, LM Studio, llama.cpp): every
 * connection setting is editable and pre-filled with the type's defaults, the
 * connection test uses the software's own endpoints, and the models to route
 * are picked from what the server reports. Prices are always zero.
 */
export default function LocalServerForm(props: Props) {
  const typeName = LOCAL_SERVER_TYPE_NAMES[props.type];
  const isEdit = !!props.editData;

  const defaults = useResource(async () => {
    const all = await getLocalServerDefaults(props.agentName);
    return all.find((d) => d.type === props.type) ?? null;
  }, [props.agentName, props.type]);

  const [form, setForm] = useState<FormState | null>(null);
  const [probe, setProbe] = useState<ProbeState | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(props.editData?.models.map((m) => m.model_name) ?? []),
  );
  // Edit: the configured model list, changed by hand in the Models tab.
  const [entries, setEntries] = useState<CustomProviderModel[]>(() => props.editData?.models ?? []);
  const entriesTouched = useRef(false);
  const changeEntries = (update: (prev: CustomProviderModel[]) => CustomProviderModel[]) => {
    entriesTouched.current = true;
    setEntries(update);
  };
  const editId = props.editData?.id;
  // The periodic refresh rewrites the stored models: start from the current
  // ones, or saving would put back (and pin as typed) what the page had loaded.
  useEffect(() => {
    if (!editId) return;
    let live = true;
    invalidateCustomProvidersCache();
    void getCustomProviders(props.agentName).then(
      (list) => {
        const stored = list.find((cp) => cp.id === editId);
        if (live && stored && !entriesTouched.current) setEntries(stored.models);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [editId, props.agentName]);
  const [draft, setDraft] = useState<ModelDraft | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  // Edit: drop the stored key on save (keyless server).
  const [clearKey, setClearKey] = useState(false);

  const initial = useMemo<FormState | null>(() => {
    if (props.editData?.local_config) {
      return toForm(props.editData.name, props.editData.local_config);
    }
    if (!defaults.data) return null;
    return toForm(freeName(typeName, props.takenNames ?? []), defaults.data.config);
  }, [props.editData, defaults.data, typeName, props.takenNames]);
  const current = form ?? initial;

  const set = (patch: Partial<FormState>) => {
    if (!current) return;
    setForm({ ...current, ...patch });
    // Settings changed: the last test no longer describes this server.
    if (!('name' in patch && Object.keys(patch).length === 1)) setProbe(null);
  };

  const runProbe = async () => {
    if (!current) return;
    const err = formError(current);
    if (err) {
      setProbeError(err);
      return;
    }
    setProbing(true);
    setProbeError(null);
    try {
      const result = await probeLocalServer(props.agentName, {
        local_type: props.type,
        local_config: toConfig(current),
        ...(current.apiKey ? { apiKey: current.apiKey } : {}),
        // The stored key is reused for the test unless it is being removed.
        ...(props.editData && !clearKey ? { provider_id: props.editData.id } : {}),
      });
      setProbe(result);
      if (isEdit) {
        // What the server says now replaces what it said before, not what was typed.
        const reported = new Map(result.models.map((m) => [m.model_name, m]));
        changeEntries((prev) =>
          prev.map((m) => {
            const found = reported.get(m.model_name);
            return found ? mergeLocalModel(m, found, true) : m;
          }),
        );
        return;
      }
      const names = result.models.map((m) => m.model_name);
      setSelected((prev) => {
        // A new server starts with the models already in memory (or everything,
        // when none is loaded or the server doesn't say); an edit keeps its picks.
        if (!isEdit && !probe) {
          const loaded = result.models.filter((m) => m.loaded).map((m) => m.model_name);
          return new Set(loaded.length ? loaded : names);
        }
        const available = new Set(names);
        return new Set([...prev].filter((n) => available.has(n)));
      });
    } catch (e) {
      setProbe(null);
      setProbeError(e instanceof Error ? e.message : t('providerSetup.local.couldNotReach'));
    } finally {
      setProbing(false);
    }
  };

  const toggle = (name: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const save = async () => {
    if (!current) return;
    const err = formError(current);
    if (err) {
      setProbeError(err);
      return;
    }
    if (isEdit) {
      if (entries.length === 0) {
        setProbeError(t('providerSetup.localServer.errModelsEmpty'));
        return;
      }
      if (props.canSave && !props.canSave()) return;
      setSaving(true);
      try {
        await updateCustomProvider(props.agentName, props.editData!.id, {
          ...(current.name.trim() !== props.editData!.name ? { name: current.name.trim() } : {}),
          local_config: toConfig(current),
          ...(current.apiKey ? { apiKey: current.apiKey } : clearKey ? { apiKey: null } : {}),
          models: entries.map((m) => ({
            ...m,
            input_price_per_million_tokens: 0,
            output_price_per_million_tokens: 0,
          })),
        });
        toast.success(t('providerSetup.local.updated', current.name.trim(), entries.length));
        // A model added by hand with no window: read it from the server now. One
        // that is off is read by the next periodic refresh.
        if (entries.some((m) => m.context_window === undefined)) {
          void refreshProviderModels(
            props.agentName,
            `custom:${props.editData!.id}`,
            'local',
          ).catch(() => undefined);
        }
        props.onSaved();
      } catch (e) {
        setProbeError(
          e instanceof Error
            ? e.message
            : t('providerSetup.local.failedConnect', { name: current.name }),
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    const known = new Map<string, LocalProbeModel>(
      (props.editData?.models ?? []).map((m) => [m.model_name, m]),
    );
    for (const m of probe?.models ?? []) known.set(m.model_name, m);
    const models = [...selected]
      .filter((n) => known.has(n))
      .map((n) => {
        const m = known.get(n)!;
        return {
          ...pickedModel(m),
          input_price_per_million_tokens: 0,
          output_price_per_million_tokens: 0,
        };
      });
    if (models.length === 0) {
      setProbeError(t('providerSetup.localServer.errModels'));
      return;
    }
    setSaving(true);
    try {
      if (props.editData) {
        await updateCustomProvider(props.agentName, props.editData.id, {
          ...(current.name.trim() !== props.editData.name ? { name: current.name.trim() } : {}),
          local_config: toConfig(current),
          ...(current.apiKey ? { apiKey: current.apiKey } : {}),
          models,
        });
        toast.success(t('providerSetup.local.updated', current.name.trim(), models.length));
      } else {
        await createCustomProvider(props.agentName, {
          name: current.name.trim(),
          local_type: props.type,
          local_config: toConfig(current),
          ...(current.apiKey ? { apiKey: current.apiKey } : {}),
          models,
        });
        toast.success(t('providerSetup.local.connectedModels', current.name.trim(), models.length));
      }
      props.onSaved();
    } catch (e) {
      setProbeError(
        e instanceof Error
          ? e.message
          : t('providerSetup.local.failedConnect', { name: current.name }),
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!props.editData) return;
    setDeleting(true);
    try {
      await deleteCustomProvider(props.agentName, props.editData.id);
      toast.success(t('providerSetup.local.disconnected', { name: props.editData.name }));
      (props.onDeleted ?? props.onSaved)();
    } catch (e) {
      toast.error(
        e instanceof Error
          ? e.message
          : t('providerSetup.local.failedDisconnect', { name: props.editData.name }),
      );
    } finally {
      setDeleting(false);
    }
  };

  if (!current) {
    return (
      <div className="flex items-center gap-2 py-3 text-sm text-muted">
        <span className="spinner" aria-hidden="true" />
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  // Edits keep the stored model list until a new test replaces it.
  const listed: LocalProbeModel[] = probe?.models ?? props.editData?.models ?? [];
  const id = (field: string) => `ls-${props.type}-${field}`;
  const defaultsHint = defaults.data
    ? t('providerSetup.localServer.defaultsHint', {
        port: String(defaults.data.default_port),
        env: defaults.data.env,
      })
    : null;

  const header = (
    <>
      {props.embedded ? (
        <div className="text-xs text-muted">{defaultsHint}</div>
      ) : (
        <div className="flex items-center gap-3">
          <span className="inline-flex size-8 items-center justify-center">
            {providerIcon(props.type, 28)}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink">
              {isEdit
                ? t('providerSetup.localServer.editTitle', { type: typeName })
                : t('providerSetup.localServer.addTitle', { type: typeName })}
            </div>
            <div className="text-xs text-muted">{defaultsHint}</div>
          </div>
        </div>
      )}
    </>
  );
  const prefix = current.path_prefix.trim().replace(/^\/*/, '/').replace(/\/+$/, '');
  const serverUrl = `${current.scheme}://${current.host.trim() || '…'}:${current.port}${prefix}`;
  // Scheme, host, port and path prefix live on the URLs tab (ADR 0012).
  const urlsSection = (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void runProbe();
      }}
    >
      <p className="m-0 text-sm text-muted">{t('providerSetup.localServer.urlsIntro')}</p>
      <div className="grid grid-cols-[7rem_1fr_6rem] gap-2">
        <Field label={t('providerSetup.localServer.scheme')} htmlFor={id('scheme')}>
          <select
            id={id('scheme')}
            className="field"
            value={current.scheme}
            onChange={(e) => set({ scheme: e.currentTarget.value as 'http' | 'https' })}
          >
            {/* i18n-ignore: URL scheme */}
            <option value="http">http</option>
            {/* i18n-ignore: URL scheme */}
            <option value="https">https</option>
          </select>
        </Field>
        <Field label={t('providerSetup.localServer.host')} htmlFor={id('host')}>
          <input
            id={id('host')}
            className="field font-mono"
            type="text"
            placeholder="192.168.1.20"
            value={current.host}
            onChange={(e) => set({ host: e.currentTarget.value })}
          />
        </Field>
        <Field label={t('providerSetup.localServer.port')} htmlFor={id('port')}>
          <input
            id={id('port')}
            className="field font-mono"
            type="number"
            min={1}
            max={65535}
            value={current.port}
            onChange={(e) => set({ port: e.currentTarget.value })}
          />
        </Field>
      </div>
      <Field
        label={t('providerSetup.localServer.pathPrefix')}
        hint={t(
          props.type === 'llamacpp'
            ? 'providerSetup.localServer.pathPrefixHintLlamacpp'
            : 'providerSetup.localServer.pathPrefixHint',
        )}
        htmlFor={id('prefix')}
      >
        <input
          id={id('prefix')}
          className="field font-mono"
          type="text"
          placeholder="/"
          value={current.path_prefix}
          onChange={(e) => set({ path_prefix: e.currentTarget.value })}
        />
      </Field>
    </form>
  );
  const serverSection = (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void runProbe();
        }}
      >
        <Field label={t('providerSetup.localServer.name')} htmlFor={id('name')}>
          <input
            id={id('name')}
            className="field"
            type="text"
            maxLength={50}
            value={current.name}
            onChange={(e) => set({ name: e.currentTarget.value })}
          />
        </Field>
        <p className="m-0 text-xs text-muted" data-testid="local-server-url">
          {t('providerSetup.localServer.urlSummary', { url: serverUrl })}
        </p>
        <Field
          label={t('providerSetup.localServer.apiKey')}
          hint={
            clearKey
              ? t('providerSetup.localServer.keyWillBeRemoved')
              : props.editData?.has_api_key
                ? t('providerSetup.localServer.apiKeyStored')
                : t('providerSetup.localServer.apiKeyHint')
          }
          htmlFor={id('key')}
        >
          <div className="flex items-center gap-2">
            <input
              id={id('key')}
              className="field provider-detail__input--masked min-w-0 flex-1 font-mono"
              type="password"
              autoComplete="off"
              placeholder={props.editData?.has_api_key && !clearKey ? '••••••••' : ''}
              disabled={clearKey}
              value={current.apiKey}
              onChange={(e) => set({ apiKey: e.currentTarget.value })}
            />
            {props.editData?.has_api_key ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (!clearKey) set({ apiKey: '' });
                  else setProbe(null);
                  setClearKey(!clearKey);
                }}
              >
                {clearKey
                  ? t('providerSetup.localServer.keepKey')
                  : t('providerSetup.localServer.removeKey')}
              </Button>
            ) : null}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field
            label={t('providerSetup.localServer.requestTimeout')}
            hint={t('providerSetup.localServer.requestTimeoutHint')}
            htmlFor={id('rt')}
          >
            <input
              id={id('rt')}
              className="field"
              type="number"
              min={1}
              max={3600}
              value={current.request_timeout_s}
              onChange={(e) => set({ request_timeout_s: e.currentTarget.value })}
            />
          </Field>
          <Field label={t('providerSetup.localServer.probeTimeout')} htmlFor={id('pt')}>
            <input
              id={id('pt')}
              className="field"
              type="number"
              min={1}
              max={3600}
              value={current.probe_timeout_s}
              onChange={(e) => set({ probe_timeout_s: e.currentTarget.value })}
            />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm" variant="ghost" busy={probing}>
            <RefreshCw size={14} aria-hidden="true" />
            {t('providerSetup.localServer.test')}
          </Button>
        </div>
      </form>

      {probeError ? (
        <div className="notice whitespace-pre-line" role="alert">
          <Server aria-hidden="true" />
          <span>{probeError}</span>
        </div>
      ) : null}

      {probe ? (
        <div className="notice is-info">
          <Server aria-hidden="true" />
          <span>
            {probe.version
              ? t('providerSetup.localServer.reachableVersion', {
                  url: probe.base_url,
                  version: probe.version,
                })
              : t('providerSetup.localServer.reachable', { url: probe.base_url })}
          </span>
        </div>
      ) : null}
    </div>
  );
  const modelsSection = (
    <>
      {listed.length > 0 ? (
        <div
          className={cx(
            'flex flex-col border-t border-line',
            !props.layout && 'max-h-60 overflow-y-auto',
          )}
        >
          {listed.map((m) => {
            const on = selected.has(m.model_name);
            return (
              <button
                key={m.model_name}
                type="button"
                role="switch"
                aria-checked={on}
                className="provider-toggle flex w-full items-center justify-between gap-3 border-b border-line bg-transparent py-2 text-left"
                onClick={() => toggle(m.model_name)}
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm text-ink">{m.model_name}</span>
                  {m.context_window ? (
                    <Badge mono>
                      {t('providerSetup.localServer.ctx', {
                        n: m.context_window.toLocaleString('en-US'),
                      })}
                    </Badge>
                  ) : null}
                  {'loaded' in m && m.loaded ? (
                    <Badge tone="ok">{t('providerSetup.localServer.loaded')}</Badge>
                  ) : null}
                  {m.output_modalities
                    ?.filter((kind) => kind !== 'text')
                    .map((kind) => (
                      <Badge key={kind} tone="outline">
                        {t(`providerSetup.localServer.out.${kind}` as const)}
                      </Badge>
                    ))}
                  {m.capabilities?.map((c) => (
                    <Badge key={c} tone="outline">
                      {t(`providerSetup.localServer.cap.${c}` as const)}
                    </Badge>
                  ))}
                </span>
                <span
                  aria-hidden="true"
                  // `.switch` draws its on state from aria-checked.
                  aria-checked={on}
                  className={cx(
                    'switch provider-toggle__switch shrink-0',
                    on && 'provider-toggle__switch--on',
                  )}
                />
              </button>
            );
          })}
        </div>
      ) : probe ? (
        <div className="text-sm text-muted">
          {t('providerSetup.local.noModelsLoaded', { url: probe.base_url, name: typeName })}
        </div>
      ) : null}
    </>
  );
  const capBadges = (m: CustomProviderModel | LocalProbeModel) => (
    <>
      {m.context_window ? (
        <Badge
          mono
          title={m.context_source === 'max' ? t('providerSetup.localServer.ctxMaxHint') : undefined}
        >
          {t(
            m.context_source === 'max'
              ? 'providerSetup.localServer.ctxMax'
              : 'providerSetup.localServer.ctx',
            { n: m.context_window.toLocaleString('en-US') },
          )}
        </Badge>
      ) : null}
      {m.output_modalities
        ?.filter((kind) => kind !== 'text')
        .map((kind) => (
          <Badge key={kind} tone="outline">
            {t(`providerSetup.localServer.out.${kind}` as const)}
          </Badge>
        ))}
      {m.capabilities?.map((c) => (
        <Badge key={c} tone="outline">
          {t(`providerSetup.localServer.cap.${c}` as const)}
        </Badge>
      ))}
      {m.reasoning?.efforts.length ? (
        <span className="text-xs text-muted">
          {t('providerSetup.localServer.efforts', { levels: m.reasoning.efforts.join(', ') })}
        </span>
      ) : null}
      {'manual' in m && m.manual?.length ? (
        <span className="text-xs text-muted">{t('providerSetup.localServer.manual')}</span>
      ) : null}
    </>
  );

  const startDraft = (index: number | null) => {
    const m = index === null ? null : entries[index]!;
    setDraftError(null);
    setDraft({
      index,
      name: m?.model_name ?? '',
      before: m ?? undefined,
      ctx: m?.context_window ? String(m.context_window) : '',
      caps: m?.capabilities ?? [],
    });
  };

  const commitDraft = () => {
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) return setDraftError(t('providerSetup.localServer.errModelName'));
    if (entries.some((m, i) => i !== draft.index && m.model_name === name)) {
      return setDraftError(t('providerSetup.localServer.errModelDup'));
    }
    const ctx = draft.ctx.trim() ? Number(draft.ctx) : undefined;
    if (ctx !== undefined && (!Number.isInteger(ctx) || ctx < 1)) {
      return setDraftError(t('providerSetup.localServer.errContext'));
    }
    // A renamed entry is another model: nothing known about the old one applies.
    const { before } = draft;
    const known =
      draft.index !== null && before?.model_name === name ? entries[draft.index] : undefined;
    const manual = new Set(known?.manual);
    const entry: CustomProviderModel = { ...known, model_name: name };
    if (ctx !== before?.context_window) {
      delete entry.context_source;
      entry.context_window = ctx;
      // Emptied: the next reading of the server fills it again.
      if (ctx) manual.add('context_window');
      else manual.delete('context_window');
    }
    const hadCaps = before?.capabilities ?? [];
    if (CAPABILITIES.some((c) => hadCaps.includes(c) !== draft.caps.includes(c))) {
      entry.capabilities = [
        ...hadCaps.filter((c) => !CAPABILITIES.includes(c)),
        ...draft.caps.filter((c) => CAPABILITIES.includes(c)),
      ];
      // Unticked by hand is "does not have it", not "unknown".
      entry.unsupported = CAPABILITIES.filter(
        (c) => !draft.caps.includes(c) && (hadCaps.includes(c) || before?.unsupported?.includes(c)),
      );
      manual.add('capabilities');
      // An entry older than `manual`: its window may have been typed too.
      if (
        known &&
        !known.manual &&
        entry.context_window &&
        entry.context_window !== LOCAL_DEFAULT_CONTEXT_WINDOW
      ) {
        manual.add('context_window');
      }
    }
    // Opening and saving an older entry unchanged leaves it as it was.
    if (manual.size > 0 || known?.manual || !known || ctx === undefined) entry.manual = [...manual];
    changeEntries((prev) =>
      draft.index === null ? [...prev, entry] : prev.map((m, i) => (i === draft.index ? entry : m)),
    );
    setDraft(null);
  };

  /** Drop what was typed: the server's own answer applies from the next reading on. */
  const followServer = () => {
    if (!draft || draft.index === null) return;
    const index = draft.index;
    const report = probe?.models.find((m) => m.model_name === entries[index]?.model_name);
    changeEntries((prev) =>
      prev.map((m, i) => {
        if (i !== index) return m;
        const reset = { ...m, manual: [] };
        return report ? mergeLocalModel(reset, report, true) : reset;
      }),
    );
    setDraft(null);
  };

  const draftForm = draft ? (
    <div className="flex flex-col gap-3 rounded-control border border-line bg-elev p-3">
      <Field
        label={t('providerSetup.localServer.modelName')}
        hint={t('providerSetup.localServer.modelNameHint')}
        htmlFor={id('m-name')}
      >
        <input
          id={id('m-name')}
          className="field font-mono"
          type="text"
          maxLength={100}
          autoFocus
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            }
          }}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label={t('providerSetup.localServer.contextWindow')}
          hint={t('providerSetup.localServer.contextWindowHint')}
          htmlFor={id('m-ctx')}
        >
          <input
            id={id('m-ctx')}
            className="field"
            type="number"
            min={1}
            value={draft.ctx}
            onChange={(e) => setDraft({ ...draft, ctx: e.currentTarget.value })}
          />
        </Field>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-xs font-medium text-ink">
            {t('providerSetup.localServer.capabilities')}
          </legend>
          <div className="flex flex-wrap gap-3">
            {CAPABILITIES.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={draft.caps.includes(c)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      caps: e.currentTarget.checked
                        ? CAPABILITIES.filter((x) => x === c || draft.caps.includes(x))
                        : draft.caps.filter((x) => x !== c),
                    })
                  }
                />
                {t(`providerSetup.localServer.cap.${c}` as const)}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {draftError ? (
        <div className="text-xs text-danger" role="alert">
          {draftError}
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        {draft.index !== null && entries[draft.index]?.manual?.length ? (
          <Button
            size="sm"
            variant="ghost"
            className="mr-auto"
            title={t('providerSetup.localServer.followServerHint')}
            onClick={followServer}
          >
            {t('providerSetup.localServer.followServer')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" onClick={commitDraft}>
          {draft.index === null ? t('common.add') : t('common.save')}
        </Button>
      </div>
    </div>
  ) : null;

  const configured = new Set(entries.map((m) => m.model_name));
  const discovered = (probe?.models ?? []).filter((m) => !configured.has(m.model_name));
  const editModelsSection = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button size="sm" variant="ghost" busy={probing} onClick={() => void runProbe()}>
          <RefreshCw size={14} aria-hidden="true" />
          {t('providerSetup.localServer.fetchModels')}
        </Button>
        <Button size="sm" disabled={!!draft} onClick={() => startDraft(null)}>
          <Plus size={14} aria-hidden="true" />
          {t('providerSetup.localServer.addModel')}
        </Button>
      </div>
      {/* Unlaid-out, the server section above already shows the error. */}
      {probeError && props.layout ? (
        <div className="notice whitespace-pre-line" role="alert">
          <Server aria-hidden="true" />
          <span>{probeError}</span>
        </div>
      ) : null}
      {draft?.index === null ? draftForm : null}
      {entries.length === 0 ? (
        <div className="text-sm text-muted">
          {t('providerSetup.localServer.noConfiguredModels')}
        </div>
      ) : (
        <div className="flex flex-col border-t border-line">
          {entries.map((m, i) =>
            draft?.index === i ? (
              <div key={m.model_name} className="border-b border-line py-2">
                {draftForm}
              </div>
            ) : (
              <div
                key={m.model_name}
                className="flex items-center justify-between gap-3 border-b border-line py-2"
              >
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="truncate font-mono text-sm text-ink">{m.model_name}</span>
                  {capBadges(m)}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('providerSetup.localServer.editModel', { name: m.model_name })}
                    title={t('common.edit')}
                    disabled={!!draft}
                    onClick={() => startDraft(i)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t('providerSetup.localServer.removeModel', { name: m.model_name })}
                    title={t('common.remove')}
                    disabled={!!draft}
                    onClick={() => changeEntries((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </Button>
                </span>
              </div>
            ),
          )}
        </div>
      )}
      {probe ? (
        <div className="flex flex-col gap-2">
          <div className="text-xs font-medium text-muted">
            {t('providerSetup.localServer.available')}
          </div>
          {discovered.length === 0 ? (
            <div className="text-sm text-muted">{t('providerSetup.localServer.allAdded')}</div>
          ) : (
            <div className="flex flex-col border-t border-line">
              {discovered.map((m) => (
                <div
                  key={m.model_name}
                  className="flex items-center justify-between gap-3 border-b border-line py-2"
                >
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="truncate font-mono text-sm text-ink">{m.model_name}</span>
                    {capBadges(m)}
                    {m.loaded ? (
                      <Badge tone="ok">{t('providerSetup.localServer.loaded')}</Badge>
                    ) : null}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => changeEntries((prev) => [...prev, pickedModel(m)])}
                  >
                    <Plus size={14} aria-hidden="true" />
                    {t('common.add')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );

  const actions = (
    <div className="flex w-full items-center justify-end gap-3">
      {isEdit ? (
        <Button
          size="sm"
          variant="ghost"
          className="mr-auto"
          busy={deleting}
          onClick={() => void remove()}
        >
          {t('providerSetup.localServer.remove')}
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" onClick={props.onCancel}>
        {t('common.cancel')}
      </Button>
      <Button
        size="sm"
        busy={saving}
        disabled={
          isEdit
            ? entries.length === 0 || probing || !!draft
            : selected.size === 0 || probing || !probe
        }
        onClick={() => void save()}
      >
        {isEdit ? t('common.saveChanges') : t('providerSetup.local.connectModels', selected.size)}
      </Button>
    </div>
  );

  if (props.layout) {
    return props.layout({
      sections: [
        {
          key: 'server',
          label: t('providers.detail.manageTab.server'),
          content: (
            <div className="flex flex-col gap-4">
              {header}
              {serverSection}
            </div>
          ),
        },
        { key: 'urls', label: t('providerSetup.urls.tab'), content: urlsSection },
        {
          key: 'models',
          label: t('providers.detail.manageTab.models'),
          content: isEdit ? editModelsSection : modelsSection,
        },
      ],
      actions,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {header}
      <SectionTabs
        label={typeName}
        sections={[
          {
            key: 'server',
            label: t('providers.detail.manageTab.server'),
            content: (
              <div className="flex flex-col gap-4">
                {serverSection}
                {isEdit ? editModelsSection : modelsSection}
              </div>
            ),
          },
          { key: 'urls', label: t('providerSetup.urls.tab'), content: urlsSection },
        ]}
      />
      <WindowFooter>{actions}</WindowFooter>
    </div>
  );
}
