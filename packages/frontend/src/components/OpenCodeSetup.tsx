import { useState } from 'react';
import { snippetModelDetails, type SnippetModelDetail } from 'thinker-shared';
import RichText from './RichText.jsx';
import {
  CHIP,
  RevealButton,
  SetupCard,
  SetupHint,
  SnippetBlock,
  useDetailLevel,
} from './setup-ui.jsx';
import { t } from '../i18n/index.js';

interface Props {
  apiKey: string | null;
  keyPrefix: string | null;
  baseUrl: string;
  /** Active virtual models of the harness, listed after `auto`. */
  virtualModels?: readonly string[];
  /** What Thinker publishes about each model; enables the detailed config. */
  modelDetails?: readonly SnippetModelDetail[];
}

/**
 * One model of the detailed config. OpenCode turns `capabilities.reasoning`
 * into one variant per effort level (`thinker/<model>#high`, sent as
 * `reasoning_effort`). For whatever is left out it assumes a 200000-token
 * window, 32000 output tokens, tools, image input and the variants low,
 * medium and high.
 */
function detailedModel(detail: SnippetModelDetail) {
  const limit = {
    ...(detail.contextWindow ? { context: detail.contextWindow } : {}),
    ...(detail.maxOutputTokens ? { output: detail.maxOutputTokens } : {}),
  };
  const capabilities = {
    ...(detail.tools !== undefined ? { tools: detail.tools } : {}),
    ...(detail.imageInput !== undefined
      ? { input: detail.imageInput ? ['text', 'image'] : ['text'], output: ['text'] }
      : {}),
    ...(detail.efforts
      ? {
          reasoning:
            detail.efforts.length > 0
              ? { supported: true, effort: detail.efforts }
              : { supported: false },
        }
      : {}),
  };
  return {
    name: `Thinker ${detail.id === 'auto' ? 'Auto' : detail.id}`,
    ...(Object.keys(limit).length > 0 ? { limit } : {}),
    ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
  };
}

/**
 * opencode.json in the OpenCode 2 format (`providers`, `package`, `settings`).
 * Lists `auto` (default routing) and each virtual model of the harness. With
 * `details` each model also declares its limits, modalities and effort
 * levels. OpenCode loads this AI SDK package name as its native
 * openai-compatible one, so both spell the same request.
 */
export function getOpenCodeConfig(
  baseUrl: string,
  apiKey: string,
  virtualModels: readonly string[] = [],
  details?: readonly SnippetModelDetail[],
): string {
  const models: Record<string, object> = { auto: { name: 'Thinker Auto' } };
  for (const name of virtualModels) {
    if (name !== 'auto') models[name] = { name: `Thinker ${name}` };
  }
  if (details) {
    for (const detail of snippetModelDetails(virtualModels, details)) {
      models[detail.id] = detailedModel(detail);
    }
  }
  const config = {
    $schema: 'https://opencode.ai/config.json',
    providers: {
      thinker: {
        package: 'aisdk:@ai-sdk/openai-compatible',
        name: 'Thinker',
        settings: { baseURL: baseUrl, apiKey },
        models,
      },
    },
    model: 'thinker/auto',
  };
  return JSON.stringify(config, null, 2);
}

const PLACEHOLDER_KEY = 'thk_YOUR_KEY';

export default function OpenCodeSetup({
  apiKey,
  keyPrefix,
  baseUrl,
  virtualModels = [],
  modelDetails,
}: Props) {
  const [keyRevealed, setKeyRevealed] = useState(false);
  const level = useDetailLevel(modelDetails);

  const masked = keyPrefix ? `${keyPrefix}...` : PLACEHOLDER_KEY;
  const copyKey = apiKey ?? PLACEHOLDER_KEY;
  const visibleKey = !apiKey ? PLACEHOLDER_KEY : keyRevealed ? apiKey : masked;

  return (
    <SetupCard>
      <SetupHint>
        <RichText
          text={t('harnesses.guides.openCode')}
          parts={{ file: <code className={CHIP}>~/.config/opencode/opencode.json</code> }}
        />
      </SetupHint>

      {level.segment}
      {level.details ? (
        <SetupHint>
          <RichText
            text={t('harnesses.guides.openCodeDetailed')}
            parts={{
              variant: <code className={CHIP}>thinker/auto#high</code>,
              effort: <code className={CHIP}>reasoning_effort</code>,
            }}
          />
        </SetupHint>
      ) : null}

      <SnippetBlock
        code={getOpenCodeConfig(baseUrl, visibleKey, virtualModels, level.details)}
        copyText={getOpenCodeConfig(baseUrl, copyKey, virtualModels, level.details)}
        language="json"
        reveal={
          apiKey ? (
            <RevealButton revealed={keyRevealed} onToggle={() => setKeyRevealed((v) => !v)} />
          ) : null
        }
      />
      {level.note}
    </SetupCard>
  );
}
