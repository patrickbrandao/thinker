import {
  getPiModelsSnippet,
  SNIPPET_CONTEXT_WINDOW,
  type SnippetModelDetail,
} from 'thinker-shared';
import RichText from './RichText.jsx';
import {
  CHIP,
  SetupCard,
  SetupHint,
  SnippetBlock,
  useDetailLevel,
  useSetupKey,
} from './setup-ui.jsx';
import { t } from '../i18n/index.js';

interface Props {
  apiKey: string | null;
  keyPrefix: string | null;
  baseUrl: string;
  /** Active virtual models of the harness, declared after `auto`. */
  virtualModels?: readonly string[];
  /** What Thinker publishes about each model; enables the detailed config. */
  modelDetails?: readonly SnippetModelDetail[];
}

/** Agent Pi through `~/.pi/agent/models.json`. */
export default function PiSetup({
  apiKey,
  keyPrefix,
  baseUrl,
  virtualModels = [],
  modelDetails,
}: Props) {
  const key = useSetupKey(apiKey, keyPrefix);
  const level = useDetailLevel(modelDetails);

  return (
    <SetupCard>
      <SetupHint>
        <RichText
          text={t('harnesses.guides.pi')}
          parts={{
            file: <code className={CHIP}>~/.pi/agent/models.json</code>,
            cmd: <code className={CHIP}>/model</code>,
            compat: <code className={CHIP}>sendSessionAffinityHeaders</code>,
          }}
        />
      </SetupHint>

      {level.segment}
      <SnippetBlock
        code={getPiModelsSnippet(baseUrl, key.shown, virtualModels, level.details)}
        copyText={getPiModelsSnippet(baseUrl, key.copy, virtualModels, level.details)}
        language="json"
        reveal={key.reveal}
      />

      {level.details ? (
        level.note
      ) : (
        <SetupHint>
          <RichText
            text={t('harnesses.guides.contextHint')}
            parts={{
              name: 'Pi',
              field: <code className={CHIP}>contextWindow</code>,
              value: <code className={CHIP}>{SNIPPET_CONTEXT_WINDOW}</code>,
            }}
          />{' '}
          <RichText
            text={t('harnesses.guides.piReasoning')}
            parts={{
              reasoning: <code className={CHIP}>reasoning</code>,
              yes: <code className={CHIP}>true</code>,
              effort: <code className={CHIP}>reasoning_effort</code>,
              image: <code className={CHIP}>"image"</code>,
            }}
          />
        </SetupHint>
      )}
    </SetupCard>
  );
}
