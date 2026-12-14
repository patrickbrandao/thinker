import { useEffect, useState } from 'react';
import { Button, Field, Panel, Switch } from './ui.js';
import {
  getInstanceSettings,
  listInvalidKeyRequests,
  updateInvalidKeySettings,
  updateUpstreamRetrySettings,
  type InvalidKeyValues,
  type UpstreamRetryValues,
} from '../services/api/instance-settings.js';
import type { UpstreamRetryMode } from '../services/api/routing.js';
import { formatDateTime, formatNumber } from '../services/formatters.js';
import { toast } from '../services/toast-store.js';
import { useResource } from '../lib/use-resource.js';
import { t } from '../i18n/index.js';

const MODES: UpstreamRetryMode[] = ['off', 'last-route', 'always'];

export function upstreamRetryModeLabel(mode: UpstreamRetryMode): string {
  return mode === 'off'
    ? t('org.instance.retry.modeOff')
    : mode === 'always'
      ? t('org.instance.retry.modeAlways')
      : t('org.instance.retry.modeLastRoute');
}

function parseStatuses(text: string): number[] | null {
  const parts = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const values = parts.map(Number);
  return values.every((n) => Number.isInteger(n) && n >= 400 && n <= 599) ? values : null;
}

function useInstanceSettings() {
  return useResource(() => getInstanceSettings(), []);
}

/**
 * Same-route retry (#764): fallback right away, or wait and repeat the same
 * route first. Instance-wide; only the superuser edits it.
 */
