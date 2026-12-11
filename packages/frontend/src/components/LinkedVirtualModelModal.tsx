import { useState } from 'react';
import { Link } from 'react-router';
import { VIRTUAL_MODEL_NAME_MAX_LENGTH } from 'thinker-shared';
import Select from './Select.js';
import { Button, Modal, Switch, cx } from './ui.js';
import {
  linkGlobalVirtualModel,
  toggleVirtualModel,
  updateVirtualModel,
  type VirtualModel,
} from '../services/api/virtual-models.js';
import { listGlobalVirtualModels } from '../services/api/global-virtual-models.js';
import { virtualModelNameError } from '../services/virtual-model-form.js';
import { useResource } from '../lib/use-resource.js';
import { t } from '../i18n/index.js';

interface Props {
  agentName: string;
  existing: VirtualModel[];
  /** When set, the window edits this link (alias and active); otherwise it creates one. */
  editing?: VirtualModel;
  onClose: () => void;
  onSaved: (saved: VirtualModel, created: boolean) => void;
}

/**
 * Link a global virtual model to the harness, or edit a link (ADR 0019). The
 * harness owns only the alias and the active switch: the chain is the global
 * model's.
 */
export default function LinkedVirtualModelModal(props: Props) {
  const editing = props.editing;
  const globals = useResource(
    () => (editing ? Promise.resolve([]) : listGlobalVirtualModels()),
    [],
  );
  const linkedIds = new Set(props.existing.map((v) => v.global_id).filter(Boolean));
  const options = (globals.data ?? []).filter((g) => !linkedIds.has(g.id));

  const [globalId, setGlobalId] = useState('');
  const [alias, setAlias] = useState(editing?.name ?? '');
  const [aliasTouched, setAliasTouched] = useState(!!editing);
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = options.find((g) => g.id === globalId) ?? options[0];
  const name = (aliasTouched ? alias : (selected?.name ?? '')).trim();
  const otherNames = props.existing.filter((v) => v.id !== editing?.id).map((v) => v.name);
  const nameError = virtualModelNameError(name, otherNames);

  const submit = async () => {
    if (submitting || nameError !== undefined) return;
    setSubmitting(true);
    setError(null);
    try {
      if (editing) {
        let saved = editing;
        if (name !== editing.name) {
          saved = await updateVirtualModel(props.agentName, editing.id, { name });
        }
        if (enabled !== editing.enabled) {
          saved = await toggleVirtualModel(props.agentName, editing.id, enabled);
        }
        props.onSaved(saved, false);
      } else if (selected) {
        props.onSaved(await linkGlobalVirtualModel(props.agentName, selected.id, name), true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('models.link.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  const title = editing ? t('models.link.titleEdit') : t('models.link.titleCreate');
  const nothingToLink = !editing && !globals.loading && options.length === 0;

  return (
    <Modal open onClose={props.onClose} title={title} label={title}>
      <div className="linked-virtual-model-modal">
        <p className="text-sm text-dim">
          {editing
            ? t('models.link.descEdit', { name: editing.global_name ?? editing.name })
            : t('models.link.descCreate')}
        </p>

        {nothingToLink ? (
          <p className="mt-4 text-sm text-muted">
            {t('models.link.none')}{' '}
            <Link className="text-accent" to="/providers/virtual-models">
              {t('models.link.manage')}
            </Link>
          </p>
        ) : (
          <>
            {editing ? null : (
              <>
                <label className="label mt-4">{t('models.link.global')}</label>
                <Select
                  value={selected?.id ?? ''}
                  onChange={(id: string) => setGlobalId(id)}
                  options={options.map((g) => ({ value: g.id, label: g.name }))}
                />
              </>
            )}

            <label className="label mt-4" htmlFor="linked-virtual-model-alias">
              {t('models.link.alias')}
            </label>
            <input
              id="linked-virtual-model-alias"
              className={cx('field font-mono', nameError !== undefined && 'border-danger')}
              type="text"
              maxLength={VIRTUAL_MODEL_NAME_MAX_LENGTH}
              value={aliasTouched ? alias : (selected?.name ?? '')}
              onChange={(e) => {
                setAliasTouched(true);
                setAlias(e.currentTarget.value);
              }}
            />
            {nameError !== undefined ? (
              <div className="form-error mt-1" role="alert">
                {nameError}
              </div>
            ) : (
              <p className="hint mt-1">{t('models.link.aliasHint')}</p>
            )}

            {editing ? (
              <div className="mt-4 flex items-start justify-between gap-3">
                <div>
                  <span className="text-sm font-medium text-ink">{t('models.vmModal.active')}</span>
                  <p className="hint mt-0.5">{t('models.link.activeDesc')}</p>
                </div>
                <Switch
                  checked={enabled}
                  onChange={setEnabled}
                  label={t('models.vmModal.active')}
                />
              </div>
            ) : null}
          </>
        )}

        {error ? (
          <div className="form-error mt-3" role="alert">
            {error}
          </div>
        ) : null}

        <div className="actions flex-wrap items-center">
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          {nothingToLink ? null : (
            <Button
              disabled={submitting || nameError !== undefined || (!editing && !selected)}
              onClick={() => void submit()}
            >
              {editing ? t('common.save') : t('models.link.submit')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
