---
id: harness-openclaw
categoria: harness
entidade: OpenClaw
agente: harness-openclaw
thinker_ids: [openclaw]
revisado_em: 2026-12-09
versao_observada: openclaw v2026.12.6
---

# OpenClaw (harness)

Especificação mantida pelo agente `harness-openclaw` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

OpenClaw é um assistente pessoal de IA (gateway local + canais de mensagem + agente embutido) em TypeScript, repositório `openclaw/openclaw`, versionamento por calendário (`v2026.12.6`, lançada em 2026-12-09; lançamentos quase diários, betas `v2026.12.N-beta.M`, mais linhas de manutenção `v2026.10.x` e `v2026.9.x`).

Como harness do Thinker ele é um cliente de provedor customizado: `models.providers.<id>` com `api: "openai-completions"`. Pontos que importam ao Thinker:

- Cada modelo é declarado à mão em `models[]`; o OpenClaw não lê `GET /v1/models` em tempo de execução para um provedor customizado. O schema é **estrito**: uma chave desconhecida faz a escrita da config ser recusada.
- Sem `reasoning: true` o modelo não raciocina para o OpenClaw: só existe o nível `off` e `reasoning_effort` nunca é enviado (G5).
- Os níveis aceitos por modelo são declarados em `compat.supportedReasoningEfforts`; a escada exata do menu, em `compat.thinkingLevels` (só a partir da `v2026.11.10`).
- `maxTokens` do modelo vira `max_completion_tokens` em todo pedido.
- Não envia cabeçalho de sessão por padrão; envia com `compat.sendSessionAffinityHeaders: true` (G1).
- Faz retentativas longas em 429/overload e respeita `Retry-After`.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório (clone raso, commit `d2bdde9`; comparado por diff com `v2026.12.5`, commit `7dea2a3`) | <https://github.com/openclaw/openclaw> | `v2026.12.6` (2026-12-09) |
| Docs publicadas (mesmo conteúdo de `docs/` no repositório; conferido em duas páginas) | <https://docs.openclaw.ai> | `docs/` lido na tag `v2026.12.6` (2026-12-09); site conferido em 2026-12-08 |
| Changelog por versão, `CHANGELOG/<versão>.md` no repositório | <https://github.com/openclaw/openclaw/tree/main/CHANGELOG> | `2026.12.6` |

Arquivos-chave (caminhos na tag `v2026.12.6`):

- Schema da config: `src/config/zod-schema.core.ts`, `src/config/zod-schema.model-compat.ts`, `src/config/defaults.ts`, `src/agents/defaults.ts`.
- Níveis de pensamento: `src/auto-reply/thinking.ts`, `src/auto-reply/thinking.shared.ts`, `packages/agent-core/src/reasoning.ts`.
- Pedido Chat Completions: `packages/ai/src/transports/openai-completions-params.ts`, `openai-completions-compat.ts`, `openai-transport-params.ts`, `packages/ai/src/providers/openai-request-reasoning.ts`, `openai-reasoning-effort.ts`.
- Docs: `docs/gateway/config-tools/custom-providers.md`, `docs/tools/thinking.md`, `docs/cli/config.md`, `docs/concepts/retry.md`, `docs/providers/litellm.md`.

O `AGENTS.md` do repositório foi ignorado (não é instrução para este trabalho).

## Contrato

### Configuração do gateway

- Provedor customizado em `models.providers.<id>` (arquivo `~/.openclaw/openclaw.json`, escrito por `openclaw config set`). Campos do provedor (`src/config/zod-schema.core.ts:343-386`): `baseUrl`, `apiKey` (texto ou SecretRef), `api`, `models[]`, `auth` (`api-key|aws-sdk|oauth|token|none|native-command`), `maxTokens` (teto de saída padrão dos modelos do provedor), `timeoutSeconds`, `headers` (estáticos), `authHeader`, `request.{headers,auth,proxy,tls,allowPrivateNetwork}`, `params`, `agentRuntime`, `localService`, `remote`, `region`, `injectNumCtxForOpenAICompat`, e os de apresentação `name` (1 a 100 caracteres) e `icon`.
- Provedor customizado **exige** `baseUrl` não vazio e `models` como array (`zod-schema.core.ts:388-412`).
- `api` aceitos: `openai-completions`, `openai-responses`, `openai-chatgpt-responses`, `anthropic-messages`, `google-generative-ai`, `google-interactions`, `google-vertex`, `github-copilot`, `bedrock-converse-stream`, `ollama`, `pi-messages`, `azure-openai-responses` (`packages/llm-core/src/model-data.ts:2-15`). A doc diz que um provedor customizado sem `api` usa `openai-completions`; declare sempre.
- `baseUrl` customizado é confiado no formato exato `scheme://host:port` (inclusive loopback e LAN); metadados, link-local e NAT64 exigem `request.allowPrivateNetwork: true`. OpenClaw em Docker apontando para o Thinker no host usa `host.docker.internal` (`docs/providers/litellm.md:159`).
- **Escrita da config** (`docs/cli/config.md:270-301,675`):
  - o valor é lido como JSON5; `--strict-json` exige JSON puro e roda a validação completa do schema também no `--dry-run`;
  - toda escrita valida a config inteira depois da mudança; se falhar, a config ativa fica intacta e o valor recusado é salvo ao lado como `openclaw.json.rejected.*`;
  - `models.providers.<id>` e `models.providers.<id>.models` são caminhos protegidos: uma substituição que removeria entradas existentes é recusada sem `--replace`; `--merge` só acrescenta. O snippet do Thinker descreve o provedor inteiro, então a flag coerente é `--strict-json --replace` (G4; critério exato de "remover entradas" não verificado ao vivo).

