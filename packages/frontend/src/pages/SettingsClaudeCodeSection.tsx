import { useEffect, useState } from 'react';
import { getClaudeCodeSettings, updateClaudeCodeSettings } from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { useResource } from '../lib/use-resource.js';
import { Button, Panel } from '../components/ui.js';
import { t } from '../i18n/index.js';

/** The settings as an object, null when empty, undefined when they are not valid. */
function parse(text: string): Record<string, unknown> | null | undefined {
  if (!text.trim()) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Claude Code settings delivered to the sessions signed in to this harness. */
export default function SettingsClaudeCodeSection({ agentName }: { agentName: string }) {
  const config = useResource(() => getClaudeCodeSettings(agentName), [agentName]);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const saved = config.data?.settings ? JSON.stringify(config.data.settings, null, 2) : '';
  useEffect(() => setText(saved), [saved]);

  const settings = parse(text);
  const save = async () => {
    if (settings === undefined) return;
    setSaving(true);
    try {
      config.setData(await updateClaudeCodeSettings(agentName, settings));
      toast.success(t('harnesses.claudeCode.savedToast'));
    } catch {
      // fetchMutate already shows the backend error.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title={t('harnesses.claudeCode.title')}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-dim">{t('harnesses.claudeCode.desc')}</p>
        <textarea
          className="field min-h-32 py-2 font-mono text-xs"
          aria-label={t('harnesses.claudeCode.title')}
          // i18n-ignore: a Claude Code settings file
          placeholder={'{\n  "permissions": { "deny": ["WebFetch"] }\n}'}
          spellCheck={false}
          value={text}
          disabled={config.loading || saving}
          onChange={(event) => setText(event.target.value)}
        />
        {settings === undefined ? (
          <div className="form-error" role="alert">
            {t('harnesses.claudeCode.invalid')}
          </div>
        ) : null}
        <div>
          <Button
            onClick={() => void save()}
            disabled={saving || settings === undefined || text === saved}
          >
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
