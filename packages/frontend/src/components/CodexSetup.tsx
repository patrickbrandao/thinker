import { useState } from 'react';
import {
  getCodexConfigSnippet,
  getCodexKeyExportSnippet,
  getCodexLoginConfigSnippet,
  SNIPPET_CONTEXT_WINDOW,
} from 'thinker-shared';
import RichText from './RichText.jsx';
import {
  CHIP,
  RevealButton,
  SetupCard,
  SetupHint,
  SetupSegment,
  SnippetBlock,
} from './setup-ui.jsx';
import { t } from '../i18n/index.js';

interface Props {
  apiKey: string | null;
  keyPrefix: string | null;
  baseUrl: string;
}

const PLACEHOLDER_KEY = 'thk_YOUR_KEY';

export default function CodexSetup({ apiKey, keyPrefix, baseUrl }: Props) {
  const [keyRevealed, setKeyRevealed] = useState(false);
  const [access, setAccess] = useState<'key' | 'login'>('key');

  const masked = keyPrefix ? `${keyPrefix}...` : PLACEHOLDER_KEY;
  const copyKey = apiKey ?? PLACEHOLDER_KEY;
  const visibleKey = !apiKey ? PLACEHOLDER_KEY : keyRevealed ? apiKey : masked;
  const config = getCodexConfigSnippet(baseUrl);

  const segment = (
    <SetupSegment
      full
      label={t('harnesses.guides.access')}
      value={access}
      onChange={setAccess}
      items={[
        { key: 'key', label: t('harnesses.guides.accessKey') },
        { key: 'login', label: t('harnesses.guides.accessLogin') },
      ]}
    />
  );

  if (access === 'login') {
    const login = getCodexLoginConfigSnippet(baseUrl);
    return (
      <SetupCard>
        {segment}
        <SetupHint>
          <RichText
            text={t('harnesses.guides.codexLogin')}
            parts={{
              file: <code className={CHIP}>~/.codex/config.toml</code>,
              cmd: <code className={CHIP}>codex</code>,
            }}
          />
        </SetupHint>
        <SnippetBlock code={login} copyText={login} language="toml" />
      </SetupCard>
    );
  }

  return (
    <SetupCard>
      {segment}
      <SetupHint>
        <RichText
          text={t('harnesses.guides.codexConfig')}
          parts={{ file: <code className={CHIP}>~/.codex/config.toml</code> }}
        />
      </SetupHint>

      <SnippetBlock code={config} copyText={config} language="toml" />

      <SetupHint>
        <RichText
          text={t('harnesses.guides.contextHint')}
          parts={{
            name: 'Codex',
            field: <code className={CHIP}>model_context_window</code>,
            value: <code className={CHIP}>{SNIPPET_CONTEXT_WINDOW}</code>,
          }}
        />
      </SetupHint>

      <SetupHint>{t('harnesses.guides.codexExport')}</SetupHint>

      <SnippetBlock
        code={getCodexKeyExportSnippet(visibleKey)}
        copyText={getCodexKeyExportSnippet(copyKey)}
        language="bash"
        reveal={
          apiKey ? (
            <RevealButton revealed={keyRevealed} onToggle={() => setKeyRevealed((v) => !v)} />
          ) : null
        }
      />
    </SetupCard>
  );
}