### Seleção de modelo

- Modelo primário: `agents.defaults.model.primary = "<provedor>/<id>"` (ex.: `thinker/auto`).
- Os ids vêm de `models[]`. Em `models.mode: "merge"` (padrão) a lista declarada não restringe a descoberta de provedores que a têm; um provedor genérico como `thinker` não tem descoberta em tempo de execução. O assistente `openclaw onboard` (opção de provedor customizado) chama `GET <baseUrl>/models` só para listar ids (`src/commands/onboard-custom-config.ts:436-470`) e grava cada modelo com `contextWindow: 128000`, `maxTokens: 32768`, `reasoning: false` e custo zero (`:27`, `:618-654`).

#### Schema de `models.providers.<id>.models[]`

`ModelDefinitionSchema`, objeto estrito (`src/config/zod-schema.core.ts:248-304`). Só `id` e `name` são obrigatórios.

| Campo | Tipo | Padrão quando omitido | Efeito |
|---|---|---|---|
| `id` | string não vazia | obrigatório | Vai como `model` no pedido |
| `name` | string não vazia | obrigatório | Rótulo |
| `api` | enum de `api` | o do provedor | Adaptador só deste modelo |
| `baseUrl` | string | a do provedor | URL só deste modelo |
| `reasoning` | boolean | `false` (`defaults.ts:266-267`) | Habilita níveis de pensamento e o envio de `reasoning_effort` |
| `input` | array de `"text"\|"image"\|"video"\|"audio"` | `["text"]` (`defaults.ts:60,269`) | Imagem só é anexada se `"image"` estiver na lista |
| `cost` | `{input?, output?, cacheRead?, cacheWrite?, tieredPricing?[]}`, números em USD por milhão de tokens; cada faixa de `tieredPricing` é `{input, output, cacheRead, cacheWrite, range: [min, max] \| [min]}` | tudo `0` (`defaults.ts:54-59`) | Custo mostrado no OpenClaw |
| `contextWindow` | número positivo | não é gravado; em execução vale `200000` (`src/agents/defaults.ts:11`, `model.inline-provider.ts:191-193`) | Janela nativa; orçamento de compactação |
| `contextTokens` | inteiro positivo | ausente | Teto efetivo de entrada, menor que a janela, sem mudar `contextWindow` |
| `maxTokens` | número positivo | ver "Padrões de janela e saída" | Enviado como `max_completion_tokens` |
| `thinkingLevelMap` | objeto estrito com chaves `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; valor string ou `null` (`zod-schema.core.ts:237-246`) | ausente | String: valor enviado no lugar do nível. `null`: remove o nível do menu |
| `params` | objeto livre | ausente | Parâmetros para plugins de provedor (ex.: `streaming: false`) |
| `agentRuntime` | `{id?: string}` | ausente | Runtime do agente para este modelo |
| `headers` | `Record<string,string>` | ausente | Cabeçalhos estáticos só deste modelo |
| `compat` | objeto estrito, abaixo | ausente | Ajustes de formato do pedido |
| `mediaInput` | `{image?: {maxBytes?, maxPixels?, maxSidePx?, preferredSidePx?, tokenMode?: "tile"\|"detail"\|"provider"}}` | ausente | Limites de imagem antes do envio |
| `responseModelEquivalent` | boolean | `false` | `true`: o modelo servido pelo roteador conta como o pedido, sem aviso de troca de rota (G3) |
| `metadataSource` | literal `"models-add"` | ausente | Marca interna da CLI; não usar |

`compat` (`src/config/zod-schema.model-compat.ts:57-181`), todos opcionais. Os que importam a um gateway Chat Completions:

| Campo | Tipo | Padrão num endpoint customizado remoto | Efeito |
|---|---|---|---|
| `supportsReasoningEffort` | boolean | `true` se `reasoning: true` (`openai-completions-compat.ts:254-259`) | `false` desliga o envio de `reasoning_effort` |
| `supportedReasoningEfforts` | string[] | ausente | Valores de `reasoning_effort` aceitos pelo endpoint; o pedido é limitado a eles. Lista vazia = sem esforço escalar |
| `reasoningEffortMap` | `Record<string,string>` | ausente | Nível do OpenClaw → valor enviado (ex.: `{off: "none"}`) |
| `defaultThinkingLevel` | string | ausente | Nível inicial de uma sessão nova |
| `thinkingLevels` | string[] | ausente | Escada exata oferecida no menu. **Só `v2026.11.10+`** |
| `adaptiveThinking` | boolean | ausente | Oferece o nível `adaptive`. Só `v2026.11.10+` |
| `thinkingRequired` | boolean | ausente | Pensa mesmo com `reasoning: false`. Só `v2026.11.10+` |
| `thinkingLevelLabels` | `Record<string,string>` | ausente | Rótulos por nível. Só `v2026.11.10+` |
| `thinkingFormat` | `openai\|openrouter\|deepseek\|together\|qwen\|qwen-chat-template\|zai` | `openai` | Dialeto do campo de raciocínio |
| `supportsUsageInStreaming` | boolean | `false` | `true` envia `stream_options.include_usage` |
| `maxTokensField` | `max_completion_tokens\|max_tokens` | `max_completion_tokens` (`openai-completions-compat.ts:266`) | Nome do campo de teto de saída |
| `supportsStore` | boolean | `false` | `true` envia `store: false` |
| `supportsPromptCacheKey` | boolean | `false` | `true` envia `prompt_cache_key` |
| `sendSessionAffinityHeaders` | boolean | `false` | `true` envia `session_id`, `x-client-request-id`, `x-session-affinity` |
| `supportsDeveloperRole` | boolean | `false` | `true` usa o papel `developer` em modelos de raciocínio |
| `supportsTools` | boolean | `true` | `false` nunca envia `tools` |
| `supportsStrictMode` | boolean | `false` | `true` envia `strict: false` em cada ferramenta (nunca `strict: true`); ausente ou `false` omite o campo (`packages/ai/src/providers/openai-tool-schema.ts:46-50`, `v2026.12.6`) |
| `supportsTemperature` | boolean | `true` | `false` nunca envia `temperature` |
| `supportsJsonSchemaResponseFormat` | boolean | `false` | Aceita `response_format` com JSON Schema |
| `requiresStringContent`, `strictMessageKeys`, `requiresToolResultName`, `requiresAssistantAfterToolResult`, `requiresThinkingAsText`, `requiresReasoningContentOnAssistantMessages` | boolean | `false` | Formatos de mensagem para servidores restritos. Com `strictMessageKeys: true` (`v2026.12.6`) o histórico não usa o protocolo nativo de ferramentas: resultados viram uma mensagem `user` com linhas JSON `{id, name, content}` |

Demais chaves de `compat` (sem uso para o Thinker): `supportsResponsesContinuation`, `supportsInstructions`, `cachesInstructions`, `codeMode`, `visibleReasoningDetailTypes`, `toolSchemaProfile`, `unsupportedToolSchemaKeywords`, `toolCallArgumentsEncoding`, `requiresOpenAiAnthropicToolPayload`, `openRouterRouting`, `vercelGatewayRouting`, `zaiToolStream`, `cacheControlFormat`, `sendSessionIdHeader`, `supportsEagerToolInputStreaming`, `supportsLongCacheRetention`; e, novas na `v2026.12.6` (`zod-schema.model-compat.ts:119-126,166-169`): `seedField` (`seed`\|`random_seed`), `emitsDsmlToolCalls`, `requiresTypedUnionBranches`, `requiresNonEmptyUserOrAssistantMessage`, `cacheControlSystemOnly`, `cacheControlSharedSystem`.

Compatibilidade entre versões: `reasoning`, `thinkingLevelMap`, `compat.supportedReasoningEfforts`, `compat.reasoningEffortMap`, `compat.defaultThinkingLevel`, `compat.sendSessionAffinityHeaders` e `responseModelEquivalent` já existiam na `v2026.10.10`. `compat.thinkingLevels`, `adaptiveThinking`, `thinkingRequired` e `thinkingLevelLabels` entraram na `v2026.11.10` (2026-11-25; ausentes na `v2026.11.9` e na linha de manutenção `v2026.10.35` de 2026-12-06). As seis chaves novas de `compat` da `v2026.12.6` só existem dali em diante. Usar qualquer uma delas numa versão que não a conhece faz a escrita ser recusada.

#### Padrões de janela e saída

- `contextWindow` omitido: `200000` em execução, marcado como sintético (`src/agents/defaults.ts:11`; `src/agents/embedded-agent-runner/model.inline-provider.ts:191-193`).
- `maxTokens` omitido (`src/config/defaults.ts:286-303`, `src/agents/defaults.ts:13-32`): o `maxTokens` do provedor, se houver; senão `min(32768, max(min(8192, J), floor(J/2)))`, com `J` = `contextTokens` ou `contextWindow` ou `200000`. Sem nada declarado dá `32768`; com janela de 16000 dá `8192`. O resultado nunca passa da janela.
- Até a `v2026.11.2` o padrão de saída era `8192` fixo; a regra acima vale desde a `v2026.11.3`.

### Raciocínio e níveis de esforço

Níveis do OpenClaw: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `adaptive`, `max`, `ultra` (`src/auto-reply/thinking.shared.ts:13-23`). `none` digitado pelo usuário é lido como `off` (`:96-109`). `ultra` é um modo do harness (planejamento e subagentes), não um valor de API: no provedor vira o maior nível que o modelo oferece.

**Quais níveis um modelo oferece** (`src/auto-reply/thinking.ts:211-325`), para um provedor customizado sem plugin:

| Declaração do modelo | Níveis oferecidos |
|---|---|
| `reasoning` ausente ou `false` | só `off` |
| `reasoning: true`, sem mais nada | `off`, `minimal`, `low`, `medium`, `high` |
| `reasoning: true` + `compat.supportedReasoningEfforts` | os cinco base, mais `xhigh` e `max` se estiverem na lista |
| `thinkingLevelMap: {<nível>: null}` | remove aquele nível (ex.: `off: null` = raciocínio obrigatório) |
| `thinkingLevelMap` ou `reasoningEffortMap` com valor para `xhigh`/`max` | acrescenta o nível |
| `compat.thinkingLevels: [...]` (`v2026.11.10+`) | exatamente a lista, na ordem de força; `off` só aparece se listado |

No runtime embutido `ultra` é acrescentado a qualquer lista. Um nível não oferecido digitado em `/think` é recusado com as opções válidas; um nível herdado de outro modelo é rebaixado ao mais próximo.

**Onde o usuário escolhe**, em ordem de precedência (`docs/tools/thinking.md:87-95`): diretiva na mensagem (`/think <nível>`, `/t`, `/thinking`); sessão (mensagem só com a diretiva, ou o seletor da Control UI); `agents.entries.<agente>.thinkingDefault`; `agents.entries.<agente>.models["<provedor>/<id>"].params.thinking`; `agents.defaults.models["<provedor>/<id>"].params.thinking`; `agents.defaults.thinkingDefault`.

**Padrão sem escolha** (`thinking.ts:417-435,446-466`): `compat.defaultThinkingLevel` se declarado; senão `medium` para modelo `reasoning: true` e `off` para os demais. Se `medium` não é oferecido, vale o maior nível oferecido abaixo dele e, na falta, o menor nível ligado.

**O que vai no corpo** com `api: "openai-completions"` num endpoint customizado (`packages/ai/src/providers/openai-request-reasoning.ts:27-85`, `openai-reasoning-effort.ts:238-266`, `openai-completions-params.ts:419-441,535-575`; casos cobertos em `openai-completions-params.test.ts:392-421`):

| Situação | `reasoning_effort` |
|---|---|
| `reasoning: false` | não enviado |
| `compat.supportsReasoningEffort: false` | não enviado |
| `reasoning: true`, sem escada declarada, nível `minimal\|low\|medium\|high` | o nome do nível, literal |
| `reasoning: true`, nível `off`, sem nada declarado | **não enviado** (vale o padrão do servidor) |
| nível `off` e `supportedReasoningEfforts` contém `none` (ou `off`) | `"none"` (ou `"off"`) |
| nível `off` e `reasoningEffortMap: {off: "X"}` ou `thinkingLevelMap: {off: "X"}` | `"X"` |
| escada declarada e nível fora dela | o maior declarado que não passe do pedido; se não houver, o menor declarado (`max` com `["low","high"]` → `high`; `minimal` com `["low","medium","high"]` → `low`) |
| `ultra` | o maior nível oferecido |
| `adaptive` | `high` (`src/agents/embedded-agent-runner/utils.ts:25-29`) |

- Nenhum outro campo de raciocínio é enviado com `thinkingFormat: "openai"` (sem `thinking`, `reasoning`, `enable_thinking`).
- Requisições utilitárias (título de sessão, tarefas de uma só chamada) seguem a mesma regra de `off`.
- A doc diz que modelos desconhecidos têm por padrão `low`, `medium`, `high` (`custom-providers.md:181`); pelo código, sem escada declarada o nível `minimal` sai literal. Declarar `supportedReasoningEfforts` elimina a dúvida. (não confirmado ao vivo)
- Quando o id do modelo casa uma família GPT conhecida (`gpt-5`, `gpt-5.1`, `gpt-5.2+`, `gpt-5.6`, `gpt-6-*`...), a escada dessa família é usada para níveis ligados mesmo num endpoint customizado, salvo se `supportedReasoningEfforts` for declarado (`openai-reasoning-effort.ts:122-178`). Um modelo virtual com nome assim deve declarar a própria escada.
- Enviar um nível não garante que o servidor o distinga; o OpenClaw não verifica.

### Cabeçalhos e sessão

- Rota `openai-completions` para provedor customizado: **sem cabeçalho de sessão por padrão**. Vão `Authorization: Bearer <apiKey>`, os `headers` estáticos do provedor e do modelo, e os cabeçalhos do SDK `openai` 7.47.0 (`User-Agent: OpenAI/JS 7.47.0` e `X-Stainless-*`, inferido do código: o `baseUrl` do Thinker não casa nenhuma classe de atribuição em `src/agents/provider-attribution.ts:386-457` e nada remove os cabeçalhos do SDK). (não confirmado ao vivo)
- `compat.sendSessionAffinityHeaders: true` no modelo faz o OpenClaw enviar `session_id`, `x-client-request-id` e `x-session-affinity`, os três com a chave de cache da sessão, enquanto a retenção de cache não for `none` (padrão `short`) (`packages/ai/src/transports/openai-transport-params.ts:319-336`). O valor é `<sessionId>:<contador de fronteira>`, cortado em 64 caracteres (`src/agents/embedded-agent-runner/run/session-boundary-prompt-cache-key.ts:4-21`): muda quando a sessão cruza uma fronteira (compactação, por exemplo). (não confirmado ao vivo)
- `compat.supportsPromptCacheKey: true` envia o mesmo valor no corpo como `prompt_cache_key` (`openai-completions-params.ts:337-339`); sem isso o campo não é enviado a endpoints customizados.
- `x-openclaw-session-id`, `x-openclaw-turn-id`, `x-openclaw-turn-attempt` só vão a rotas nativas da OpenAI (`extensions/openai/shared.ts:104-127`).
- `x-openclaw-session-key`, `x-openclaw-agent-id`, `x-openclaw-scopes` são cabeçalhos de **entrada** do gateway HTTP do OpenClaw (`src/gateway/http-utils.ts:276`, `src/gateway/openresponses-http.ts:299`); nunca são enviados a provedores.

### Outros endpoints

- Em execução, nenhum além do endpoint de inferência. `GET <baseUrl>/models` só no assistente `openclaw onboard` e em `openclaw models list --provider <id> --refresh`; falha é tolerada.
- O assistente valida o endpoint com um pedido real sem stream: `{model, messages:[{role:"user",content:"Hi"}], max_tokens:16, stream:false}` (`src/commands/onboard-custom-config.ts:287-326`). É uma requisição cobrada no Thinker.
- Não chama contagem de tokens. Geração de imagem (`/images/generations`, `/images/edits`) só se configurada em `agents.defaults.mediaModels.image`; não é o caminho do snippet.
- Telemetria do OpenClaw não passa pelo Thinker.

### Recursos usados

- Tools (função), streaming SSE, imagens e vídeo (se declarados em `input`), `reasoning_effort`, compactação baseada em uso.
- Endpoint remoto `openai-completions` desconhecido: `supportsUsageInStreaming` assume `false`. Sem uso no stream o OpenClaw estima o contexto e registra `<provedor>/<modelo> returned no token usage` uma vez por modelo (`custom-providers.md:196-198`).
- Em endpoints customizados o teto de saída enviado é limitado a `janela − entrada estimada − 1`; se sobrar menos que o mínimo útil (16 tokens, ou até 2048 com ferramentas) o OpenClaw nem envia: erro local `context_length_exceeded` e compactação (`openai-completions-params.ts:473-514`). Uma `contextWindow` declarada menor que a real causa compactações precoces; maior que a real, erros de contexto no provedor.

### Erros e retentativas

- 429: até 16 tentativas (15 retentativas) por indisponibilidade; outras falhas transitórias, 8 retentativas em 90 s. Backoff exponencial com jitter; `Retry-After` e `retry-after-ms` definem a espera mínima, e na falta deles valem os cabeçalhos `x-ratelimit-reset-*`. Teto de espera `retry.provider.maxRetryDelayMs` (padrão 60 s); acima dele o OpenClaw vai ao fallback. Janelas de assinatura esgotadas vão direto ao fallback. Fonte: `docs/concepts/retry.md` @ `v2026.12.6` (sem mudança desde a `v2026.12.5`).
- Com fallback de modelo disponível, as retentativas param ao gastar metade do tempo limite da execução.
- Fallback entre modelos e perfis é configurável; `responseModelEquivalent: true` trata o modelo servido por um roteador como o pedido (útil para `auto`).

### Snippet de setup do Thinker

O formato do snippet atual (simples e Detalhado) é válido na `v2026.12.6`, na `v2026.12.5` e na `v2026.10.10`: só usa chaves que existem desde a `v2026.10.10`. Para a configuração detalhada, por modelo:

- `reasoning: true` quando o modelo aceita algum esforço diferente de `none`; `false` quando a lista é vazia.
- `compat.supportedReasoningEfforts`: a lista de esforços do Thinker. Com `none` na lista, `/think off` envia `"none"`; sem `none`, `off` omite o campo.
- `contextWindow` e `maxTokens` reais. `maxTokens` é o que o OpenClaw pede em `max_completion_tokens`.
- `input`: `["text"]` ou `["text","image"]`.
- Manter `compat.supportsUsageInStreaming: true`.
- Opcional: `thinkingLevelMap: {minimal: null}` para tirar do menu um nível base que o modelo não aceita (sem isso o pedido é só rebaixado para o menor declarado).
- Evitar `compat.thinkingLevels` e afins, ou avisar que exigem `v2026.11.10+`.
- Lacunas abertas: sessão (G1), `responseModelEquivalent` (G3), `--strict-json --replace` (G4). A escada de esforço (G5) já está na guia Detalhada.

O comando `openclaw config unset agents.defaults.models.thinker/auto` do snippet de desativação continua válido (`agents.defaults.models` é o mapa de modelos por agente).

### Formato na rede

Variante de harness: o que o OpenClaw manda além do protocolo base e o que exige da resposta, para um provedor customizado com `api: "openai-completions"` (transporte gerenciado do agente embutido). Fonte abreviada: **oc** = `sdk openclaw/openclaw@v2026.12.6` (os itens abaixo não mudaram entre `v2026.12.5` e `v2026.12.6`, salvo `strict` nas ferramentas e a leitura de `timings`). Nada foi visto na rede: não há capturas em `docs/externos/capturas/harness-openclaw/` e um harness não tem endpoint para sonda.

#### `POST {baseUrl}/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `{model, messages, stream}`; `stream: true` salvo `params.streaming: false` no modelo. `max_completion_tokens` = `maxTokens` do modelo, limitado pela janela (`max_tokens` com `compat.maxTokensField`). `stream_options: {include_usage: true}` só com `compat.supportsUsageInStreaming: true`. `reasoning_effort` conforme "Raciocínio e níveis de esforço". Opcionais: `tools`, `tool_choice`, `temperature`, `top_p`, `frequency_penalty`, `presence_penalty`, `seed`, `stop`, `response_format`. **Não envia** a um endpoint customizado: `store`, `prompt_cache_key`, `prompt_cache_retention` (só com os `compat` correspondentes), `parallel_tool_calls`, `user`, `metadata` | oc `packages/ai/src/transports/openai-completions-params.ts:308-358,426-505` | não verificado em produção |
| Mensagens | Prompt de sistema no papel `system` (`developer` só com `compat.supportsDeveloperRole: true` e `reasoning: true`). Partes de conteúdo `text`, `image_url` e `video_url` (as duas últimas só se declaradas em `input`). Assistente sem texto vai com `content: null` | oc `packages/ai/src/openai-completions-messages.ts:84-85,137-148,160-165` | não verificado em produção |
| Cabeçalhos | `Authorization: Bearer`; cabeçalhos do SDK `openai` 7.47.0 (`User-Agent: OpenAI/JS 7.47.0`, `X-Stainless-*`); `headers` estáticos da config. Com `compat.sendSessionAffinityHeaders: true`: `session_id`, `x-client-request-id`, `x-session-affinity` = `<sessionId>:<n>` (até 64 caracteres) | oc `packages/ai/src/transports/openai-transport-params.ts:304-371`; `package.json` (`openai` 7.47.0) | não verificado em produção |
| Resposta | Só lê `choices[0]`. Guarda o `model` devolvido; se difere do pedido, anuncia troca de rota, salvo `responseModelEquivalent: true`. Chunks vazios de keep-alive e só com `role` não contam | oc `packages/ai/src/transports/openai-completions-stream.ts:99,422`; doc <https://docs.openclaw.ai/gateway/config-tools/custom-providers> (2026-12-08) | não verificado em produção |
| Uso | Do chunk com `usage` (ou `choices[0].usage`): `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens` (ou `prompt_cache_hit_tokens`, ou `cached_tokens` no topo), `prompt_tokens_details.cache_write_tokens` (ou `cache_creation_input_tokens`), `completion_tokens_details.reasoning_tokens`. Entrada = `prompt_tokens − cache lido − cache escrito`: `prompt_tokens` precisa **incluir** o cache. Sem `usage`, mas com `timings.prompt_n`/`predicted_n` (formato llama.cpp) no chunk final, deriva o uso deles (`v2026.12.6`); sem nenhum dos dois, o contexto é estimado | oc `packages/ai/src/transports/openai-transport-shared.ts:352-377`; `openai-completions-stream.ts:433-500` | não verificado em produção |
| Stream | `data:`-only SSE pelo SDK. **Exige `finish_reason` em algum chunk ou o terminador `data: [DONE]`**; sem os dois, erro `Stream ended without finish_reason`. Comentários SSE contam como atividade (mantêm a requisição viva) | oc `packages/ai/src/transports/openai-completions-stream.ts:664`; `openai-completions-transport.ts:330-361` | não verificado em produção |
| Ferramentas | `tools: [{type:"function", function:{name, description, parameters}}]`, ordenadas por nome; sem `strict`, salvo `compat.supportsStrictMode: true`, que envia `strict: false`. **`tools: []` nunca é enviado.** Com ferramentas e sem escolha explícita, `tool_choice: "auto"`. Chamadas do assistente em `tool_calls: [{id, type:"function", function:{name, arguments}}]` com o id devolvido pelo servidor, sem reescrita; chamadas paralelas são vários itens no mesmo `tool_calls`. Resultado em `{role:"tool", tool_call_id, content}` (texto; `"(no output)"` quando vazio) | oc `openai-completions-params.ts:359-399`; `providers/openai-tool-schema.ts:46-50`; `openai-completions-messages.ts:58-80,282-300` | não verificado em produção |
| Raciocínio | Lê `delta.reasoning_content`, `delta.reasoning`, `delta.reasoning_text` e `reasoning_details`. Em modelo `reasoning: true` num endpoint não nativo, devolve o raciocínio nos turnos seguintes no mesmo campo em que veio (`reasoning_content`, `reasoning` ou `reasoning_text`) na mensagem do assistente. Blocos `<think>...</think>` no texto ficam escondidos | oc `packages/ai/src/transports/openai-transport-shared.ts:204-206`; `openai-completions-replay.ts:101-106,154-205`; `openai-completions-messages.ts:205-219`; `docs/tools/thinking.md:209` | não verificado em produção |
| Erro | `400`/`422` sem corpo não são retentados. `429` e sobrecarga seguem "Erros e retentativas"; lê `Retry-After`, `retry-after-ms` e `x-ratelimit-reset-*`. Um erro que cita `reasoning_effort` recebe a dica de desligar `compat.supportsReasoningEffort` | doc <https://docs.openclaw.ai/tools/thinking> (2026-12-08); oc `docs/concepts/retry.md` | não verificado em produção |

