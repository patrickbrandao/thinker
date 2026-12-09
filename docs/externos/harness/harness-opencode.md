---
id: harness-opencode
categoria: harness
entidade: OpenCode
agente: harness-opencode
thinker_ids: [opencode]
revisado_em: 2026-12-09
versao_observada: opencode v2.5.0 (tag e6b216f, 2026-12-09)
---

# OpenCode (harness)

Especificação mantida pelo agente `harness-opencode` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- OpenCode (repositório `anomalyco/opencode`) está na **v2.5.0** (2026-12-09). O OpenCode 1 segue vivo (`v1.19.6`, 2026-11-17).
- Novo cliente de terminal em Rust, `opencode-native` (tags `cli-rs-v0.1.0-preview.1` a `.4`, 2026-12-08/09), em prévia. Ele embute e usa o **mesmo servidor** `opencode` 2.5.0, que é quem faz os pedidos de modelo: cabeçalhos e corpo são os mesmos. O valor de `x-opencode-client`/nome no `User-Agent` quando o servidor é iniciado por ele não foi confirmado.
- **Novidade da v2.5.0 para gateways:** `capabilities.temperature: false` (e `topP`/`topK: false` vindos do catálogo) agora **remove** `temperature`, `top_p` e `top_k` do pedido (#69016). Novo `compatibility.requireAssistantContent`.
- Para um gateway, o OpenCode fala **Chat Completions** e usa uma lista de modelos **escrita à mão na configuração**; não chama `GET /v1/models` de provedores customizados.
- **Correção desta revisão:** `aisdk:@ai-sdk/openai-compatible` **não roda o AI SDK**. Ao carregar a config, o OpenCode reescreve esse pacote para o nativo `@opencode/ai/providers/openai-compatible`. Os dois nomes dão o mesmo código, os mesmos cabeçalhos, o mesmo corpo e as mesmas variantes. Isso já era assim na v2.2.5; o dossiê anterior não tinha visto.
- **Consequência:** todo modelo customizado sem `capabilities.reasoning` nem `variants` ganha sozinho as variantes `low`, `medium` e `high`, cada uma mandando `reasoning_effort`. O snippet simples do Thinker já produz isso hoje (G7).
- Cabeçalhos de sessão e `User-Agent` não mudaram entre v2.2.5 e v2.5.0. O Thinker já os lê.
- Sem `limit` e `capabilities` na config, o OpenCode assume janela de 200.000, saída de 32.000, ferramentas, entrada `text` + `image` (sem `pdf`).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenCode repository | <https://github.com/anomalyco/opencode> | tag `v2.5.0` (2026-12-09, commit `e6b216fd824d`); comparada com a tag `v2.4.6` (`9f37636147b5`) |
| Cliente Rust `opencode-native` | releases `cli-rs-v*` do mesmo repositório | `cli-rs-v0.1.0-preview.4` (2026-12-09, embute opencode 2.5.0); só notas de release lidas |
| Docs v2 no fonte (providers, models, migrate-v1, claude-agent) | `services/site/src/docs/content/` do repositório | v2.5.0 (sem mudança em providers/models desde a v2.4.6) |
| Testes do próprio OpenCode (comportamento esperado de config e resolução de modelo) | `packages/core/test/config/provider.test.ts`, `packages/core/test/model-resolver.test.ts` | v2.4.6 (não relidos na v2.5.0) |
| Spec do provedor Claude Agent | `specs/v2/claude-agent-provider.md` do repositório | dev `4db5933` (2026-11-06); não relida nesta revisão |
| CHANGELOG da v2 | `CHANGELOG.md` do repositório | v2.5.0 |
| Providers docs (site) | <https://opencode.ai/docs/providers/> | 2026-12-08 (só cita o pacote nativo; nenhum `aisdk:`) |
| Config schema | <https://opencode.ai/config.json> | 2026-12-09 (sonda `GET`, 200, 75.907 bytes, igual ao de 2026-12-08; ainda sem `requireAssistantContent`) |

Nas referências abaixo, `arquivo:linha` sem outra indicação é da tag `v2.4.6`; o diff para a `v2.5.0` foi lido arquivo a arquivo e só o que mudou cita `v2.5.0`. Em `openai-chat.ts`, linhas acima de 343 andaram +1 ou +2 na v2.5.0 sem mudança de comportamento.

## Contrato

### Configuração do gateway

- Arquivo: `~/.config/opencode/opencode.json` (ou `opencode.jsonc`, ou `opencode.json` no projeto). `$schema`: `https://opencode.ai/config.json`.
- **Formato v2**: mapa `providers.<id>` com `canonical`, `name`, `env`, `package`, `compatibility`, `settings`, `headers`, `body` e `models`. O id do provedor é o prefixo em `provider/model`. (`packages/schema/src/config/provider.ts:113-122`; `providers.mdx` seção "Custom")
- O schema público marca `additionalProperties: false` em provedor, modelo, `capabilities`, `capabilities.reasoning`, `limit` e em cada variante: chave desconhecida aparece como erro no editor. Se o OpenCode recusa a config em tempo de execução não foi verificado. (sonda `GET https://opencode.ai/config.json`, 2026-12-08)
- **Formato v1** (`provider.<id>` com `npm`, `options`) ainda é aceito e migrado (`packages/core/src/v1/config/migrate.ts`); `npm` vira `aisdk:<npm>`. O OpenCode 1 não entende `providers`/`package`/`settings`.

#### Pacote: `aisdk:@ai-sdk/openai-compatible` é o pacote nativo

- Toda edição de provedor ou modelo passa por `AISDKNative.rewrite` (`packages/core/src/provider.ts:421-431` e `:439-463`; `packages/core/src/model.ts:181-199`).
- A tabela de troca tem `@ai-sdk/openai-compatible` → `@opencode/ai/providers/openai-compatible` (`packages/core/src/aisdk-native.ts:117-138`, linha 131), aplicada a qualquer especificador com prefixo `aisdk:` (`:210-220`).
- Na troca, `settings.headers` vira `headers`, `settings.extraBody` vira `body`, e o id do provedor entra como `settings.provider` (`:86-115`).
- Só segue pelo AI SDK de verdade um pacote `aisdk:` sem equivalente nativo (`packages/core/src/model-resolver.ts:231-245`).
- Resultado: `package: "aisdk:@ai-sdk/openai-compatible"` e `package: "@opencode/ai/providers/openai-compatible"` são equivalentes na rede. Os docs v2 só mostram o nativo.
- Teste do próprio OpenCode confirma: com `aisdk:@ai-sdk/openai-compatible`, `settings.apiKey` e `settings.baseURL` terminando em `/v1`, sai `authorization: Bearer <chave>`, API `chat-completions` e `max_completion_tokens` (`packages/core/test/model-resolver.test.ts:504-545`).

#### Credencial e URL base

- `settings.apiKey` literal (por exemplo `thk_...`) vai como `Authorization: Bearer <chave>`. O pacote declara `auth: Provider.apiKey([])` (`packages/ai/src/providers/openai-compatible.ts:21`); o padrão é cabeçalho `authorization` com prefixo `Bearer ` (`packages/ai/src/route/auth.ts:139-150`); a chave literal vira a fonte da credencial (`packages/ai/src/provider.ts:264-288`; `packages/ai/src/route/credential.ts:11-25`).
- `apiKey` aceita `{env:VAR}` e `{file:caminho}`. `env: ["VAR"]` no provedor lista variáveis que fornecem a chave.
- Uma credencial guardada pelo OpenCode para o mesmo id de provedor **substitui** `settings.apiKey` (`packages/core/src/model-resolver.ts:342-346`).
- Sem chave na config, sem credencial guardada e sem variável: o pacote nativo recebe `apiKey: false` e **não manda `Authorization`** (`packages/core/src/model-resolver.ts:541-553`). O Thinker responde 401.
- `settings.baseURL` é obrigatório nesse pacote (`requireBaseURL`, `openai-compatible.ts:20`). A URL final é a base sem barras finais mais `/chat/completions` (`packages/ai/src/route/endpoint.ts:70-82`; `packages/ai/src/protocols/openai-chat.ts:39`). Base `http://host:2099/v1` vira `POST http://host:2099/v1/chat/completions`.
- `settings.baseURL` aceita `${VAR}`, trocado pelo ambiente; variável faltando impede o modelo de iniciar (`model-resolver.ts:429-454`).
- Outras chaves de `settings` que o OpenCode lê: `timeout`, `headerTimeout`, `chunkTimeout`, `compaction`, `cache`, `transport`, `encoding`, `tls` (`packages/schema/src/provider.ts:91-103`). Qualquer outra chave vai ao pacote como opção nativa (é assim que `reasoningEffort` chega ao corpo).
- `headers` (provedor, modelo, variante) somam cabeçalhos fixos. `body` é mesclado em profundidade no JSON do pedido (`packages/ai/src/route/transport/http.ts:19-27`). Ordem: provedor, modelo, variante.

### Seleção de modelo

- Os modelos de um provedor customizado vêm de `providers.<id>.models`: a chave é o id selecionável e `modelID` (opcional) é o id enviado. Não há chamada a `/v1/models` do gateway; discovery existe só para Ollama, LM Studio e vLLM.
- Modelo padrão: chave `model` no formato `provider/model`. A raiz **não guarda variante**: `"thinker/auto#high"` vale como `thinker/auto` (`models.mdx`, seções "Defaults" e "Caveats"). Variante se escolhe por sessão, `--model provider/model#variante`, agente ou comando.
- Sem modelo padrão configurado, o OpenCode usa o modelo da sessão mais recente (v2.4.5, #68099).
- Campos por modelo (`packages/schema/src/config/provider.ts:75-111`): `modelID`, `type`, `family`, `name`, `releaseDate`, `compatibility`, `package`, `settings`, `headers`, `body`, `capabilities`, `variants`, `cost`, `disabled`, `limit`.

#### Limites

- `limit.context`, `limit.input`, `limit.output`: inteiros, todos opcionais (`provider.ts:54-58`). Padrão de modelo fora do catálogo: `context` 200.000 e `output` 32.000, sem `input` (`packages/schema/src/model.ts:148-161`).
- O valor enviado em `max_completion_tokens` é `min(limit.output, 256.000)`, reduzido ao espaço que sobra na janela (`context` × 0,99 menos a entrada) e nunca abaixo de 1.024 (`packages/core/src/session/model-request.ts:62-72`, `:103-111`, `:474-479`). `limit.output` 0 cai em 32.000.
- A compactação automática usa `limit.input` limitado por `limit.context`.

#### Capacidades (`capabilities`)

| Campo | Tipo | Padrão (modelo customizado) | Efeito |
|---|---|---|---|
| `tools` | booleano | `true` | Só informativo no núcleo da v2.4.6: não achei leitura dele ao montar o pedido, só na tela de detalhes do app (`packages/app/src/runtime/server/global-sync/utils.ts:92`). `tools: false` **não** impede o envio de ferramentas (não confirmado ao vivo). |
| `freeform` | lista (`text`, `regex`, `lark`) | ausente | Ferramentas de texto livre (`type: "custom"`). Ausente ou `[]`: só ferramentas JSON. |
| `input` | lista de strings livres | `["text", "image"]` | Decide quais anexos vão ao modelo (abaixo). |
| `output` | lista de strings livres | `["text"]` | Usado para saber se o modelo responde texto (`packages/core/src/model.ts:407-412`). |
| `temperature` | booleano | ausente | Desde a v2.5.0, `false` **tira `temperature` do pedido** (o catálogo também pode marcar `topP`/`topK: false`, que tiram `top_p`/`top_k`; a config só expõe `temperature`). Ausente ou `true`: enviado se o agente definir (`v2.5.0 packages/ai/src/route/client.ts:154-157`; `packages/core/src/model-resolver.ts:258-263`; `packages/core/src/aisdk.ts:429-430`; #69016). |
| `reasoning` | objeto | ausente | Gera as variantes (abaixo). |

- Fonte dos tipos e padrões: `packages/schema/src/model.ts:82-96`. A config é parcial: campo omitido herda o padrão (`packages/core/src/model.ts:35-44`).
- Valores que o OpenCode reconhece em `input`: `text`, `image`, `audio`, `video`, `pdf`. A classificação é por tipo MIME e o teste é por prefixo (`packages/core/src/session/model-request.ts:144-149`, `:192-200`). O schema aceita qualquer string.
- **Omitir uma modalidade** (por exemplo `input: ["text"]`, sem `image`): cada anexo daquele tipo é trocado, no pedido, pelo texto `ERROR: Cannot read <nome> (this model does not support image input). Inform the user.`. Nada é enviado como imagem e o pedido não falha.
- **`pdf` não está no padrão.** Sem `pdf` em `input`, um PDF anexado nunca chega ao gateway. Com `pdf`, ele vai como parte `{type:"file", file:{filename, file_data}}` em data URL (`packages/ai/src/protocols/openai-chat.ts:414-423`).
- `audio` e `video` só saem nas APIs nativas do Gemini. Em Chat Completions são sempre trocados pelo texto de erro, mesmo declarados (`model-request.ts:154-156`, `:192-195`).
- Imagem vai como `{type:"image_url", image_url:{url}}` (URL ou data URL) (`openai-chat.ts:424-429`).

#### Raciocínio e variantes

- `capabilities.reasoning` segue o formato do models.dev v2 (`packages/schema/src/config/provider.ts:61-72`): `{ supported: false }` ou `{ supported: true, toggle?, effort?: string[], budget?: { min?, max? } }`.
- As variantes saem de `Variant.resolve` conforme o pacote final do modelo (`packages/core/src/variant.ts:30-41`, mapa `PROTOCOLS` em `:582-692`). `@opencode/ai/providers/openai-compatible` usa o protocolo `openaiCompatible` (`:672`), que é o `openaiChat` salvo quando o id do provedor é `nvidia` (`:255-258`).
- No `openaiChat` (`:106-109`): **uma variante por valor de `effort`**. O id da variante é o próprio valor e ela carrega `settings.reasoningEffort: <valor>` (`:50-53`, `:64`). `toggle` e `budget` **não geram nada** nesse protocolo.
- O valor `default` é descartado da lista (`:19`). Valores repetidos viram uma variante só (`:40`).
- **Não há lista fechada de esforços.** `effort` é lista de strings livres no schema. Na rede, `ReasoningEffort` é string aberta: os nomes `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` servem só de sugestão de tipo (`packages/ai/src/schema/options.ts:196-201`). Opção que não é string é ignorada (`packages/ai/src/protocols/utils/open-responses-options.ts:51`).
- No corpo, a variante escolhida acrescenta só o campo de topo `reasoning_effort: "<valor>"` (`openai-chat.ts:804`). Nenhum `reasoning`, `thinking` ou `chat_template_kwargs`. `"none"` vai literal como `reasoning_effort: "none"`.

Casos, para um modelo customizado no pacote compatível:

| Config do modelo | Variantes |
|---|---|
| sem `capabilities.reasoning` e sem `variants` | `low`, `medium`, `high` (implícitas) (`packages/core/src/config/plugin/provider.ts:124-137`; `variant.ts:43`) |
| `reasoning: { supported: false }` | nenhuma |
| `reasoning: { supported: true }` (sem controles) | nenhuma |
| `reasoning: { supported: true, effort: [] }` | nenhuma |
| `reasoning: { supported: true, effort: ["none","low","high","max"] }` | `none`, `low`, `high`, `max` |
| `reasoning: { supported: true, toggle: true }` ou só `budget` | nenhuma |
| `variants: [...]` sem `reasoning` | só as listadas (as implícitas não aparecem) |
| `reasoning` + `variants` | as de `reasoning`, com as de `variants` por cima (mesmo id mescla; id novo é acrescentado) (`config/plugin/provider.ts:238-260`) |

- Teste do OpenCode que cobre esses casos, com pacotes `aisdk:` normalizados antes de gerar variantes: `packages/core/test/config/provider.test.ts:964-1049`.
- **Sem variante escolhida, nenhum `reasoning_effort` é enviado.** O pacote compatível não tem padrão de esforço (os padrões de GPT-5 valem só para os pacotes `openai`, `azure`, `amazon-bedrock` e `opencode`: `packages/ai/src/providers/openai-options.ts:40-56`). Um padrão só existe se a config puser `settings.reasoningEffort` no provedor ou no modelo.
- Variante inexistente dá erro de resolução (`Variant unavailable for <provider>/<model>: <id>`, `model-resolver.ts:163-176`). O id `default` significa "sem variante".
- **Pedido de título usa a variante mais baixa.** Sem modelo próprio para o agente `title` e sem modelo pequeno do provedor, o título vai ao modelo da sessão com a primeira variante existente entre `none`, `minimal` e `low` (`low` só se estiver abaixo da variante da sessão) (`packages/core/src/session/context.ts:127-162`, `:274-287`). Declarar `none` faz os títulos chegarem com `reasoning_effort: "none"`.
- "Modelo pequeno" do provedor é escolhido pelo campo `family` (`gpt-luna`, `gemini-flash-lite`, `gemini-flash`, `claude-haiku`) (`packages/core/src/model.ts:367-379`). Modelo customizado sem `family` nunca é escolhido.
- Variantes explícitas (`variants: [{ id, settings?, headers?, body? }]`) funcionam igual nos dois nomes de pacote. `body: { reasoning_effort: "x" }` numa variante é mesclado no corpo (teste `packages/core/test/model-resolver.test.ts:654-675`). Em pacote que fica de fato no AI SDK, o `body` também é mesclado, pelo `fetch` embrulhado (`packages/core/src/aisdk.ts:158-163`).

#### Compatibilidade (`compatibility`, provedor ou modelo)

Campos lidos por Chat Completions (`packages/schema/src/model-compatibility.ts:26-53`): `reasoningField`, `requireReasoning`, `maxTokensField` (`max_completion_tokens` ou `max_tokens`), `requireFinishReason` (padrão `true`), `requireAssistantAfterTool`, `supportsPromptCacheKey` (padrão `false` em Chat), `streamUsage` (padrão `true`), `cacheFormat` (`anthropic` ou `alibaba`). Novo na v2.5.0: `requireAssistantContent` (manda `content: ""` em vez de `null` na mensagem de assistente que só tem chamadas de ferramenta; ligado por padrão só no Workers AI) (`v2.5.0 packages/ai/src/schema/options.ts:225-226`; `openai-chat.ts:532`).

### Cabeçalhos e sessão

Enviados em toda requisição de modelo (sessão principal, subagente, compactação, título) por `packages/core/src/session/model-request.ts:498-512` (`:500-511` na v2.5.0). Mesmo conjunto da v2.2.5 (`:291-305` naquela tag) até a v2.5.0. Valem para qualquer pacote, nativo ou AI SDK.

| Cabeçalho | Valor | Quando |
|---|---|---|
| `x-opencode-session-id` | id da sessão (`ses_...`) | sempre |
| `x-opencode-parent-session-id` | id da sessão-mãe | só em subagente/filha |
| `x-session-affinity` | id raiz do grupo (affinity) | sempre |
| `X-Session-Id` | idem affinity | sempre |
| `x-parent-session-id` | id da sessão-mãe | só em subagente/filha |
| `x-opencode-session` | idem affinity | sempre |
| `x-opencode-project` | id do projeto | sempre |
| `x-opencode-client` | nome do app (`cli`, ...) | sempre |
| `User-Agent` | `opencode/<canal>/<versão>/<nome>` (`packages/core/src/app.ts:22-24`) | sempre |
| `Authorization` | `Bearer <chave>` | quando há chave |

- Affinity (`packages/core/src/session/affinity.ts:7-8`): filhos usam o id da mãe, forks usam a sessão de origem, senão o id da própria sessão.
- A chave de cache é a affinity sem o prefixo `ses_` (`model-request.ts:514`). O corpo só leva `prompt_cache_key` se `compatibility.supportsPromptCacheKey` for `true` (`openai-chat.ts:794-801`).
- Gerações avulsas (`packages/core/src/generate.ts:158`) mandam só `x-opencode-session`.
- O canal por distribuição (npm, brew, desktop) segue não confirmado. O nome do app padrão é `opencode` quando quem inicia o servidor não informa outro (`packages/core/src/app.ts:16`). O OpenCode **não** envia `x-session-key`.
- `opencode-native` (Rust) não fala com o modelo: usa o servidor `opencode` embutido, que monta os mesmos cabeçalhos. Que `app.name` esse servidor recebe nesse caso (não confirmado).
- Os cabeçalhos `x-opencode-instructions-skills`, `x-opencode-event-watches` e `x-opencode-artifacts` são de **respostas** do Console, não vão ao gateway.

### Provedor Claude Agent (`claude-agent`) apontado para um gateway

Fonte: `services/site/src/docs/content/claude-agent.mdx` e `packages/core/src/plugin/provider/claude-agent/claude/query-options.ts:44-58`; lançado na v2.2.3 (#58782).

- O OpenCode inicia o `claude` do `PATH` (ou `OPENCODE_CLAUDE_PATH`), versão mínima 2.1.248 (`claude/probe.ts:22`), via `@anthropic-ai/claude-agent-sdk` `0.3.301`.
- Config `providers.claude-agent` vira variáveis do Claude Code: `settings.baseURL` → `ANTHROPIC_BASE_URL`, `settings.apiKey` → `ANTHROPIC_API_KEY`, `settings.authToken` → `ANTHROPIC_AUTH_TOKEN`, `settings.headerTimeout` → `API_TIMEOUT_MS`, `settings.chunkTimeout` → `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `headers` → `ANTHROPIC_CUSTOM_HEADERS`, `body` → `CLAUDE_CODE_EXTRA_BODY`.
- Com `settings.baseURL` apontando para o Thinker, o tráfego chega em `POST /v1/messages` com a identificação do **Claude Code** (ver [harness-claude-code](harness-claude-code.md)). Os cabeçalhos `x-opencode-*` **não** aparecem.
- Ferramentas embutidas desligadas (`tools: []`, `query-options.ts:100`), só MCP `mcp__opencode__<nome>`; system prompt `claude_code` mais as instruções do OpenCode.
- Os modelos vêm do `claude` (aliases `opus`, `sonnet`, `haiku`). Atrás de um gateway chegam ids `claude-*` reais (remapeamento por `ANTHROPIC_DEFAULT_*_MODEL` não confirmado neste caminho).
- Custo: o OpenCode mostra $0 quando há URL base customizada (`claude-agent/provider.ts:152-153`). O OpenCode não retenta nesse caminho (`claude-agent/session.ts:54-57`).

### Outros endpoints

- Contra o gateway configurado, só a rota de inferência: `POST {baseURL}/chat/completions` (ou `/responses` com o pacote `.../openai-compatible/responses`). Sem token counting, health ou telemetria para o gateway.
- Telemetria, catálogo e atualização do próprio OpenCode vão para `opencode.ai`/models.dev, fora do gateway.
- Plugins podem responder a um pedido de modelo sem ir à rede, pelo hook `session.http.request` (v2.4.4, #67635). Não afeta o gateway.

### Recursos usados

- Chat Completions sempre com `stream: true`, tool calls (paralelos e em subagentes: requisições concorrentes com sessões-filhas), raciocínio por variante, imagens, compactação automática, cache de prompt via `settings.cache.ttl`.
- Tempo limite padrão: 300 s para os cabeçalhos da resposta e 900 s sem dados no stream; `settings.timeout` (total) não tem padrão (`packages/core/src/provider.ts:245-278`).
- Recuperação automática quando o provedor recusa por excesso de anexos ou corpo grande demais: o OpenCode remove mídia antiga e só depois compacta (v2.4.6, #68824).

### Erros e retentativas

- Política (`packages/core/src/model-retry.ts:22-36`, `:63-89`): até 10 retentativas, backoff exponencial de 2 s com teto de 10 s por intervalo e jitter; respeita `retry-after-ms` e `retry-after` (`packages/ai/src/route/executor.ts:57-60`) com teto de 15 min. Timeouts: no máximo 3 retentativas.
- Rede sem caminho até o host (`ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`, `EHOSTUNREACH`, `ENETDOWN`): orçamento próprio, intervalos de 2 s até 30 s por até **1 hora** (`model-retry.ts:38-61`; lançado na v2.2.6, #61880). Conexão recusada fica de fora.
- O cabeçalho de resposta `x-should-retry: true|false` numa resposta de erro decide a retentativa, acima da classificação (`packages/ai/src/schema/errors.ts:253-260`, `:305-306`).
- Classificação por status (`packages/ai/src/provider-error.ts:242-330`): 401/403 credencial; 402 cota; 429 limite de taxa (retenta); 408, 409 e 5xx falha do provedor (retenta); 413 corpo grande demais; qualquer outro 4xx é pedido inválido (não retenta).
- Desde a v2.5.0, código `user_request_timeout` ou texto `use a smaller request size` (fora do 429) também conta como corpo grande demais e leva à redução de anexos/compactação em vez de retentativa (`v2.5.0 provider-error.ts:69-73`, `:270-274`; #69149). Stream que termina antes do fim (`incomplete-stream`) é falha do provedor, que pode retentar; saída que não decodifica não retenta (`v2.5.0 packages/ai/src/schema/errors.ts:338-341`).
- **Estouro de contexto** dispara compactação em vez de falha. Vale para 4xx (não 429) com código `context_length_exceeded` ou `model_context_window_exceeded`, ou com texto que case com a lista de padrões (`provider-error.ts:16-59`, `:274-282`).
- Chamadas avulsas (título etc.) só retentam falhas em que o provedor não chegou a executar, 3 vezes (`model-retry.ts:104-131`).
- Recomendação para o Thinker: 429/5xx transitórios com `retry-after` correto; 4xx claro e rápido para modelo inexistente; erro de contexto com o código `context_length_exceeded`.

### Snippet de setup do Thinker

- O snippet simples (`providers.thinker`, `package: "aisdk:@ai-sdk/openai-compatible"`, `settings.baseURL`/`apiKey`, `models` só com `name`) **continua válido** na v2.5.0. Ele roda no pacote nativo (reescrita acima).
- O que ele deixa por conta dos padrões do OpenCode, para cada modelo: janela 200.000, saída 32.000, entrada `text` + `image` (PDF nunca enviado) e as variantes implícitas `low`/`medium`/`high` (G7).
- Para a configuração detalhada: usar o nome nativo `@opencode/ai/providers/openai-compatible` (é o dos docs) é cosmético; o que muda o comportamento são os campos por modelo. Sempre escrever `capabilities.reasoning`: `{ supported: true, effort: [...] }` com os níveis reais, ou `{ supported: false }` quando o modelo não tem níveis **ou quando o Thinker não sabe**. Omitir o campo traz de volta `low`/`medium`/`high`.
- `limit.context` e `limit.output` com os valores reais; `capabilities.input` com `pdf` quando a rota aceita PDF; `capabilities.tools` não muda o pedido; `capabilities.temperature: false` quando a rota recusa temperatura (v2.5.0+).
- Quem usa o OpenCode 1 precisa do formato `provider`/`npm`/`options` (G2). O caminho alternativo pelo provedor Claude Agent está em `conectar-harnesses.md` (G5), ainda sem teste ao vivo.

### Formato na rede

Nenhuma captura em `docs/externos/capturas/harness-opencode/`: tudo abaixo vem do código do cliente. `sdk` abrevia `sdk anomalyco/opencode@v2.4.6`; o diff até a `v2.5.0` foi conferido e as mudanças estão marcadas `v2.5.0`.

#### `POST {baseURL}/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages, tools?, tool_choice?, stream:true, stream_options:{include_usage:true}, max_completion_tokens, reasoning_effort?, temperature?, top_p?, frequency_penalty?, presence_penalty?, seed?, stop?, parallel_tool_calls?, prompt_cache_key?, prompt_cache_retention?, prompt_cache_options?, verbosity?, service_tier?, metadata?, safety_identifier?}`. Sempre `stream:true`; não existe pedido sem stream. `stream_options` some com `compatibility.streamUsage:false`. `max_tokens` no lugar de `max_completion_tokens` só com `compatibility.maxTokensField` ou para provedores/URLs conhecidos (DeepSeek, Moonshot, Together, Z.AI, Nvidia, Cerebras, Chutes, Cloudflare). `store` só para OpenAI/Azure. Campos de `body` da config são mesclados por cima. Desde a v2.5.0, `temperature`/`top_p`/`top_k` somem quando o modelo os marca `false` (`v2.5.0 packages/ai/src/route/client.ts:154-157`). | `sdk packages/ai/src/protocols/openai-chat.ts:164-195`, `:714-746`, `:790-811`, `:838-861`; `packages/ai/src/route/transport/http.ts:19-27` | não verificado em produção |
| Pedido (mensagens) | System prompt em uma mensagem `role:"system"` com texto juntado (vira lista de partes `text` com `cache_control` só com `compatibility.cacheFormat`). Mensagem de sistema no meio da conversa é anexada à mensagem `user` anterior. Partes de usuário: `text`, `image_url` (URL ou data URL), `file` (`{filename, file_data}`, só PDF), `video_url`. Mensagens de assistente só com texto vazio são omitidas. Assistente só com `tool_calls` leva `content: null` (ou `""` com `compatibility.requireAssistantContent`, v2.5.0, `openai-chat.ts:532`). | `sdk openai-chat.ts:133-162`, `:414-430`, `:586-696` | não verificado em produção |
| Resposta | Só stream (linha Stream). | `sdk openai-chat.ts:174` | não verificado em produção |
| Uso | Lê `usage` no nível do chunk (ou em `choices[0].usage`): `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.{cached_tokens, cache_write_tokens}`, `completion_tokens_details.reasoning_tokens`; também `cached_tokens`, `prompt_cache_hit_tokens`, `cache_read_input_tokens`, `cache_created_input_tokens` e `reasoning_tokens` de topo. `usage.cost` (USD, número ≥ 0) é lido como custo cobrado pelo provedor. | `sdk openai-chat.ts:203-236`, `:918-930`; `packages/ai/src/protocols/shared.ts:53-84` | não verificado em produção |
| Stream | SSE só com `data:`; terminador `data: [DONE]`. **Exige `finish_reason`** em algum chunk: stream que termina sem ele falha com `OpenAI Chat stream ended without finish_reason` (desliga com `compatibility.requireFinishReason:false`). Campos desconhecidos em chunk, `choice`, `delta` e `usage` são tolerados. Valores de `finish_reason`: `stop`/`end`, `length`/`model_context_window_exceeded`, `content_filter`/`sensitive`, `tool_calls`/`function_call`; `error` e `network_error` viram falha; outro valor vira `unknown`. | `sdk openai-chat.ts:252-296`, `:874-907`, `:1266-1274`, `:1338-1342` | não verificado em produção |
| Ferramentas | Definição `{type:"function", function:{name, description, parameters, strict:false}}` (`strict` omitido para Moonshot, Together, Cloudflare AI Gateway e Nvidia). `type:"custom"` só com `capabilities.freeform`. `tool_choice`: `auto`, `none`, `required` ou `{type:"function", function:{name}}`, só quando há ferramentas. `tools: []` é enviado quando o histórico tem chamadas e não há ferramenta ativa. Chamadas paralelas: lidas por `index` em `delta.tool_calls[]`; `parallel_tool_calls` só é enviado se configurado. Resultado: `{role:"tool", tool_call_id, content}`; arquivos de um resultado seguem numa mensagem `user` depois. O id da chamada volta como veio, salvo modelos com `claude` no id (caracteres fora de `[a-zA-Z0-9_-]` viram `_`), família Mistral (9 alfanuméricos) e ids `openai/...` (40 caracteres). | `sdk openai-chat.ts:347-412`, `:569-573`, `:615-640`, `:698-707`, `:841-847`; `packages/ai/src/protocols/open-responses.ts:818-823` | não verificado em produção |
| Raciocínio | Envia `reasoning_effort` só com variante ou `settings.reasoningEffort` (seção "Raciocínio e variantes"). Lê raciocínio de `delta.reasoning_content`, `delta.reasoning`, `delta.reasoning_text`, `delta.reasoning_details` e `delta.reasoning_opaque`. Devolve nos turnos seguintes no mesmo campo em que veio (ou em `compatibility.reasoningField`); com `reasoningField` definido, `reasoning_details` e `reasoning_opaque` de turnos anteriores não são reenviados (v2.3.1, #64243). | `sdk openai-chat.ts:145-157`, `:252-265`, `:607-613`, `:804` | não verificado em produção |
| Erro | Corpo de erro HTTP classificado por status, códigos e texto (seção "Erros e retentativas"). Lê `retry-after-ms`, `retry-after` e `x-should-retry`. Erro depois do HTTP 200: chunk com `error:{message, code?}`; `code` numérico é tratado como status. | `sdk openai-chat.ts:278-284`, `:1064-1075`; `packages/ai/src/provider-error.ts:242-330`; `packages/ai/src/route/executor.ts:57-60` | não verificado em produção |

## Como o Thinker implementa hoje

Estado do `main` em `ee8669e6` (configuração detalhada já no `main`).

Superfície: Chat Completions (`packages/shared/src/agent-type.ts:91`). Plataforma `opencode` em `AGENT_PLATFORMS` (`agent-type.ts:37`), nome `OpenCode` (`:120`), categoria `coding` (`:140`), ícone (`:156`).

Sessão do chamador (lado entrada):
- `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:68-81`) lê, nesta ordem, `x-session-key`, ..., `x-opencode-session-id`, `x-opencode-session`, ..., `x-session-id`, `x-session-affinity` (`:22-37`), e a sessão-mãe de `x-opencode-parent-session-id` / `x-parent-session-id` (`:39-43`). Usado no proxy (`proxy.controller.ts:681`, `:1401`) e na gravação (`proxy-message-recorder.ts:302`).
- O detalhe de uma sessão mostra `user-agent`, `x-opencode-project` e `x-opencode-client` do último pedido (`packages/backend/src/analytics/services/sessions.service.ts:331-335`).
- `caller-classifier.ts` guarda o `User-Agent` cru mas não classifica `opencode/...` como cliente (`:106-140` só conhece SDKs OpenAI/Anthropic, `nod`, curl e afins) (G4).
- `opencode-free-caller.ts:11-41` reconhece o `User-Agent` `opencode/...` para repassar a identidade aos modelos gratuitos do provedor OpenCode (escopo de `api-opencode`).

Esforço de raciocínio: o proxy lê `reasoning_effort` do corpo e conhece `none`, `minimal`, `low`, `medium`, `high`, `xhigh` e `max` (`packages/backend/src/routing/proxy/param-policy.ts:103-125`, `:166-174`).

Lado saída (Thinker como cliente dos provedores OpenCode e OpenCode Go, não o harness): `provider-hooks.ts:48-68` envia os cabeçalhos de sessão do OpenCode 2; `provider-endpoints.ts:738-743` e `subscription-clients.ts:25-27` fixam `User-Agent: opencode/latest/2.4.3/cli` e `x-opencode-client: cli` (ADR 0009). A última tag é v2.4.6 (assunto de `api-opencode`, `sub-opencode` e `sub-opencode-go`).

Setup:
- `packages/frontend/src/components/OpenCodeSetup.tsx:64-91` (`getOpenCodeConfig`) gera `opencode.json` v2: `providers.thinker` com `package: 'aisdk:@ai-sdk/openai-compatible'`, `name: 'Thinker'`, `settings: { baseURL, apiKey }`, `models` com `auto` e os virtuais do harness, `model: 'thinker/auto'`. Guia simples: só `name: 'Thinker <nome>'`.
- Guia **Detalhada** (`detailedModel`, `OpenCodeSetup.tsx:31-55`, dados de `snippetModelDetails` em `packages/shared/src/setup-snippets.ts:37-57`): `limit.context`/`limit.output` quando conhecidos; `capabilities.tools`; `capabilities.input` `['text','image']` ou `['text']` mais `output: ['text']` quando se sabe de imagem; `capabilities.reasoning` `{supported:true, effort}` ou `{supported:false}` **só quando o Thinker conhece os níveis** (`efforts` definido). Sem `efforts`, o campo é omitido e voltam as variantes implícitas `low`/`medium`/`high` (G9). Nunca escreve `pdf` nem `temperature`.
- `docs/usuario/conectar-harnesses.md:62-85` documenta o mesmo snippet (só v2); `:396` cita a leitura automática do cabeçalho de sessão; `:423` lembra de listar cada virtual em `providers.thinker.models`.
- Autenticação do proxy aceita `x-api-key` e `Authorization: Bearer`.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/model-list-facts.ts`
- `packages/backend/src/analytics/services/sessions.service.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/database/migrations/1805200000000-AddRequestHarnessSessions.ts`
- `packages/frontend/src/components/OpenCodeSetup.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts`
- `docs/usuario/conectar-harnesses.md`

Arquivos que citam `opencode` como provedor (OpenCode/OpenCode Go, fora do escopo deste harness; ver `api-opencode`, `sub-opencode` e `sub-opencode-go`):

- `packages/backend/src/model-discovery/opencode-catalog.service.ts`
- `packages/backend/src/routing/oauth/opencode/opencode-oauth.service.ts`
- `packages/backend/src/routing/proxy/opencode-free-caller.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O OpenCode envia a sessão em `x-session-affinity`, `X-Session-Id`, `x-opencode-session` e `x-opencode-session-id` (+ `x-opencode-parent-session-id` em subagentes); o Thinker só lia `x-session-key`. | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) | resolvida (`harness-session.ts:22-43`) |
| G2 | oportunidade | O snippet só cobre o formato v2. O OpenCode 1 segue com releases (v1.19.6, 2026-11-17) e não entende `providers`/`package`/`settings`. Sugestão: alternar v1/v2 em `OpenCodeSetup.tsx` e nos docs, ou só uma nota com o formato v1 (`provider.thinker` com `npm: "@ai-sdk/openai-compatible"`, `options.baseURL`, `options.apiKey`). | frontend-dev | — | aberta |
| G3 | oportunidade | Dúvida resolvida pelo fonte: `aisdk:@ai-sdk/openai-compatible` é reescrito para `@opencode/ai/providers/openai-compatible` ao carregar (`aisdk-native.ts:131`, `:210-220`), e `settings.apiKey` literal sai como `Authorization: Bearer` (`route/auth.ts:139-150`; teste `model-resolver.test.ts:504-545`). Não há diferença na rede. Resta só alinhar o nome do pacote do snippet simples com os docs v2 (que só citam o nativo). | frontend-dev | — | aberta (só cosmética) |
| G4 | oportunidade | Parte resolvida: sessão-mãe lida (`harness-session.ts:39-43`) e `x-opencode-project`/`x-opencode-client` exibidos no detalhe da sessão (`sessions.service.ts:331-335`). Falta `caller-classifier.ts` reconhecer `User-Agent: opencode/<canal>/<versão>/<nome>` como cliente `opencode` com versão. | backend-dev | — | aberta |
| G5 | oportunidade | Desde a v2.2.3 o OpenCode tem o provedor Claude Agent (`claude-agent`), que roda o Claude Code local e aceita `settings.baseURL`/`settings.authToken`. Apontado para o Thinker, o tráfego chega em `/v1/messages` como Claude Code. | frontend-dev | [#478](https://github.com/patrickbrandao/thinker/issues/478) | documentada em `conectar-harnesses.md` (2026-11-12); teste ao vivo pendente |
| G6 | oportunidade | A técnica do Claude Agent (Agent SDK como backend de provedor) poderia virar um tipo de provedor no Thinker. Análise em [`claude-agent-provider-parecer.md`](../../referencia/opencode/claude-agent-provider-parecer.md). Aguarda decisão do mantenedor; sem issue. | providers | — | aberta |
| G7 | degradação | O snippet só manda `name` por modelo, então o OpenCode assume para `auto` e para cada virtual: janela 200.000 e saída 32.000 (compacta tarde se a rota real for menor), entrada `text`+`image` (PDF anexado nunca chega ao Thinker) e as variantes implícitas `low`/`medium`/`high`, que mandam `reasoning_effort` mesmo quando a rota não tem níveis (`config/plugin/provider.ts:124-137`). Sugestão: na configuração detalhada, escrever sempre `limit.context`/`limit.output` e `capabilities.reasoning` (`{supported:false}` quando não há níveis ou quando o Thinker não sabe; omitir traz de volta as implícitas), e `pdf` em `capabilities.input` quando a rota aceita. A premissa "o OpenCode não gera variantes para o pacote AI SDK" é falsa: os dois nomes de pacote geram as mesmas. Se `none` for declarado, os pedidos de título chegam com `reasoning_effort: "none"`. | frontend-dev | [#683](https://github.com/patrickbrandao/thinker/issues/683) | resolvida na guia **Detalhada** da aba Conexão (`getOpenCodeConfig` com `details` em `OpenCodeSetup.tsx`: `limit`, `capabilities.tools/input/output/reasoning`); `pdf` em `input` segue de fora; resíduo de níveis desconhecidos em G9 |
| G8 | oportunidade | O OpenCode lê `usage.cost` (USD) do chunk de uso como custo cobrado pelo provedor (`packages/ai/src/protocols/shared.ts:53-84`). O Thinker conhece o custo de cada pedido mas não o devolve nesse campo, então o OpenCode mostra custo zero para modelos do Thinker (como o OpenCode exibe esse custo não foi confirmado). Sugestão: avaliar incluir `usage.cost` no chunk final. Sem issue. | backend-dev | — | aberta |
| G9 | oportunidade | Resíduo da G7: na guia Detalhada, um modelo cujo conjunto de níveis o Thinker não conhece (`efforts` indefinido) fica sem `capabilities.reasoning`, e o OpenCode volta a criar `low`/`medium`/`high` com `reasoning_effort` (`config/plugin/provider.ts:124-137`). O dossiê recomendava `{supported:false}` também nesse caso. Thinker: `OpenCodeSetup.tsx:42-49`. Sugestão: escrever `{supported:false}` quando `efforts` for indefinido, ou aceitar o comportamento (o proxy já trata `reasoning_effort`, `param-policy.ts`). Escolha deliberada ("campo só quando o Thinker sabe"); sem issue. | frontend-dev | — | aberta |
| G10 | oportunidade | Desde a v2.5.0, `capabilities.temperature: false` faz o OpenCode não mandar `temperature` (#69016; `v2.5.0 packages/ai/src/route/client.ts:154-157`). A guia Detalhada não escreve o campo. Sugestão: escrever `temperature: false` quando o Thinker souber que a rota recusa temperatura. Baixo valor, pois o proxy já pode filtrar parâmetros; sem issue. | frontend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra a tag `v2.2.5` (cabeçalhos, affinity, retry, formato de config v2 e v1, docs v2) e o schema público. Aberta G1 (#318); G2-G4 registradas como oportunidade.
- 2026-11-06: revisão contra o `dev` `4db5933` (sem tag nova). Cabeçalhos inalterados; G1 resolvida; G4 resolvida em parte; site de docs migrado para v2; novo retry de rede de 1 h no `dev`; docs movidos para `services/site/`. Analisado o provedor Claude Agent: novas G5 (#478) e G6 (parecer em `docs/referencia/opencode/`).
- 2026-12-08: revisão contra a tag `v2.4.6`, comparada com a `v2.2.5`. Corrigido: `aisdk:@ai-sdk/openai-compatible` é reescrito para o pacote nativo (já era assim na v2.2.5). Novas seções de credencial, limites, capacidades e raciocínio/variantes; primeira versão de "Formato na rede" (só fonte, sem captura). G3 reduzida a cosmética; G4 atualizada; novas G7 (#683) e G8. Cabeçalhos de sessão inalterados.
- 2026-12-09: revisão contra a tag `v2.5.0` (diff completo de `packages/ai`, `packages/core` e `packages/schema` desde a `v2.4.6`). Cabeçalhos inalterados. Novos: `capabilities.temperature:false` remove `temperature`/`top_p`/`top_k`, `compatibility.requireAssistantContent`, `user_request_timeout` tratado como corpo grande, cliente Rust `opencode-native` (prévia, usa o mesmo servidor). G7 marcada com resíduo; novas G9 e G10 (oportunidade, sem issue).
