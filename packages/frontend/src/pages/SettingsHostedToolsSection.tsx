import { useRef, useState } from 'react';
import {
  getHostedToolsPolicy,
  updateHostedToolsPolicy,
  type HostedToolsPolicy,
} from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { useResource } from '../lib/use-resource.js';
import { Panel } from '../components/ui.js';
import Select from '../components/Select.js';
import SettingsRow from './SettingsRow.js';
import { t } from '../i18n/index.js';

const POLICIES: HostedToolsPolicy[] = ['drop', 'strict'];

export default function SettingsHostedToolsSection({ agentName }: { agentName: string }) {
  const config = useResource(() => getHostedToolsPolicy(agentName), [agentName]);
  const [saving, setSaving] = useState(false);
  const currentAgent = useRef(agentName);
  currentAgent.current = agentName;

  const ready = !config.loading && !config.error;
  const policy: HostedToolsPolicy = ready ? (config.data?.policy ?? 'drop') : 'drop';
  const busy = saving || !ready;

  const change = async (next: HostedToolsPolicy) => {
    if (busy || next === policy) return;
    const target = agentName;
    setSaving(true);
    try {
      const saved = await updateHostedToolsPolicy(target, next);
      if (currentAgent.current === target) {
        config.setData(saved);
        toast.success(t('harnesses.hostedTools.savedToast'));
      }
    } catch {
      // fetchMutate already shows the backend error.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title={t('harnesses.hostedTools.title')}>
      <SettingsRow
        title={t('harnesses.hostedTools.label')}
        description={t(`harnesses.hostedTools.${policy}Desc`)}
      >
        <div className="w-full sm:w-44">
          <Select
            label={t('harnesses.hostedTools.label')}
            value={policy}
            disabled={busy}
            options={POLICIES.map((value) => ({
              value,
              label: t(`harnesses.hostedTools.${value}`),
            }))}
            onChange={(value) => void change(value as HostedToolsPolicy)}
          />
        </div>
      </SettingsRow>
    </Panel>
  );
}
