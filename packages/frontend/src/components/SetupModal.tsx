import { platformIcon } from 'thinker-shared';
import { getAgentKey } from '../services/api.js';
import { installOrigin } from '../services/install-endpoints.js';
import { useResource } from '../lib/use-resource.js';
import ErrorState from './ErrorState.jsx';
import SetupStepAddProvider from './SetupStepAddProvider.jsx';
import { useActiveVirtualModelNames } from './VirtualModelsHint.jsx';
import RichText from './RichText.jsx';
import { ThemedIcon } from './setup-ui.jsx';
import { Button, FloatingWindow } from './ui.jsx';
import { t } from '../i18n/index.js';

interface Props {
  open: boolean;
  agentName: string;
  apiKey?: string | null;
  agentPlatform?: string | null;
  agentCategory?: string | null;
  onClose: () => void;
  onDone?: () => void;
  onGoToRouting?: () => void;
}

export default function SetupModal({
  open,
  agentName,
  apiKey,
  agentPlatform,
  agentCategory,
  onClose,
  onDone,
  onGoToRouting,
}: Props) {
  const keyData = useResource(() => getAgentKey(agentName), [agentName], { enabled: open });
  const virtualModels = useActiveVirtualModelNames(open ? agentName : null);

  if (!open) return null;

  const icon = platformIcon(agentPlatform, agentCategory);
  const baseUrl = `${installOrigin()}/v1`;

  const handleGoToRouting = () => {
    onDone?.();
    onClose();
    onGoToRouting?.();
  };

  return (
    <FloatingWindow
      open={open}
      className="wide max-w-[600px]"
      icon={icon ? <ThemedIcon src={icon} size={24} className="shrink-0" /> : undefined}
      title={
        <RichText
          text={t('harnesses.setupModal.title')}
          parts={{ name: <em className="not-italic text-accent">{agentName}</em> }}
        />
      }
      label={t('harnesses.setupModal.title', { name: agentName })}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-dim">{t('harnesses.setupModal.desc')}</p>

        {keyData.error && !apiKey ? (
          <ErrorState
            error={keyData.error}
            title={t('harnesses.setupModal.keyErrorTitle')}
            message={t('harnesses.setupModal.keyErrorMessage')}
            onRetry={() => void keyData.reload()}
          />
        ) : (
          <SetupStepAddProvider
            apiKey={apiKey ?? keyData.data?.apiKey ?? null}
            keyPrefix={keyData.data?.keyPrefix ?? null}
            baseUrl={baseUrl}
            platform={agentPlatform}
            virtualModels={virtualModels}
          />
        )}

        <div className="actions flex justify-end">
          <Button className="setup-modal__next" onClick={handleGoToRouting}>
            {t('common.done')}
          </Button>
        </div>
      </div>
    </FloatingWindow>
  );
}
