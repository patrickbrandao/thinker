import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  type AgentCategory,
  type AgentPlatform,
  AGENT_NAME_PATTERN,
  PLATFORMS_BY_CATEGORY,
  platformIcon,
  toAgentName,
} from 'thinker-shared';
import ReadOnlyRegion from '../components/ReadOnlyRegion.js';
import AgentTypeGrid from '../components/AgentTypeGrid.js';
import SetupModal from '../components/SetupModal.js';
import RichText from '../components/RichText.js';
import { Button, Modal, Panel } from '../components/ui.js';
import SettingsRecordingSection from './SettingsRecordingSection.js';
import SettingsModelListingSection from './SettingsModelListingSection.js';
import SettingsHostedToolsSection from './SettingsHostedToolsSection.js';
import SettingsClaudeCodeSection from './SettingsClaudeCodeSection.js';
import SettingsRow from './SettingsRow.js';
import { me, roleCan } from '../services/session-store.js';
import { agentDisplayNameSignal } from '../services/agent-display-name.js';
import { deleteAgent, getAgentInfo, renameAgent, updateAgent } from '../services/api.js';
import { markAgentCreated } from '../services/recent-agents.js';
import { toast } from '../services/toast-store.js';
import { setAgentPlatform } from '../services/agent-platform-store.js';
import { categoryLabel, platformLabel } from '../services/agent-type-labels.js';
import { useSignal } from '../lib/signal.js';
import { useResource } from '../lib/use-resource.js';
import { t } from '../i18n/index.js';
import { ThemedIcon } from '../components/setup-ui.js';

