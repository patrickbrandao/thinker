import { getNodEnvSnippet } from 'thinker-shared';
import RichText from './RichText.jsx';
import {
  CHIP,
  KeyValue,
  OnboardField,
  OnboardFields,
  SetupCard,
  SetupHint,
  SnippetBlock,
  useSetupKey,
} from './setup-ui.jsx';
import { t } from '../i18n/index.js';

interface Props {
  apiKey: string | null;
  keyPrefix: string | null;
  baseUrl: string;
}

/** Nod (n8n's personal agent) through its OpenAI-compatible connection. */
export default function NodSetup({ apiKey, keyPrefix, baseUrl }: Props) {
  const key = useSetupKey(apiKey, keyPrefix);

  return (
    <SetupCard>
      <SetupHint>
        <RichText
          text={t('harnesses.guides.nod')}
          parts={{
            auto: <code className={CHIP}>auto</code>,
            models: <code className={CHIP}>/v1/models</code>,
          }}
        />
      </SetupHint>

      <OnboardFields label={t('harnesses.guides.values')}>
        {/* i18n-ignore: labels mirror the Nod connection fields */}
        <OnboardField label="Server address" value={baseUrl} copyable />
        {/* i18n-ignore: labels mirror the Nod connection fields */}
        <OnboardField label="API key">
          <KeyValue {...key.cell} />
        </OnboardField>
      </OnboardFields>

      <SetupHint>
        <RichText
          text={t('harnesses.guides.nodEnv')}
          parts={{ file: <code className={CHIP}>.env</code> }}
        />
      </SetupHint>

      <SnippetBlock
        code={getNodEnvSnippet(baseUrl, key.shown)}
        copyText={getNodEnvSnippet(baseUrl, key.copy)}
        language="bash"
        reveal={key.reveal}
      />

      <SetupHint>
        <RichText
          text={t('harnesses.guides.nodDocker')}
          parts={{
            localhost: <code className={CHIP}>localhost</code>,
            docker: <code className={CHIP}>host.docker.internal</code>,
          }}
        />
      </SetupHint>
      <SetupHint>{t('harnesses.guides.nodLimits')}</SetupHint>
    </SetupCard>
  );
}
