import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { deriveCustomProviderAlias } from 'thinker-shared';
import { createCustomProvider, getProviderTemplate } from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { t } from '../i18n/index.js';
import { useResource } from '../lib/use-resource.js';
import { Button, WindowFooter } from './ui.js';

interface Props {
  agentName: string;
  /** Names already taken in the organization (the default avoids them). */
  takenNames?: readonly string[];
  onCreated: () => void;
  onCancel: () => void;
}

interface Deployment {
  name: string;
  model: string;
}

function freeName(taken: readonly string[]): string {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'Azure' : `Azure ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/**
 * Connects an Azure OpenAI or AI Foundry resource. A key can't list the
 * deployments, so the user names them; the model each one serves tells
 * Thinker its limits, its price and, for Claude, the API to call.
 */
export default function AzureProviderForm({ agentName, takenNames, onCreated, onCancel }: Props) {
  const formId = useId();
  const listId = useId();
  const [name, setName] = useState(() => freeName(takenNames ?? []));
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [rows, setRows] = useState<Deployment[]>([{ name: '', model: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Suggestions only: any model name can be typed.
  const catalog = useResource(async () => {
    try {
      return (await getProviderTemplate(agentName, 'azure')).models.map((m) => m.model_name);
    } catch {
      return [];
    }
  }, [agentName]);

  const deployments = rows
    .map((row) => ({ name: row.name.trim(), model: row.model.trim() }))
    .filter((row) => row.name);
  const canSubmit =
    !!name.trim() && !!url.trim() && !!apiKey.trim() && deployments.length > 0 && !busy;

  const update = (index: number, change: Partial<Deployment>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await createCustomProvider(agentName, {
        name: name.trim(),
        alias: deriveCustomProviderAlias(name.trim()),
        base_url: url.trim(),
        api_kind: 'azure',
        apiKey: apiKey.trim(),
        models: deployments.map((row) => ({
          model_name: row.name,
          // The usual case is a deployment named after its model.
          base_model: row.model || row.name,
        })),
      });
      toast.success(t('providers.customForm.connectedToast', { name: name.trim() }));
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('providers.customForm.createFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      id={formId}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div>
        <label className="label" htmlFor="azure-name">
          {t('providers.customForm.providerName')}
        </label>
        <input
          id="azure-name"
          className="field"
          type="text"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="azure-url">
          {t('providerSetup.azure.resourceUrl')}
        </label>
        <input
          id="azure-url"
          className="field"
          type="url"
          autoFocus
          // i18n-ignore: URL sample
          placeholder="https://my-resource.openai.azure.com"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
        />
        <p className="hint">{t('providerSetup.azure.resourceUrlHint')}</p>
      </div>
      <div>
        <label className="label" htmlFor="azure-key">
          {t('providers.customForm.apiKey')}
        </label>
        <input
          id="azure-key"
          className="field provider-detail__input--masked font-mono"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(e) => setApiKey(e.currentTarget.value)}
        />
      </div>
      <fieldset className="m-0 border-0 p-0">
        <legend className="label">{t('providerSetup.azure.deployments')}</legend>
        <div className="flex flex-col gap-2">
          {rows.map((row, i) => (
            <div
              key={i}
              className="grid grid-cols-[repeat(2,minmax(0,1fr))_28px] items-center gap-2"
            >
              <input
                className="field"
                type="text"
                maxLength={100}
                placeholder={t('providerSetup.azure.deploymentPlaceholder')}
                aria-label={t('providerSetup.azure.deploymentAria', { n: i + 1 })}
                value={row.name}
                onChange={(e) => update(i, { name: e.currentTarget.value })}
              />
              <input
                className="field"
                type="text"
                maxLength={100}
                list={listId}
                placeholder={t('providerSetup.azure.servedPlaceholder')}
                aria-label={t('providerSetup.azure.servedAria', { n: i + 1 })}
                value={row.model}
                onChange={(e) => update(i, { model: e.currentTarget.value })}
              />
              <button
                type="button"
                className="icon-btn"
                disabled={rows.length <= 1}
                aria-label={t('providerSetup.azure.removeAria', { n: i + 1 })}
                onClick={() => setRows((prev) => prev.filter((_, at) => at !== i))}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          <datalist id={listId}>
            {(catalog.data ?? []).map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={!rows.at(-1)?.name.trim()}
            onClick={() => setRows((prev) => [...prev, { name: '', model: '' }])}
          >
            {t('providerSetup.azure.addDeployment')}
          </Button>
        </div>
        <p className="hint">{t('providerSetup.azure.deploymentsHint')}</p>
      </fieldset>

      {error ? (
        <div className="form-error" role="alert">
          {error}
        </div>
      ) : null}

      <WindowFooter>
        <div className="flex w-full justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} size="sm" busy={busy} disabled={!canSubmit}>
            {t('providers.customForm.connect')}
          </Button>
        </div>
      </WindowFooter>
    </form>
  );
}