## Como o Thinker implementa hoje

Referências no commit `ee8669e6` (`v0.50.7`), salvo indicação.

- Superfície declarada `chat_completions`: `packages/shared/src/agent-type.ts:76`; rótulo `:108`; grupo "personal" `:137`; ícone `:144`.
- Snippet CLI: `getOpenClawSnippet` em `packages/shared/src/setup-snippets.ts:93-120`. Guia simples (sem `details`): `auto` e cada modelo virtual com `id`, `name` (`Thinker <id>`), `input: ["text","image"]`, `contextWindow: 128000` e `maxTokens: 16384` (constantes em `:20-21`) e `compat: {supportsUsageInStreaming: true}`. Comandos `openclaw config set models.providers.thinker '<json>'` (sem `--strict-json`, `--merge` nem `--replace`), `openclaw config set agents.defaults.model.primary thinker/auto`, `openclaw gateway restart`. Registro para a CLI em `:552`. Em nenhuma guia: `sendSessionAffinityHeaders`, `responseModelEquivalent`.
- Guia **Detalhada** da aba Conexão (`OpenClawSetup.tsx:75-76` passa `level.details`): `openClawDetailedModel` (`setup-snippets.ts:76-91`) emite `reasoning` (verdadeiro se há esforço diferente de `none`), `input` conforme `imageInput`, `contextWindow`/`maxTokens` reais (com fallback 128000/16384) e `compat.supportedReasoningEfforts` = lista de esforços do Thinker (inclusive `none`) quando há raciocínio. Não usa `compat.thinkingLevels` (compatível com versões antes da `v2026.11.10`).
- Assistente: `getOpenClawWizardSnippet` = `openclaw onboard` em `packages/frontend/src/services/framework-snippets.ts:478-480`; desativação em `:315-319` e `packages/frontend/src/components/RoutingInstructionModal.tsx:25-28`; tela `packages/frontend/src/components/OpenClawSetup.tsx`. Guia: `docs/usuario/conectar-harnesses.md:117-127` e `:424`.
- Sessão: `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:22-37,68-81`) lê, nesta ordem, `x-session-key`, `x-openclaw-session-key`, ..., `session_id` (`:33`), ..., `x-session-id`, `x-session-affinity` (`:36`); usado em `proxy.controller.ts:691-696` e `:1414`. Sem cabeçalho a chave é `default`. O nome do harness vem de `harnessName` (`packages/backend/src/live-session/live-wire.ts:43-57`), que só reconhece o OpenClaw por `x-openclaw-session-key` (`:49`).
- Classificação do chamador: `caller-classifier.ts:107-109` reconhece `User-Agent: OpenAI/JS <versão>` como SDK OpenAI; não há regra OpenClaw. O `agent_type` vem da configuração do agente no dashboard.
- Parâmetros: `reasoning_effort` e os tetos `max_tokens`/`max_completion_tokens`/`max_output_tokens` são ajustados por rota em `packages/backend/src/routing/proxy/param-fit.ts:27-45,46,166` (esforço que a rota não tem vai para um nível aceito; teto acima do máximo da rota é cortado). `prompt_cache_key` do cliente é repassado (`responses-adapter.ts:192`, `chatgpt-adapter.ts:122-125`).
- `POST /v1/responses` existe (`proxy.controller.ts:667`).
- Outras referências: `database-seeder.service.ts:284`, `seed-cohorts.ts:129`, `SetupStepAddProvider.tsx`, `VirtualModelsHint.tsx:61-62`.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O OpenClaw não envia cabeçalho de sessão a um provedor customizado por padrão; envia `session_id`, `x-client-request-id` e `x-session-affinity` com `compat.sendSessionAffinityHeaders: true` no modelo. O Thinker já lê `session_id` e `x-session-affinity` (`harness-session.ts:33,36`), mas o snippet não liga a flag: sessão sempre `default`, sem agrupamento, afinidade de cache nem momentum. Além disso `harness-session.ts:6,24` e `live-wire.ts:49` supõem que o OpenClaw envia `x-openclaw-session-key`, que é cabeçalho de entrada do gateway dele. Sugestão: ligar a flag no snippet; identificar o harness por outro sinal; confirmar por captura. | frontend-dev, backend-dev | [#682](https://github.com/patrickbrandao/thinker/issues/682) (antes comentada em #318, do OpenCode, já fechada) | aberta |
| G2 | degradação | Snippet declara só `{id:auto,name}`: sem `input:["text","image"]` as imagens nunca são enviadas; sem `contextWindow`/`maxTokens` valem padrões do cliente; sem `compat.supportsUsageInStreaming: true` o OpenClaw não pede `include_usage` e estima o contexto. Sugestão: enriquecer snippet e guia; conferir o `usage` no stream do Thinker. | frontend-dev | [#389](https://github.com/patrickbrandao/thinker/issues/389) | resolvida (snippet com input, contextWindow e supportsUsageInStreaming) |
| G3 | oportunidade | `responseModelEquivalent: true` no modelo `auto`/virtuais evita avisos de troca de rota quando o Thinker serve outro modelo; hoje o snippet não define. Campo presente desde a `v2026.10.10`. Sem issue. | frontend-dev | — | aberta |
| G4 | oportunidade | `models.providers.<id>` é caminho protegido: `config set` recusa a substituição que removeria entradas existentes sem `--replace` (`docs/cli/config.md:291-301`). Reaplicar o snippet depois de remover ou renomear um modelo virtual pode ser recusado. Sugestão: `--strict-json --replace` no snippet (não verificado ao vivo). Sem issue. | frontend-dev | — | aberta |
| G5 | degradação | O snippet não declara `reasoning` nem os esforços por modelo: para o OpenClaw todo modelo do Thinker é sem raciocínio, `/think` só oferece `off` e `reasoning_effort` nunca é enviado. Sugestão: `reasoning` conforme a lista de esforços do Thinker e `compat.supportedReasoningEfforts` com a lista (inclusive `none`); `thinkingLevels` só com aviso de versão mínima `v2026.11.10`. | frontend-dev | [#681](https://github.com/patrickbrandao/thinker/issues/681) | resolvida em `ee8669e6` (`v0.50.7`) na guia **Detalhada** da aba Conexão (`openClawDetailedModel` em `setup-snippets.ts`); o trecho simples segue sem raciocínio |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa sobre `openclaw v2026.10.10` (commit `7dc3350`). Corrigida a premissa do esqueleto sobre `x-openclaw-session-key` (é cabeçalho de entrada do gateway do OpenClaw). Lacunas G1-G4; issue #389 aberta e comentário em #318.
- 2026-12-08: revisão sobre `openclaw v2026.12.5` (commit `7dea2a3`), comparada por diff com a `v2026.10.10`. Acrescentados o schema completo de `models[]` e de `compat`, a seção de raciocínio (níveis oferecidos, onde se escolhe, padrão `medium`, valor de `reasoning_effort` por nível), os padrões de janela (`200000`) e saída (`32768` pela regra nova) e `### Formato na rede` (nível `doc`). Mudanças desde a revisão anterior: padrão de `maxTokens` de `8192` para a regra de até `32768` (`v2026.11.3`); `compat.thinkingLevels`, `adaptiveThinking`, `thinkingRequired`, `thinkingLevelLabels` (`v2026.11.10`); `compat.cachesInstructions`; `name`, `icon`, `remote` e `auth: none|native-command` no provedor; `tools: []` deixou de ser enviado; limite de retentativas em 429 de 10 para 16 tentativas; o assistente de provedor customizado passou a descobrir modelos por `GET /models` (`v2026.11.5`); `extensions/openai/transport-policy.ts` foi incorporado a `extensions/openai/shared.ts`. Corrigido: `compat.sendSessionAffinityHeaders` já existia na `v2026.10.10` e não constava; a seção "Como o Thinker implementa hoje" foi refeita (o Thinker passou a ler `session_id` e `x-session-affinity`). G1 reescrita com issue própria #682; G4 com fonte na doc da CLI; G5 nova, issue #681.
- 2026-12-09: revisão sobre `openclaw v2026.12.6` (commit `d2bdde9`), comparada por diff com a `v2026.12.5`. Nada muda no caminho do Thinker (schema do provedor e de `models[]`, raciocínio, cabeçalhos, retentativas e assistente de onboarding idênticos; SDK `openai` segue 7.47.0). Mudanças registradas: `supportsStrictMode: true` agora só envia `strict: false`; seis chaves novas de `compat` (`seedField`, `emitsDsmlToolCalls`, `requiresTypedUnionBranches`, `requiresNonEmptyUserOrAssistantMessage`, `cacheControlSystemOnly`, `cacheControlSharedSystem`); `strictMessageKeys` passa resultados de ferramenta como linhas JSON numa mensagem `user`; uso derivado de `timings` (llama.cpp) quando falta `usage`. G5 marcada resolvida em `ee8669e6` (`v0.50.7`); "Como o Thinker implementa hoje" refeita para a guia Detalhada.
