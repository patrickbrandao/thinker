import { useState } from 'react';
import { getClaudeCodeLoginSnippet, type SnippetModelDetail } from 'thinker-shared';
import { getClaudeCodeSettingsSnippet } from '../services/framework-snippets.js';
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
  /** What Thinker publishes about each model: the window of `auto`. */
  modelDetails?: readonly SnippetModelDetail[];
}

export default function ClaudeCodeSetup({ apiKey, keyPrefix, baseUrl, modelDetails }: Props) {
  const [access, setAccess] = useState<'key' | 'login'>('key');
  const contextWindow = modelDetails?.find((model) => model.id === 'auto')?.contextWindow;
  const [keyRevealed, setKeyRevealed] = useState(false);

  const masked = keyPrefix ? `${keyPrefix}...` : 'thk_YOUR_KEY';
  const copyKey = apiKey ?? masked;
  const visibleKey = keyRevealed && apiKey ? apiKey : masked;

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
    const login = getClaudeCodeLoginSnippet(baseUrl);
    return (
      <SetupCard>
        {segment}
        <SetupHint>
          <RichText
            text={t('harnesses.guides.claudeLogin')}
            parts={{
              file: <code className={CHIP}>~/.claude/settings.json</code>,
              cmd: <code className={CHIP}>/login</code>,
            }}
          />
        </SetupHint>
        <SnippetBlock code={login} copyText={login} language="json" />
        <SetupHint>{t('harnesses.guides.claudeLoginNetwork')}</SetupHint>
      </SetupCard>
    );
  }

  return (
    <SetupCard>
      {segment}
      <SetupHint>
        <RichText
          text={t('harnesses.guides.claudeSettings')}
          parts={{
            file: <code className={CHIP}>~/.claude/settings.json</code>,
            cmd: <code className={CHIP}>claude</code>,
            auto: <code className={CHIP}>auto</code>,
          }}
        />
      </SetupHint>

      <SnippetBlock
        code={getClaudeCodeSettingsSnippet(baseUrl, visibleKey, contextWindow)}
        copyText={getClaudeCodeSettingsSnippet(baseUrl, copyKey, contextWindow)}
        language="json"
        reveal={
          apiKey ? (
            <RevealButton revealed={keyRevealed} onToggle={() => setKeyRevealed((v) => !v)} />
          ) : null
        }
      />

      <SetupHint>
        <RichText
          text={t('harnesses.guides.claudeContext')}
          parts={{
            auto: <code className={CHIP}>auto</code>,
            field: <code className={CHIP}>CLAUDE_CODE_MAX_CONTEXT_TOKENS</code>,
          }}
        />
      </SetupHint>
    </SetupCard>
  );
}
