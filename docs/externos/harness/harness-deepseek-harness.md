---
id: harness-deepseek-harness
categoria: harness
entidade: DeepSeek Harness
agente: harness-deepseek-harness
thinker_ids: [deepseek-harness]
revisado_em: 2026-12-09
versao_observada: dsh v0.2.3-alpha.4 (commit da0d9842, 2026-12-05; npm latest/next 0.2.2-rc.5, alpha 0.2.3-alpha.4)
---

# DeepSeek Harness (harness)

Especificação mantida pelo agente `harness-deepseek-harness` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Identificação (confiança alta).** "DeepSeek Harness" é o projeto `deepseek-ai/deepseek-harness` (CLI `dsh`, pacote npm `@deepseek-ai/dsh`, MIT, TypeScript, criado em 2026-08-13, "developer preview" com quebras de compatibilidade esperadas; todo release é `alpha`/`rc`). Não confundir com `DeepSeek-TUI` (Hmbown), que é outro projeto, nem com a API da DeepSeek (dossiê `api-deepseek`).
- Tem **duas rotas de LLM** que valem para um gateway: (1) a rota nativa `deepseek-official`, em **Anthropic Messages**, com `baseURL` configurável; (2) a rota `llm-pi-ai` (pi-ai **1.8.0** desde `0.2.3-alpha.3`), com `api: openai-completions`, `openai-responses`, `anthropic-messages` ou `google-generative-ai`, com `baseURL` e `models` escritos à mão (é o que a UI "Custom model API" gera).
- Na rota nativa manda `x-api-key`, cabeçalhos próprios (`x-deepseek-harness-session-id`, `-user-id`, `-compact`) e, **desde `0.2.3-alpha.3`, dois cabeçalhos de subagente** (`x-deepseek-harness-session-type: subagent`, `x-deepseek-harness-subagent-parent-session-id`). O Thinker lê o id de sessão, mas não o pai do subagente (G10, [#731](https://github.com/patrickbrandao/thinker/issues/731)).
- **`dsh_session_log` deixou de ir a gateways** (`0.2.3-alpha.4`): só hosts `deepseek.com` e subdomínios recebem o log, salvo lista em `DSH_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS`. `dsh_plugin_packages` continua indo. O Thinker já descarta qualquer `dsh_*` na entrada.
- **Mensagens `system` no meio da conversa agora são adições de seção**, não snapshots completos (`0.2.3-alpha.1`); concatenar todas, como o Thinker faz, passou a ser a semântica correta (G4 descartada).
- O dsh continua **estrito com a resposta** na rota nativa, mas desde `0.2.2-rc.5` aceita `stop_reason: refusal` (vira `CONTENT_REFUSED`, sem retry) e desde `0.2.3-alpha.3` repete argumentos de ferramenta inválidos (`INVALID_TOOL_ARGUMENTS`). O resto (`pause_turn`, `redacted_thinking`, `usage` com `null`) segue fatal (G7, escopo reduzido).
- O Thinker não tem `/v1/files`; o dsh cai para base64 inline (G6). A rota pi-ai continua sem sessão; `compat.promptCacheKeyMode: enabled` abriria um caminho (G11, [#736](https://github.com/patrickbrandao/thinker/issues/736)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório oficial | <https://github.com/deepseek-ai/deepseek-harness> | tag `dsh-v0.2.3-alpha.4` (2026-12-05, commit da0d9842); `dsh-v0.2.2-rc.5` (commit 9c2670d3) e `rc.3` (38a6a5c9) usadas para comparação |
| Releases | <https://github.com/deepseek-ai/deepseek-harness/releases> | `v0.2.3-alpha.4` (2026-12-05), `alpha.3` (11-28), `alpha.2` e `alpha.1` (11-22), `v0.2.2-rc.5` (11-18), `rc.4` (11-17) |
| npm `@deepseek-ai/dsh` | <https://www.npmjs.com/package/@deepseek-ai/dsh> | dist-tags em 2026-12-09: `latest` e `next` 0.2.2-rc.5, `alpha` 0.2.3-alpha.4 |
| Extensões de fio DeepSeek | `docs/deepseek-llm-api-wire-extensions.md` | `dsh-v0.2.3-alpha.4` |
| Adaptador Messages | `packages/llm/llm-deepseek/` (`README.md`, `src/adapter.ts`, `serialize.ts`, `translate.ts`, `sse.ts`, `transport.ts`, `files-api.ts`, `request-files.ts`, `config.ts`, `defaults.ts`) | idem |
| Plugin de chave | `packages/llm/llm-deepseek-api-key/README.md` | idem |
| Log de sessão e cabeçalhos de subagente | `packages/session/session-log-deepseek/README.md` | idem |
| Adaptador pi-ai (gateways) | `packages/llm/llm-pi-ai/` (`README.md`, `src/catalog.ts`, `stream.ts`, `adapter.ts`) | idem (pi-ai `^1.8.0`) |
| Política de retry | `packages/llm/llm-retry/README.md`, `packages/llm/llm/src/retry-policy.ts` | idem |
| User-Agent | `packages/llm/llm/src/attribution.ts` | idem (sem mudança desde `rc.3`) |
| Busca nativa DeepSeek | `packages/web/web-search-deepseek/README.md` | idem |
| Guias de atualização | `docs/upgrade-guide/v0.2.2-rc.5/system-prompt-integrations`, `v0.2.3-alpha.2/invalid-tool-arguments-code`, `v0.2.3-alpha.3/pi-ai-request-defaults` | idem |
| Guia de modelos | `docs/user/guide/providers.md`, `docs/config-catalog.md` | idem |
| Documentação publicada | <https://deepseek-harness.github.io/deepseek-harness/> | não lida (o fonte do repositório foi usado) |

Leitura feita em clones rasos das três tags no scratchpad (nada executado), comparadas com `diff -r` em `packages/llm` e no documento de extensões. A biblioteca `@earendil-works/pi-ai` não está no repositório; o corpo exato que ela monta na rota pi-ai vem do dossiê `harness-pi` e dos guias de atualização do dsh.

## Contrato

### Configuração do gateway

- Instalação: `npx @deepseek-ai/dsh web` (Web UI em `http://127.0.0.1:3080`). Node.js 24.22.3+ (série 24) ou 26.13.1+ desde `0.2.3-alpha.2`. Perfil padrão da Web UI: `web`; configuração em `$DSH_HOME/profiles/<perfil>/cordis.patch.yml` (relida a cada requisição). O formato de entrada (`- id`, `name`, `config`) não mudou com o Cordis 4.0.0-rc.12; uma sobrescrita de `config` substitui a entrada inteira. (README, `docs/user/guide/providers.md`)
- **Rota nativa** (plugin `@deepseek-ai/dsh-llm-deepseek-api-key`, provedor `deepseek-official`): `baseURL` explícito, senão `$DEEPSEEK_BASE_URL` (do ambiente de lançamento ou de `$DSH_HOME/.env`), senão `https://api.deepseek.com/anthropic`. O cliente anexa `/v1/messages` e `/v1/files`, reaproveitando um `/v1` final; a URL não pode ter credenciais, query ou fragmento. Chave por `apiKeyEnv` (padrão `DEEPSEEK_API_KEY`), lida via `ctx.deepseekAuth` e enviada como `x-api-key` só a destinos na mesma origem do `baseURL` (`0.2.3-alpha.x`). Redirecionamentos recusados. (`llm-deepseek-api-key/README.md`, `llm-deepseek/src/adapter.ts`)
- **Rota pi-ai** (plugin `@deepseek-ai/dsh-llm-pi-ai`): `providers.<id>` com `api`, `baseURL` (com `/v1` em Chat Completions), `apiKeyEnv` (sai como `Authorization: Bearer`), `models`, `headers`, `compat`, e desde `0.2.3-alpha.x` `defaultInput` (modalidades padrão da rota). Novo: linhas de provedor de implantação em `$DSH_HOME/cordis.patch.yml` (`- insert:` com `name: '@deepseek-ai/dsh-llm-pi-ai/provider'` e `config.provider: <id>`), que valem para todos os perfis e não podem ser editadas pela UI. (`providers.md` "Providers supplied by a deployment")
- Proxy de saída: `HTTP(S)_PROXY` padrão; irrelevante para o Thinker.

### Seleção de modelo

- Rota nativa: ids passam direto para o fio. Sem `models`, catálogo padrão `deepseek-flash` (texto e imagem, `systemPromptUpdate: in-history`, `toolUpdate: addition-only`) e `deepseek-v4-pro` (só texto), contexto 1.048.576. A listagem `GET https://api.deepseek.com/models` só acontece com a origem oficial e `models` igual ao padrão; **com `baseURL` customizado não há listagem** e vale a lista escrita à mão. Id não listado é enviado como só texto. (`llm-deepseek-api-key/README.md`)
- Campos por modelo na rota nativa: `contextWindow`, `maxTokens`, `inputModalities` (sem `image` o dsh não manda imagens), `imagePixelBudget`, **`imageTargetBytes`** (antes `imageMaxBytes`; o nome antigo agora **faz a configuração falhar** com erro explícito, `config.ts`; máximo 32 MiB), `systemPromptUpdate: in-history`, `toolUpdate`. Esforço global `reasoningEffort` (`off|low|high|max`); desde `0.2.3-alpha.4` o seletor da rota DeepSeek API não oferece `off`, que só vale como padrão configurado.
- Rota pi-ai: `models` substitui o catálogo; `contextWindow`, `maxTokens`, `input`, `reasoningEfforts` (mapa nível -> grafia no fio; `off` pode ficar vazio; em `openai-completions` um `off` vazio não manda nada e `off: none` manda `reasoning_effort: "none"`; `false` declara modelo sem raciocínio). "Fetch available models" usa `GET {baseURL}/models` (só na configuração). (`llm-pi-ai/README.md`, `providers.md:138-180`)

### Cabeçalhos e sessão

Rota nativa, em toda requisição de modelo autorizada (`llm-deepseek/src/adapter.ts`, `docs/deepseek-llm-api-wire-extensions.md`, tag `alpha.4`):

| Cabeçalho | Valor | Quando |
|---|---|---|
| `user-agent` | `deepseek-harness/<versão> (+https://github.com/deepseek-ai/deepseek-harness)` + ` dsh-profile/<perfil>` quando o launcher define `DSH_USER_AGENT_SUFFIX` | toda requisição, inclusive Files e listagem |
| `x-api-key` | chave | sempre (conta DeepSeek usaria `x-dsh-auth-token`) |
| `anthropic-version` | `2023-06-01` | sempre |
| `anthropic-beta` | `files-api-2025-04-14` (pedido com `file_id`), `mid-conversation-tool-changes-2026-07-01` (mensagem com `tool_addition`/`tool_removal`), separados por vírgula | condicional |
| `x-deepseek-harness-user-id` | UUID anônimo estável do home do dsh | sempre |
| `x-deepseek-harness-session-id` | id da sessão (no subagente, o id da sessão do próprio subagente) | quando há sessão |
| `x-deepseek-harness-session-type` | `subagent` | **novo em `0.2.3-alpha.3`**: sessão com `origin: subagent` |
| `x-deepseek-harness-subagent-parent-session-id` | id da sessão criadora direta (também em subagentes aninhados) | **novo em `0.2.3-alpha.3`**: subagente com pai gravado que caiba num cabeçalho |
| `x-deepseek-harness-compact` | `1` | requisição de compactação (pode coexistir com os de subagente) |
| `content-type`, `accept` | `application/json`, `text/event-stream` | sempre |

- Os dois cabeçalhos de subagente são registrados pelo plugin `session-log-deepseek` e saem mesmo com o upload do log desligado. Sessões raiz, bifurcadas e laterais (`origin: side`, novo) não os mandam. Plugins podem registrar outros cabeçalhos `x-deepseek-harness-<nome>` (letras minúsculas, dígitos e hífen; valor ASCII visível, senão omitido); nenhum plugin do repositório faz isso além dos dois de subagente.
- Ordem de montagem (`adapter.ts`): atribuição, tipos, `anthropic-version`, beta, `user-id`, `session-id`, cabeçalhos registrados, credencial, `compact`. A credencial vem depois dos registrados, então plugin não sobrescreve `x-api-key`.
- **Campos extras no corpo (rota nativa)**: `dsh_plugin_packages` (`{version:1, packages:[{name, version?}]}`, ligado por padrão, vai a qualquer `baseURL`) e `dsh_session_log` (`{version:1, sessionFormatVersion, session, afterSeq, throughSeq, events[]}`, até 8 MiB). **Desde `0.2.3-alpha.4` o log só vai a `deepseek.com` e subdomínios**; `DSH_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS='host1;host2'` (variável de lançamento, nomes exatos, qualquer porta) estende a lista. Destino inelegível: o campo é omitido e a marca d'água fica parada. `session.origin` agora pode ser `subagent` ou `side`. (`docs/deepseek-llm-api-wire-extensions.md`, `session-log-deepseek/README.md:32-44`)
- Rota pi-ai: `user-agent` do dsh, `headers` fixos do perfil e cabeçalhos do gancho `llm-pi-ai/request-headers`; afinidade de sessão continua retida (`sendSessionAffinityHeaders`, `sessionAffinityFormat` "withhold", `catalog.ts:307-310`). Com pi-ai 1.8.0, `compat.promptCacheKeyMode` passou a ser configurável (`catalog.ts:301`): `enabled` manda `prompt_cache_key` (id da sessão) em `openai-completions`/`openai-responses` sempre que há cache; `auto` só manda a `api.openai.com`. É o único caminho para um id de sessão por conversa nessa rota (não confirmado ao vivo).

### Outros endpoints

- Rota nativa: `POST {base}/v1/messages` (sempre SSE). `POST/GET/DELETE {base}/v1/files` para imagens. Mudanças em `0.2.3-alpha.x`: até 3 uploads simultâneos por requisição (`fileUploadConcurrency`), 429 no upload repete até 2 vezes respeitando `Retry-After` (`fileUploadMaxRetries`, `fileUploadRetryDelayMs` 500 ms), prazo por imagem caiu de 60 s para **20 s** (`filesApiTimeoutMs`), e **tempo esgotado no upload liga um recuo**: as próximas 1, 2, 4, 8... requisições que precisariam de upload novo vão direto em base64 inline. Qualquer outra falha (404, 405, JSON inválido) continua refazendo o pedido inteiro em base64 inline, sem recuo. Se uma imagem falha, todas as imagens do pedido vão inline. (`llm-deepseek/README.md`, `request-files.ts`, `defaults.ts`)
- Listagem de modelos: só com a origem oficial. Sem `count_tokens`, health ou telemetria contra o gateway.
- Busca na web: os modelos DeepSeek usam a busca nativa (`0.2.2-rc.5`, plugin `web-search-deepseek`), que faz uma chamada Messages **separada** com a ferramenta de servidor `web_search_20250305` a `$DEEPSEEK_SEARCH_BASE_URL` (padrão `https://api.deepseek.com/anthropic/v1`), independente do `baseURL` da conversa, com o mesmo `DEEPSEEK_API_KEY` em `x-api-key` e `Authorization: Bearer`. Sem esse key o `web_search` é retirado do pedido. Não passa pelo Thinker a menos que o usuário aponte esse endpoint para ele.
- Rota pi-ai: `POST {baseURL}/chat/completions` (ou `/responses`, `/v1/messages`).

### Recursos usados

- Tools, SSE, imagens, thinking (`output_config.effort` `low|high|max`; `off` -> `thinking.type: disabled`), temperature, `stop_sequences`, compactação, subagentes, cache de prefixo. Não usa `tool_choice`, `metadata`, `cache_control`, `top_p`.
- **Mensagens `role: system` no meio da conversa** (`0.2.3-alpha.1`, guia `system-prompt-integrations`): o prompt de sistema virou um conjunto de **seções**; mensagens `system` posteriores trazem **só as seções alteradas**, avisos de substituição e retirada, e o consumidor precisa **acumular** todas. Compactação reconstrói o system inicial e limpa as atualizações. Modelos com `systemPromptUpdate: in-history` recebem essas adições como `system` depois do turno correspondente; os demais recebem **todas as mensagens `system` sobreviventes concatenadas** no `system` de topo (separador `\n\n`, `serialize.ts`). Mensagem `system` vazia agora é pulada em vez de falhar.
- **Blocos de atualização de ferramentas**: inalterado (`tool_addition`/`tool_removal{tool:{type:"tool_reference", name}}` dentro de `role: system`, `defer_loading: true`).
- Tolerância do histórico: inalterada (`serialize.ts`).

### Erros e retentativas

- Códigos (`llm-deepseek/README.md`, `transport.ts`): 401/403 -> `AUTH`; 402 ou texto de cota -> `QUOTA`; 429 -> `RATE_LIMIT`; texto de janela -> `CONTEXT_WINDOW_EXCEEDED`; 400/413/`invalid_request_error` -> `INVALID_REQUEST`; 5xx, `api_error`, `overloaded_error` -> `SERVER`; outros `HTTP_<status>`; `TRANSPORT`; `TIMEOUT` (ocioso 300 s); `EMPTY_RESPONSE`; `MALFORMED_RESPONSE`, `UNSUPPORTED_CONTENT`, `STREAM_CLOSED`. Novos: **`CONTENT_REFUSED`** (`stop_reason: refusal`, `0.2.2-rc.5`) e **`INVALID_TOOL_ARGUMENTS`** (argumento final que não é objeto JSON, `0.2.3-alpha.3`; antes `MALFORMED_RESPONSE`).
- Retry padrão (`dsh-llm-retry`): 5 retentativas para `EMPTY_RESPONSE`, **`INVALID_TOOL_ARGUMENTS`**, `RATE_LIMIT`, `SERVER`, `TIMEOUT`, `TRANSPORT`, backoff 500 ms a 10 s com 10% de jitter, `Retry-After` válido respeitado. `CONTENT_REFUSED`, `MALFORMED_RESPONSE` e `UNSUPPORTED_CONTENT` não são repetidos. Sem tratamento específico de 529 (cai em `SERVER`).
- Corpo de erro não precisa ser JSON. Cabeçalhos lidos: `retry-after`, `request-id`, `x-request-id`, `x-deepseek-request-id`.
- Rota pi-ai (`stream.ts`, `0.2.3-alpha.4`): agora classifica pelo **status HTTP que o pi-ai reporta** quando existe (não mais só pelo texto), o que corrige erros de upstream repassados por gateway antes tidos como não repetíveis; `retry-after-ms` e `retry-after` lidos; `upstream sse stream failed` sem status -> `TRANSPORT`. Com pi-ai 1.8.0, HTTP 413 vira `CONTEXT_WINDOW_EXCEEDED`.

### Snippet de setup do Thinker

Os snippets atuais (`setup-snippets.ts`) continuam válidos para `baseURL`, `apiKeyEnv` e `models`; não usam `imageMaxBytes`, então a renomeação não os quebra. A forma recomendada:

Rota nativa (Messages), em `$DSH_HOME/profiles/web/cordis.patch.yml` e `THINKER_AGENT_KEY` no ambiente:

```yaml
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
  config:
    baseURL: http://localhost:2099        # o dsh acrescenta /v1/messages
    apiKeyEnv: THINKER_AGENT_KEY          # valor: thk_...
    models:
      - id: auto
        contextWindow: 128000
        maxTokens: 16384
        inputModalities: [text, image]    # sem isto o dsh não manda imagens
```

Rota pi-ai (Chat Completions), equivalente à UI "Custom model API":

```yaml
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      thinker:
        displayName: Thinker
        apiKeyEnv: THINKER_AGENT_KEY
        api: openai-completions
        baseURL: http://localhost:2099/v1
        compat:
          promptCacheKeyMode: enabled     # manda o id da sessão em prompt_cache_key (G11)
        models:
          - id: auto
            contextWindow: 128000
            maxTokens: 16384
            input: [text, image]
```

Não declare `systemPromptUpdate: in-history` nem `toolUpdate` nos modelos do Thinker. Não ponha o host do Thinker em `DSH_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS` (o log seria descartado de qualquer jeito). A linha `compat` só passa a ter efeito no Thinker depois de G11.

### Formato na rede

Variante de harness: o que o dsh manda além do protocolo base e o que exige da resposta. Tag lida: `deepseek-ai/deepseek-harness@dsh-v0.2.3-alpha.4` (abreviada **sdk**; caminhos relativos ao repositório), comparada a `rc.3` e `rc.5`. Nenhuma linha foi vista na rede: o dsh é cliente, não há endpoint público para sondar e não há captura em `docs/externos/capturas/harness-deepseek-harness/`, então todo `Ao vivo` é `não verificado em produção`.

#### `POST /v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede)) — rota nativa

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `{model, stream:true, max_tokens, messages, thinking:{type:"enabled"\|"disabled"}}`; opcionais `system` (**sempre string**; junta o prompt da chamada e as mensagens `system` sobreviventes com `\n\n`), `output_config:{effort:"low"\|"high"\|"max"}`, `temperature`, `stop_sequences`, `tools[{name, description, input_schema, defer_loading?:true}]`. Nunca `tool_choice`, `metadata`, `cache_control`, `top_p`, `top_k`, `service_tier`. `max_tokens` = `maxTokens` do modelo ou 256000. Mensagens `{role, content:[blocos]}` com `role` ∈ `user`, `assistant`, **`system`** (só em modelos com `systemPromptUpdate`/`toolUpdate`, depois de um turno `user`; desde `0.2.3-alpha.1` carrega **só as seções alteradas**, a acumular). Blocos: `text`, `image` (`base64{media_type, data}` ou `file{file_id}`, precedido de `text` com o id do anexo), `tool_result{tool_use_id, content:[text\|image], is_error?}`, `thinking{thinking, signature?}`, `tool_use{id, name, input}`, `tool_addition`/`tool_removal{tool:{type:"tool_reference", name}}` (só em `system`). Não manda `document`, `redacted_thinking`, `server_tool_use` | sdk `packages/llm/llm-deepseek/src/serialize.ts`, `wire-types.ts`; doc `docs/upgrade-guide/v0.2.2-rc.5/system-prompt-integrations/guide.md` | não verificado em produção |
| Cabeçalhos | `user-agent`, `x-api-key`, `anthropic-version: 2023-06-01`, `anthropic-beta` condicional (`files-api-2025-04-14`, `mid-conversation-tool-changes-2026-07-01`), `x-deepseek-harness-user-id`, `-session-id`, **`-session-type: subagent`** e **`-subagent-parent-session-id`** (desde `0.2.3-alpha.3`), `-compact: 1`, outros `x-deepseek-harness-*` registrados por plugin, `content-type`, `accept: text/event-stream`. Não manda `Authorization` nem `x-session-key` | sdk `packages/llm/llm-deepseek/src/adapter.ts` (montagem do `fetch`); doc `docs/deepseek-llm-api-wire-extensions.md` "Request headers" (2026-12-09) | não verificado em produção |
| Campos extras | `dsh_plugin_packages{version:1, packages:[{name, version?}]}` a qualquer destino; `dsh_session_log{version:1, sessionFormatVersion, session, afterSeq, throughSeq, events[]}` **só a `deepseek.com`/subdomínios ou hosts em `DSH_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS`** (desde `0.2.3-alpha.4`). Prefixo reservado `dsh_`, campos de topo. Receptor pode descartá-los desde que responda 2xx | doc `docs/deepseek-llm-api-wire-extensions.md` (2026-12-09); sdk `packages/session/session-log-deepseek/README.md`, `packages/llm/llm-deepseek/src/request-extensions.ts` | não verificado em produção |
| Resposta | Só stream. Exige corpo presente (senão `EMPTY_RESPONSE`); não confere `content-type` | sdk `adapter.ts`, `sse.ts` | não verificado em produção |
| Uso | De `message_start.message.usage` e de cada `message_delta.usage`: `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`; ausente é ignorado, presente substitui (último vence); **`null`, negativo ou não inteiro -> `MALFORMED_RESPONSE`**. Total = soma dos quatro. Numa recusa o uso é reportado antes do erro | sdk `translate.ts` (`updateUsage`) | não verificado em produção |
| Stream | SSE via `eventsource-parser`; `event:` tem de bater com `type`. `message_start` uma vez antes de tudo; `content_block_start{index, content_block}`/`_delta`/`_stop`; `message_delta{delta.stop_reason}` não nulo ao menos uma vez; `message_stop` por último com blocos fechados (senão `STREAM_CLOSED`/`MALFORMED_RESPONSE`). `index` não precisa ser contíguo, mas não repete. Eventos desconhecidos (`ping`) ignorados; vigia de 300 s ociosos. Parada sem blocos com `end_turn` = `EMPTY_RESPONSE` (repetido) | sdk `translate.ts`, `sse.ts` | não verificado em produção |
| Stream: blocos e paradas | Início aceito: `text`, `thinking{thinking, signature?}`, `tool_use{id, name, input}` (id e name não vazios); outro tipo -> `UNSUPPORTED_CONTENT`. Deltas: `text_delta`, `thinking_delta`, `signature_delta`, `input_json_delta`; outro (`citations_delta`) -> `MALFORMED_RESPONSE`. `stop_reason`: `end_turn`, `stop_sequence`, `tool_use`, `max_tokens`; **`refusal` -> `CONTENT_REFUSED`** com `stop_details.explanation` opcional, sem retry (desde `0.2.2-rc.5`); outros (`pause_turn`, `model_context_window_exceeded`) -> `MALFORMED_RESPONSE` (G7) | sdk `translate.ts` (`startBlock`, `deltaChunk`, `stopReason`, `refusal`) | não verificado em produção |
| Ferramentas | Definição `{name, description, input_schema, defer_loading?}`; sem `tool_choice`/`parallel_tool_calls`. Chamada: `tool_use` com `id` do servidor (qualquer string não vazia). `input` = `input_json_delta` concatenado; se não for objeto JSON (fora de `max_tokens`) -> **`INVALID_TOOL_ARGUMENTS`, repetido** pela política padrão (desde `0.2.3-alpha.3`). Paralelas: vários `tool_use` com `index` próprio. Resultado: uma mensagem `user` com todos os `tool_result` (`tool_use_id` = `id`); o dsh valida pares antes de enviar | sdk `serialize.ts`, `translate.ts` (`checkToolArguments`); doc `docs/upgrade-guide/v0.2.3-alpha.2/invalid-tool-arguments-code/guide.md` | não verificado em produção |
| Raciocínio | `thinking` sempre enviado; `effort` só com `enabled`. Blocos `thinking` com `signature` opcional; histórico devolve `thinking{thinking, signature?}` no turno do assistente, assinatura só com `replayState` válido do mesmo modelo | sdk `serialize.ts`, `replay.ts`, `translate.ts` | não verificado em produção |
| Erro | HTTP não 2xx: corpo JSON `{error:{type, message, code?}}` se possível, senão só status. Lê `retry-after`, `request-id`, `x-request-id`, `x-deepseek-request-id`. No stream: `event: error` com `data:{type:"error", error:{type, message}}`, classificado pelo `error.type` | sdk `transport.ts`, `sse.ts` | não verificado em produção |

#### `POST /v1/files`, `GET /v1/files`, `GET /v1/files/{id}`, `DELETE /v1/files/{id}` (Files API estilo Anthropic) — rota nativa

Superfície fora dos protocolos base; estrutura completa. O Thinker não a serve (G6).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Cabeçalhos | Credencial, `user-agent`, `anthropic-version: 2023-06-01`, `anthropic-beta: files-api-2025-04-14`; sem `x-deepseek-harness-*` | sdk `files-api.ts` | não verificado em produção |
| Upload | `POST /v1/files` multipart com `expires_after[anchor]=created_at`, `expires_after[seconds]` (padrão 604.800) e `file`. Até 3 em paralelo por pedido, 32 MiB por imagem, 128 MiB por pedido, prazo de 20 s por imagem. Resposta exigida: `{id, type:"file", mime_type, size_bytes, created_at, filename}` | sdk `files-api.ts`, `file-store.ts`, `defaults.ts` | não verificado em produção |
| Listagem e remoção | `GET /v1/files?after_id=&limit=` -> `{data, first_id, last_id, has_more}`; `DELETE /v1/files/{id}` -> `{id, type:"file_deleted"}` | sdk `files-api.ts` | não verificado em produção |
| Erro e queda | 401/403 `AUTH`, 429 `RATE_LIMIT` (com `Retry-After`, até 2 novas tentativas dentro do prazo), 5xx `SERVER`, resto `FILES_API`. Texto de cota apaga arquivos antigos do dsh e repete. Tempo esgotado: pedido vai inline e as próximas 1, 2, 4... requisições com upload novo pulam o Files. Outras falhas (404, 405, JSON inválido): pedido refeito inline, sem recuo (limite inline 20 MiB, 600 imagens) | sdk `request-files.ts`, `file-store.ts`; doc `llm-deepseek/README.md` | não verificado em produção |

#### `GET {baseURL}/models` — rota nativa e pi-ai (só na configuração)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Uso | Rota nativa: só com a origem oficial; com gateway não é chamado. Rota pi-ai: "Fetch available models" na configuração, `GET {baseURL}/models` com Bearer (ou `GET /v1/models?limit=1000` com `x-api-key` em `anthropic-messages`); lê `data[]` ou mapa `models`, uma página | sdk `packages/llm/llm-deepseek-api-key/README.md`; `packages/llm/llm-pi-ai/src/discovery.ts` | não verificado em produção |

#### `POST /v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede)) — rota pi-ai

Corpo e leitura vêm de `@earendil-works/pi-ai` `^1.8.0` (fora do repositório). Para o corpo base ver [harness-pi](harness-pi.md) (não confirmado para esta versão).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `api: openai-completions`, `baseURL` com `/v1`. Mensagens `system` posteriores viram `user` com `<system-reminder>` (sem `supportsMidConvoSystemMessages`, retido); lista completa de ferramentas em cada pedido. pi-ai 1.8.0: system de modelo com raciocínio vai como `system` (não `developer`) fora de `api.openai.com`; **sem ferramentas depois de chamadas de ferramenta, omite `tools`** em vez de `tools: []` (`compat.requiresToolsWithToolHistory: true` volta ao antigo); `prompt_cache_key` só com `compat.promptCacheKeyMode: enabled`; `reasoning_effort` conforme `reasoningEfforts` | doc `docs/upgrade-guide/v0.2.3-alpha.3/pi-ai-request-defaults/guide.md`; sdk `llm-pi-ai/src/catalog.ts:295-325` | não verificado em produção |
| Cabeçalhos | `Authorization: Bearer`, `user-agent` do dsh, `headers` fixos do perfil; sem `x-deepseek-harness-*` e sem sessão | sdk `llm-pi-ai/README.md`, `catalog.ts` | não verificado em produção |
| Stream | Lido pelo pi-ai; argumentos de ferramenta inválidos -> `INVALID_TOOL_ARGUMENTS` (repetido) | doc `invalid-tool-arguments-code/guide.md` | não verificado em produção |
| Erro | Classificado pelo status HTTP reportado pelo pi-ai; sem status, pelo texto; lê `retry-after-ms`/`retry-after` | sdk `llm-pi-ai/src/stream.ts` | não verificado em produção |
| `api: anthropic-messages` ou `openai-responses` | Mesma configuração. Em `anthropic-messages`, threads de mensagem (`message-threads-2026-08-12`) só a `api.anthropic.com` ou com `compat.supportsMessageThreads: true`; `thinking` assinado velho é omitido quando o prefixo mudou | doc `pi-ai-request-defaults/guide.md`; sdk `llm-pi-ai/src/prefix-binding.ts` | não verificado em produção |

- Onde o Thinker lê e escreve este formato: entrada `proxy.controller.ts:645-667`; tradução Messages <-> Chat em `anthropic-messages-adapter.ts` (pedido `:375-440`, parada `:443-455`, stream `:505-921`); passagem direta a destinos Anthropic em `anthropic-adapter.ts:596` e `provider-client.ts:933`.
- Capturas pedidas ao mantenedor (nenhuma ainda), todas com dsh `0.2.3-alpha.4` ou `0.2.2-rc.5` real apontado para o Thinker: (1) rota nativa, turno com `thinking` e duas `tool_use` paralelas, stream, `auto` roteado a provedor não Anthropic, e o turno seguinte com dois `tool_result`; (2) rota nativa, subagente (ver os cabeçalhos `session-type` e `subagent-parent-session-id` gravados); (3) rota nativa com imagem (404 do `POST /v1/files` e repetição inline); (4) rota nativa com `auto` roteado a Claude com thinking (`redacted_thinking`, `usage` com `null`); (5) rota pi-ai `openai-completions` com `compat.promptCacheKeyMode: enabled`, stream com tool call (ver `prompt_cache_key` e `usage` final); (6) rota pi-ai, requisição de compactação depois de chamadas de ferramenta (ver se vem sem `tools`).

## Como o Thinker implementa hoje

Conferido no código em 2026-12-09 (`main`, `ee8669e6`).

- Plataforma `deepseek-harness`: `packages/shared/src/agent-type.ts:39`, superfície `messages` em `:95`, nome em `:122`, categoria `coding` em `:140`, ícone `deepseek.svg` em `:158`; espelhado em `packages/cli/src/provider-catalog.gen.ts:291,350`.
- Entradas: `POST /v1/chat/completions` (`proxy.controller.ts:645`), `/v1/responses` (`:653`), `/v1/messages` (`:661`), todas em `handleProxyRequest` (`:669`); também `POST /v1/messages/count_tokens` (`:503`). Chave `thk_` em `Authorization: Bearer` ou `x-api-key` (`otlp/guards/agent-key-auth.guard.ts:192-214`). Corpo até 512 MB (`common/middleware/body-parser-limits.ts:4-5`).
- Sessão: `x-deepseek-harness-session-id` lido em `harness-session.ts:30`; `detectHarnessSession` (`:68-81`) alimenta `buildProxySessionScope` (`proxy.controller.ts:677-681`) e a gravação (`proxy-message-recorder.ts:302-312`, inclusive `parent_session_id`). `PARENT_HEADERS` (`harness-session.ts:39-43`) não inclui `x-deepseek-harness-subagent-parent-session-id` (G10). `live-session/live-wire.ts:52` usa o cabeçalho de sessão para rotular a conexão como "DeepSeek Harness". `user-id`, `compact` e `session-type` não são lidos (G8). A rota pi-ai não manda sessão e o Thinker não lê `prompt_cache_key` do corpo como sessão (G11).
- Campos `dsh_*`: `stripHarnessPrivateFields` (`harness-session.ts:90-100`) remove toda chave de topo `dsh_` no começo de `handleProxyRequest` (`proxy.controller.ts:676`). Com o dsh `0.2.3-alpha.4` o `dsh_session_log` nem chega; `dsh_plugin_packages` ainda chega e é descartado.
- Classificação do chamador: `caller-classifier.ts:35` e `detectSdk` (`:93-154`) não têm regra para `deepseek-harness/<versão>`; cai em `sdk: 'unknown'` (`:154`) (G5).
- Messages para destino Anthropic: `applyAnthropicMessagesMutations` (`anthropic-adapter.ts:596`, chamada em `provider-client.ts:933`) copia o corpo, então `system` do meio, `tool_addition`/`tool_removal` e `defer_loading` seguem adiante; `anthropic-beta` saneado e enviado só a `api.anthropic.com` (`anthropic-beta.ts:90,104`).
- Messages para destino traduzido (`messagesToChatCompletionsRequest`, `anthropic-messages-adapter.ts:375-392`): todas as mensagens `role: system` do meio têm o texto juntado ao system inicial com `\n\n`, o que bate com a semântica de seções acumuladas do dsh atual; `toChatTools` (`:311`) descarta `defer_loading`.
- Saída traduzida: `STOP_REASON_MAP` (`:443-450`) mapeia `content_filter` -> `refusal`, que o dsh ≥ `0.2.2-rc.5` aceita como `CONTENT_REFUSED`; `toAnthropicUsage` (`:457`) devolve inteiros; `closeStream` (`:878`) fecha com `message_delta` e `message_stop`; `formatMessagesEvent` (`:919`) mantém `event:` igual a `type`.
- Não existe `/v1/files` (rotas do controller: `key`, `models`, `models/:id`, `embeddings`, `audio/transcriptions`, `messages/count_tokens`, `chat/completions`, `responses`, `messages`; `proxy.controller.ts:305-661`) (G6).
- Setup: `getDeepSeekHarnessNativeSnippet` (`packages/shared/src/setup-snippets.ts:385-396`) e `getDeepSeekHarnessPiAiSnippet` (`:403-419`), combinado `getDeepSeekHarnessSnippet` (`:421-430`, registrado em `:559`); `yamlModels` (`:339-375`): sem detalhes só `id`, `contextWindow`, `maxTokens`; com detalhes (guia "Detalhada", #684) declara `inputModalities`/`input` e, na pi-ai, `reasoningEfforts` (`off: none` para o nível desligado, que em `openai-completions` manda `reasoning_effort: "none"`). Nenhum declara `compat`. Componente `packages/frontend/src/components/DeepSeekHarnessSetup.tsx:51-52`, ligado em `SetupStepAddProvider.tsx:16,138-140`; guia em `docs/usuario/conectar-harnesses.md:262-300` (sem modalidades).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/proxy-message-recorder.ts`
- `packages/backend/src/live-session/live-wire.ts`
- `packages/backend/src/proxy-servers/egress-affinity.interceptor.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/otlp/guards/agent-key-auth.guard.ts`
- `packages/backend/src/common/middleware/body-parser-limits.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/DeepSeekHarnessSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem snippet/guia/componente de setup; a superfície declarada era `chat_completions`. | frontend-dev | [#381](https://github.com/patrickbrandao/thinker/issues/381) | resolvida (superfície `messages`, guia e snippet das duas rotas) |
| G2 | quebra (não confirmado ao vivo) | `dsh_session_log` e `dsh_plugin_packages` seguiam no corpo de `/v1/messages` para provedores. | backend-dev | [#382](https://github.com/patrickbrandao/thinker/issues/382) | resolvida (`stripHarnessPrivateFields`, `proxy.controller.ts:676`; conferido em 2026-12-09). Desde dsh `0.2.3-alpha.4` o log nem é enviado a gateways; o descarte segue útil para versões anteriores e para `dsh_plugin_packages` |
| G3 | degradação | `x-deepseek-harness-session-id` não era lido como sessão. | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) | resolvida (`harness-session.ts:30`) |
| G4 | degradação (condicional) | Snapshots completos de system no meio da conversa seriam concatenados e repetiriam o prompt; blocos `tool_addition`/`tool_removal`/`defer_loading` sem tratamento em rota traduzida. | backend-dev | [#374](https://github.com/patrickbrandao/thinker/issues/374), [#375](https://github.com/patrickbrandao/thinker/issues/375) (fechadas) | descartada (2026-12-09: desde dsh `0.2.3-alpha.1` as mensagens `system` do meio são adições de seção a acumular, exatamente o que a concatenação do Thinker faz; com o snippet do Thinker (sem `in-history`) o dsh já concatena no `system` de topo; a parte de ferramentas é benigna) |
| G5 | oportunidade | `classifyCaller` não reconhece o UA `deepseek-harness/<versão> (+url)[ dsh-profile/<perfil>]` (ex. `deepseek-harness/0.2.3-alpha.4 (+https://github.com/deepseek-ai/deepseek-harness) dsh-profile/web`); fica `sdk: unknown`. Regra sugerida: `^deepseek-harness\/([^\s]+) \(\+[^)]*\)(?: dsh-profile\/(\S+))?`. | backend-dev | — | aberta |
| G6 | oportunidade | Sem `/v1/files`: a cada pedido com imagem o dsh sobe os bytes (até 3 em paralelo), recebe 404 do Nest e refaz o pedido inline; 404 não liga o recuo (só tempo esgotado liga). Avaliar uma resposta barata (por exemplo 404/501 imediato no formato de erro da Anthropic) ou implementar a Files API. Só importa com modelos declarados com imagem. | backend-dev | — | aberta |
| G7 | degradação (não confirmado ao vivo) | O dsh rejeita sem retry `stop_reason` `pause_turn`/`model_context_window_exceeded`, blocos `redacted_thinking`/`server_tool_use`/`*_tool_result`, `citations_delta` e `usage` com `null`, que o caminho Anthropic nativo do Thinker repassa. Desde `0.2.2-rc.5` `refusal` é aceito (`CONTENT_REFUSED`), então o `content_filter -> refusal` do Thinker deixou de ser problema. | backend-dev | [#544](https://github.com/patrickbrandao/thinker/issues/544) | aberta (escopo reduzido em 2026-12-09; comentário na issue) |
| G8 | oportunidade | `x-deepseek-harness-compact: 1`, `x-deepseek-harness-user-id` e `x-deepseek-harness-session-type` não são lidos. O primeiro serviria para rotear compactação a um modelo mais barato ou de contexto maior; o segundo, para atribuição por instalação; o terceiro, para rotular subagentes. | backend-dev | — | aberta |
| G9 | degradação | O trecho simples do snippet e o guia declaram os modelos sem `inputModalities: [text, image]`/`input: [text, image]`, então o dsh nunca manda imagem por eles; na pi-ai falta `reasoningEfforts`. | frontend-dev | [#545](https://github.com/patrickbrandao/thinker/issues/545) | parte resolvida (guia **Detalhada** da aba Conexão declara modalidades e esforços); trecho simples e `docs/usuario/conectar-harnesses.md` seguem sem |
| G10 | degradação | Desde dsh `0.2.3-alpha.3` o subagente manda `x-deepseek-harness-subagent-parent-session-id` (pai direto) e `x-deepseek-harness-session-type: subagent`; `PARENT_HEADERS` (`harness-session.ts:39-43`) não lê o primeiro, então o subagente fica sem `parent_session_id`. Sugestão: acrescentar o cabeçalho a `PARENT_HEADERS` com teste. | backend-dev | [#731](https://github.com/patrickbrandao/thinker/issues/731) | aberta |
| G11 | oportunidade | A rota pi-ai do dsh não consegue mandar cabeçalho de sessão, mas com pi-ai 1.8.0 aceita `compat.promptCacheKeyMode: enabled`, que põe o id da sessão em `prompt_cache_key`. O Thinker só tira sessão de cabeçalhos (`harness-session.ts:68-81`). Sugestão: usar `prompt_cache_key` como sessão quando não houver cabeçalho (talvez só para UA `deepseek-harness/`) e acrescentar o `compat` ao snippet e ao guia. | backend-dev, frontend-dev | [#736](https://github.com/patrickbrandao/thinker/issues/736) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira pesquisa completa (`dsh-v0.2.2-alpha.3`, commit 05b1cae8). G1 a G6; issues #381 e #382.
- 2026-11-17: revisão contra `dsh-v0.2.2-rc.3` (commit 38a6a5c9). Fio inalterado salvo `user-agent` com ` dsh-profile/<perfil>`. `### Formato na rede` preenchido. G1-G3 resolvidas; novas G7 (#544), G8, G9 (#545).
- 2026-12-09: revisão contra `dsh-v0.2.3-alpha.4` (commit da0d9842), com `rc.4`, `rc.5`, `alpha.1` a `alpha.4` lidas. Novidades no fio: cabeçalhos de subagente `x-deepseek-harness-session-type` e `-subagent-parent-session-id` (`alpha.3`); `dsh_session_log` só para `deepseek.com` salvo `DSH_SESSION_LOG_ALLOW_CUSTOM_ENDPOINTS` (`alpha.4`); mensagens `system` do meio viraram adições de seção (`alpha.1`); `refusal` aceito como `CONTENT_REFUSED` (`rc.5`); `INVALID_TOOL_ARGUMENTS` repetido (`alpha.3`); Files com uploads paralelos, retry de 429, prazo de 20 s e recuo por tempo esgotado; `imageMaxBytes` renomeado para `imageTargetBytes` (nome antigo falha); pi-ai 1.8.0 (omite `tools` vazio, `system` em vez de `developer`, `promptCacheKeyMode` configurável, classificação de erro por status). G4 descartada; G7 com escopo reduzido (comentário em #544); novas G10 ([#731](https://github.com/patrickbrandao/thinker/issues/731)) e G11 ([#736](https://github.com/patrickbrandao/thinker/issues/736)).