/** Harness Settings tab, rendered inside AgentDetail at /harnesses/:agentName/settings. */
export default function Settings() {
  const params = useParams<{ agentName: string }>();
  const navigate = useNavigate();
  const agentName = decodeURIComponent(params.agentName ?? '');
  useSignal(me);
  const displayName = useSignal(agentDisplayNameSignal) ?? agentName;
  const canEdit = roleCan.editHarnesses();

  const [name, setName] = useState(agentName);
  const [saving, setSaving] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [showTypeModal, setShowTypeModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [modalCategory, setModalCategory] = useState<AgentCategory | null>(null);
  const [modalPlatform, setModalPlatform] = useState<AgentPlatform | null>(null);
  const [savingType, setSavingType] = useState(false);

  const agentInfo = useResource(() => getAgentInfo(agentName), [agentName]);

  const currentCategory = (agentInfo.data?.agent_category as AgentCategory | undefined) ?? null;
  const currentPlatform = (agentInfo.data?.agent_platform as AgentPlatform | undefined) ?? null;
  const typeIcon = platformIcon(currentPlatform, currentCategory);

  const openTypeModal = () => {
    setModalCategory(currentCategory);
    setModalPlatform(currentPlatform);
    setShowTypeModal(true);
  };

  const handleSaveType = async () => {
    if (!modalCategory || !modalPlatform) return;
    setSavingType(true);
    try {
      await updateAgent(agentName, {
        agent_category: modalCategory,
        agent_platform: modalPlatform,
      });
      setAgentPlatform(modalPlatform, modalCategory);
      await agentInfo.reload();
      setShowTypeModal(false);
      setShowSetupModal(true);
    } catch {
      // error toast handled by fetchMutate
    } finally {
      setSavingType(false);
    }
  };

  const handleDeleteAgent = async () => {
    if (deleteConfirmName !== agentName || deleting) return;
    setDeleting(true);
    try {
      await deleteAgent(agentName);
      toast.success(t('harnesses.deleted', { name: agentName }));
      navigate('/harnesses', { replace: true });
    } catch {
      setDeleting(false);
    }
  };

  const nameChanged = name.trim() !== agentName && AGENT_NAME_PATTERN.test(name.trim());

  const handleSaveName = async () => {
    if (!nameChanged) return;
    setSaving(true);
    try {
      const result = await renameAgent(agentName, name.trim());
      const slug = (result?.name as string) ?? name.trim();
      markAgentCreated(slug);
      window.location.replace(`/harnesses/${encodeURIComponent(slug)}/settings`);
    } catch {
      setName(agentName);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <title>
        {t('common.pageTitle', {
          page: t('harnesses.settings.pageTitle', { name: displayName }),
        })}
      </title>
      <meta
        name="description"
        content={t('harnesses.settings.metaDescription', { name: displayName })}
      />
      <p className="text-sm text-muted">{t('harnesses.settings.intro')}</p>

      <ReadOnlyRegion readOnly={!canEdit} notice={t('harnesses.settings.readOnly')}>
        <div className="flex flex-col gap-4">
          {/* -- Harness name ------------------------------ */}
          <Panel>
            <SettingsRow
              title={t('harnesses.settings.nameTitle')}
              description={t('harnesses.settings.nameDesc')}
            >
              <input
                className="field sm:w-60"
                type="text"
                aria-label={t('harnesses.settings.nameTitle')}
                value={name}
                onChange={(e) => setName(toAgentName(e.currentTarget.value))}
              />
              <Button
                size="sm"
                onClick={() => void handleSaveName()}
                disabled={!nameChanged}
                busy={saving}
              >
                {saving ? <span className="sr-only">{t('common.saving')}</span> : t('common.save')}
              </Button>
            </SettingsRow>
          </Panel>

          {/* -- Harness type (read-only + change modal) --- */}
          <Panel title={t('harnesses.settings.typeTitle')}>
            <SettingsRow
              title={
                <>
                  {typeIcon ? (
                    <ThemedIcon
                      src={typeIcon}
                      size={18}
                      className="platform-icon settings-type__icon shrink-0"
                    />
                  ) : null}
                  {currentPlatform
                    ? platformLabel(currentPlatform)
                    : t('harnesses.settings.notSet')}
                </>
              }
              description={currentCategory ? categoryLabel(currentCategory) : undefined}
            >
              <Button variant="ghost" size="sm" onClick={openTypeModal}>
                {t('harnesses.settings.change')}
              </Button>
            </SettingsRow>
          </Panel>

          {/* -- Message recording ------------------------- */}
          <SettingsRecordingSection agentName={agentName} />

          {/* -- /v1/models listing ------------------------ */}
          <SettingsModelListingSection agentName={agentName} />

          {/* -- Hosted tools policy ----------------------- */}
          <SettingsHostedToolsSection agentName={agentName} />

          {/* -- Claude Code settings ---------------------- */}
          {currentPlatform === 'claude-code' ? (
            <SettingsClaudeCodeSection agentName={agentName} />
          ) : null}

          {/* -- Danger zone -------------------------------- */}
          <section className="panel border-danger">
            <div className="panel-head">
              <h2 className="text-danger">{t('harnesses.settings.dangerTitle')}</h2>
            </div>
            <div className="panel-body">
              <SettingsRow
                title={t('harnesses.settings.deleteTitle')}
                description={t('harnesses.settings.deleteDesc')}
              >
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    setShowDeleteModal(true);
                    setDeleteConfirmName('');
                  }}
                >
                  {t('harnesses.settings.deleteButton')}
                </Button>
              </SettingsRow>
            </div>
          </section>
        </div>
      </ReadOnlyRegion>

      {/* -- Delete modal ------------------------------ */}
      <Modal
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title={t('harnesses.settings.deleteModalTitle', { name: agentName })}
      >
        <p className="mb-4 text-sm text-muted">
          <RichText
            text={t('harnesses.settings.deleteModalBody')}
            parts={{ name: <strong className="text-ink">{agentName}</strong> }}
          />
        </p>
        <label className="label" htmlFor="delete-confirm-input">
          <RichText
            text={t('harnesses.settings.deleteModalConfirm')}
            parts={{ name: <strong className="text-ink">"{agentName}"</strong> }}
          />
        </label>
        <input
          id="delete-confirm-input"
          className="field"
          type="text"
          value={deleteConfirmName}
          onChange={(e) => setDeleteConfirmName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleDeleteAgent();
            }
          }}
          placeholder={agentName}
        />
        <div className="actions">
          <Button
            variant="danger"
            size="sm"
            block
            disabled={deleteConfirmName !== agentName}
            busy={deleting}
            onClick={() => void handleDeleteAgent()}
          >
            {deleting ? (
              <span className="sr-only">{t('common.deleting')}</span>
            ) : (
              t('harnesses.settings.deleteModalButton')
            )}
          </Button>
        </div>
      </Modal>

      {/* -- Change type modal ----------------------- */}
      <Modal
        open={showTypeModal}
        onClose={() => setShowTypeModal(false)}
        title={t('harnesses.settings.changeTypeTitle')}
        wide
      >
        <p className="mb-4 text-sm text-muted">{t('harnesses.settings.changeTypeDesc')}</p>
        <AgentTypeGrid
          category={modalCategory}
          platform={modalPlatform}
          onCategoryChange={(c) => {
            setModalCategory(c);
            setModalPlatform(PLATFORMS_BY_CATEGORY[c][0] ?? null);
          }}
          onPlatformChange={setModalPlatform}
          disabled={savingType}
        />
        <div className="actions">
          <Button
            size="sm"
            onClick={() => void handleSaveType()}
            disabled={!modalCategory || !modalPlatform}
            busy={savingType}
          >
            {savingType ? null : t('common.save')}
          </Button>
        </div>
      </Modal>

      <SetupModal
        open={showSetupModal}
        agentName={agentName}
        agentPlatform={currentPlatform}
        agentCategory={currentCategory}
        onClose={() => setShowSetupModal(false)}
        onDone={() => setShowSetupModal(false)}
      />
    </div>
  );
}