export function UpstreamRetryPanel() {
  const settings = useInstanceSettings();
  const data = settings.data;
  const [draft, setDraft] = useState<UpstreamRetryValues | null>(null);
  const [statusText, setStatusText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setDraft(data.upstream_retry.effective);
    setStatusText(data.upstream_retry.effective.statuses.join(', '));
  }, [data]);

  const editable = data?.can_edit === true && !saving;
  const statuses = parseStatuses(statusText);

  const apply = async (next: Partial<UpstreamRetryValues> | null) => {
    setSaving(true);
    try {
      settings.setData(await updateUpstreamRetrySettings(next));
      toast.success(t('org.instance.savedToast'));
    } catch {
      // toasted by fetchMutate
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof UpstreamRetryValues>(key: K, value: UpstreamRetryValues[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  return (
    <Panel title={t('org.instance.retry.title')} bodyClassName="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('org.instance.retry.desc')}</p>
      {draft && data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('org.instance.retry.mode')} htmlFor="retry-mode">
              <select
                id="retry-mode"
                className="field"
                value={draft.mode}
                disabled={!editable}
                onChange={(e) => set('mode', e.currentTarget.value as UpstreamRetryMode)}
              >
                {MODES.map((m) => (
                  <option key={m} value={m}>
                    {upstreamRetryModeLabel(m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={t('org.instance.retry.retries')}
              hint={t('org.instance.retry.retriesHint')}
              htmlFor="retry-count"
            >
              <input
                id="retry-count"
                className="field"
                type="number"
                min={0}
                max={5}
                value={draft.retries}
                disabled={!editable}
                onChange={(e) => set('retries', Number(e.currentTarget.value))}
              />
            </Field>
            <Field
              label={t('org.instance.retry.statuses')}
              hint={t('org.instance.retry.statusesHint')}
              error={statuses ? undefined : t('org.instance.retry.statusesInvalid')}
              htmlFor="retry-statuses"
            >
              <input
                id="retry-statuses"
                className="field"
                type="text"
                value={statusText}
                disabled={!editable}
                onChange={(e) => setStatusText(e.currentTarget.value)}
              />
            </Field>
            <Field
              label={t('org.instance.retry.delay')}
              hint={t('org.instance.retry.delayHint')}
              htmlFor="retry-delay"
            >
              <input
                id="retry-delay"
                className="field"
                type="number"
                min={0}
                max={60000}
                step={100}
                value={draft.delay_ms}
                disabled={!editable}
                onChange={(e) => set('delay_ms', Number(e.currentTarget.value))}
              />
            </Field>
            <Field
              label={t('org.instance.retry.maxWait')}
              hint={t('org.instance.retry.maxWaitHint')}
              htmlFor="retry-max-wait"
            >
              <input
                id="retry-max-wait"
                className="field"
                type="number"
                min={0}
                max={60000}
                step={500}
                value={draft.max_wait_ms}
                disabled={!editable}
                onChange={(e) => set('max_wait_ms', Number(e.currentTarget.value))}
              />
            </Field>
          </div>
          <p className="text-xs text-muted">
            {data.upstream_retry.stored
              ? t('org.instance.overridden')
              : t('org.instance.fromEnv', { prefix: 'THINKER_UPSTREAM_RETRY_*' })}
          </p>
          {data.can_edit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!editable || !statuses}
                busy={saving}
                onClick={() => void apply({ ...draft, statuses: statuses ?? [] })}
              >
                {t('common.save')}
              </Button>
              <Button
                variant="ghost"
                disabled={!editable || !data.upstream_retry.stored}
                onClick={() => void apply(null)}
              >
                {t('org.instance.useEnv')}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted">{t('org.instance.readOnly')}</p>
          )}
        </>
      ) : null}
    </Panel>
  );
}

const KIND_LABEL_KEYS = {
  missing: 'org.instance.invalidKey.kindMissing',
  thinker: 'org.instance.invalidKey.kindThinker',
  other: 'org.instance.invalidKey.kindOther',
  overflow: 'org.instance.invalidKey.kindOverflow',
} as const;

/**
 * Requests refused with an invalid key (#769): whether they are recorded,
 * their own retention and the per-origin row limit, plus the latest rows for
 * the superuser.
 */
export function InvalidKeyPanel() {
  const settings = useInstanceSettings();
  const data = settings.data;
  const [draft, setDraft] = useState<InvalidKeyValues | null>(null);
  const [saving, setSaving] = useState(false);
  const rows = useResource(() => listInvalidKeyRequests(50), [], {
    enabled: data?.can_edit === true,
  });

  useEffect(() => {
    if (data) setDraft(data.invalid_key.effective);
  }, [data]);

  const editable = data?.can_edit === true && !saving;

  const apply = async (next: Partial<InvalidKeyValues> | null) => {
    setSaving(true);
    try {
      settings.setData(await updateInvalidKeySettings(next));
      toast.success(t('org.instance.savedToast'));
    } catch {
      // toasted by fetchMutate
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof InvalidKeyValues>(key: K, value: InvalidKeyValues[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  return (
    <Panel title={t('org.instance.invalidKey.title')} bodyClassName="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('org.instance.invalidKey.desc')}</p>
      {draft && data ? (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm">{t('org.instance.invalidKey.record')}</span>
            <Switch
              checked={draft.record}
              onChange={(next) => set('record', next)}
              label={t('org.instance.invalidKey.record')}
              disabled={!editable}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={t('org.instance.invalidKey.retention')}
              hint={t('org.instance.invalidKey.retentionHint')}
              htmlFor="invalid-key-retention"
            >
              <input
                id="invalid-key-retention"
                className="field"
                type="number"
                min={1}
                max={720}
                value={draft.retention_hours}
                disabled={!editable}
                onChange={(e) => set('retention_hours', Number(e.currentTarget.value))}
              />
            </Field>
            <Field
              label={t('org.instance.invalidKey.maxRows')}
              hint={t('org.instance.invalidKey.maxRowsHint')}
              htmlFor="invalid-key-max-rows"
            >
              <input
                id="invalid-key-max-rows"
                className="field"
                type="number"
                min={1}
                max={1000}
                value={draft.max_rows_per_hour}
                disabled={!editable}
                onChange={(e) => set('max_rows_per_hour', Number(e.currentTarget.value))}
              />
            </Field>
          </div>
          <p className="text-xs text-muted">
            {data.invalid_key.stored
              ? t('org.instance.overridden')
              : t('org.instance.fromEnv', { prefix: 'THINKER_INVALID_KEY_*' })}
          </p>
          {data.can_edit ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={!editable} busy={saving} onClick={() => void apply(draft)}>
                {t('common.save')}
              </Button>
              <Button
                variant="ghost"
                disabled={!editable || !data.invalid_key.stored}
                onClick={() => void apply(null)}
              >
                {t('org.instance.useEnv')}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted">{t('org.instance.readOnly')}</p>
          )}
          {data.can_edit && rows.data ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">
                {t('org.instance.invalidKey.recent', {
                  total: formatNumber(rows.data.total_requests),
                })}
              </h3>
              {rows.data.rows.length === 0 ? (
                <p className="text-sm text-muted">{t('org.instance.invalidKey.empty')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table w-full text-sm">
                    <thead>
                      <tr>
                        <th>{t('org.instance.invalidKey.colLastSeen')}</th>
                        <th>{t('org.instance.invalidKey.colIp')}</th>
                        <th>{t('org.instance.invalidKey.colCode')}</th>
                        <th>{t('org.instance.invalidKey.colKey')}</th>
                        <th>{t('org.instance.invalidKey.colCount')}</th>
                        <th>{t('org.instance.invalidKey.colPath')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.rows.map((r) => (
                        <tr
                          key={`${r.last_seen_at}-${r.client_ip}-${r.key_fingerprint}-${r.error_code}`}
                        >
                          <td>{formatDateTime(r.last_seen_at)}</td>
                          <td className="font-mono">{r.client_ip || '—'}</td>
                          <td className="font-mono">{r.error_code}</td>
                          <td>{t(KIND_LABEL_KEYS[r.key_kind] ?? KIND_LABEL_KEYS.other)}</td>
                          <td>{formatNumber(r.request_count)}</td>
                          <td className="font-mono">{r.path ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </>
      ) : null}
    </Panel>
  );
}
