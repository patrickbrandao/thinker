---
id: harness-openai-sdk
categoria: harness
entidade: OpenAI SDK
agente: harness-openai-sdk
thinker_ids: [openai-sdk]
revisado_em: 2026-12-09
versao_observada: openai-node v7.71.0 (commit 25a69e7) + openai-python v3.66.0 (commit bad7d98)
---

# OpenAI SDK (harness)

Especificação mantida pelo agente `harness-openai-sdk` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Identificação: "OpenAI SDK" é o conjunto das bibliotecas oficiais `openai` (npm, `openai/openai-node`, v7.71.0 de 2026-12-05) e `openai` (PyPI, `openai/openai-python`, v3.66.0 de 2026-12-07), geradas pela Stainless. Confiança alta.
- Desde 2026-11-03: 22 releases no JS e 25 no Python, quase todas de tipos de API (Agents, Admin, Live, imagens). **Transporte inalterado**: mesmos cabeçalhos, mesma política de retry, mesmo timeout. Nenhum cabeçalho de sessão novo.
- Mudanças que afetam o gateway: `usage.input_tokens_details.cache_write_tokens` (+ `cache_write_tokens_details.ttl_12h_tokens`) em Responses e `prompt_tokens_details.cache_write_tokens` em Chat; TTL de cache `12h` em `prompt_cache_options`/`prompt_cache_breakpoint`; `input_transformations` na resposta (itens de raciocínio descartados); novo modo opcional de stream `events` (o padrão `legacy` continua lançando erro em `event: error` ou `data.error`); a URL do WebSocket de Responses agora segue a `baseURL` também no Python.
- A rota `/v1/responses` do Thinker descarta `prompt_cache_retention`, `prompt_cache_options` e `prompt_cache_breakpoint` (G9, #718).
- `GET /v1/models/{id}` passou a existir (G6 resolvida). Seguem abertas G5 (rotas extras de Responses), G7 (guia) e G8 (WebSocket, agora com URL e protocolo confirmados).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| openai-node | <https://github.com/openai/openai-node> | tag `v7.71.0` (2026-12-05, commit 25a69e7) |
| openai-python | <https://github.com/openai/openai-python> | tag `v3.66.0` (2026-12-07, commit bad7d98) |

Os dois repositórios publicam várias versões por semana. Mudanças de API vêm no CHANGELOG como `feat(api)`; mudanças de transporte (cabeçalhos, retry, SSE) são raras e foram conferidas por diff de `src/client.ts`, `src/core/streaming.ts` (JS) e `_base_client.py`, `_streaming.py` (Python) entre as tags.

## Contrato

### Configuração do gateway

- URL base: `baseURL` (JS) / `base_url` (Python), ou `OPENAI_BASE_URL`; padrão `https://api.openai.com/v1`. O SDK concatena o caminho do recurso, então a URL do Thinker **precisa terminar em `/v1`** (`http://host:2099/v1`). (sdk openai-node@v7.71.0 `src/client.ts`; openai-python@v3.66.0 `lib/_client_auth.py`)
- Chave: `apiKey` / `api_key` ou `OPENAI_API_KEY`, enviada como `Authorization: Bearer <chave>`. Sem chave o construtor falha com "Missing credentials"; para o Thinker use a chave `thk_`.
- Outras variáveis: `OPENAI_ORG_ID`, `OPENAI_PROJECT_ID` (viram `OpenAI-Organization` / `OpenAI-Project`), `OPENAI_LOG`, `OPENAI_ADMIN_KEY`, `OPENAI_WEBHOOK_SECRET`.
- Cabeçalhos extras: `defaultHeaders` / `default_headers`, ou `OPENAI_CUSTOM_HEADERS` (uma linha `Nome: valor` por cabeçalho). Por aqui o usuário configura `x-session-key` sem mudar código.
- Timeout padrão 10 minutos (JS 600000 ms; Python 600 s, connect 5 s); `maxRetries` padrão 2. Inalterado em v7.71.0 / v3.66.0.
- Sem efeito no gateway: `provider`/workload identity, mTLS, `dataResidency` (agora com Austrália, Índia e Japão, v7.51.0), Admin API, Agents beta.

### Seleção de modelo

- O SDK não tem lista de modelos embutida que restrinja o envio: `model` é string livre (os tipos listam ids como `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6-rosalind`, mas aceitam qualquer string). `auto` e os virtuais funcionam.
- `models.list()` chama `GET /models` e espera `{ object: "list", data: [{ id, object: "model", created, owned_by }] }`; `models.retrieve(id)` chama `GET /models/{id}`; `models.delete(id)` `DELETE /models/{id}`.

### Cabeçalhos e sessão

Enviados em toda requisição HTTP (sdk openai-node@v7.71.0 `src/client.ts`; openai-python@v3.66.0 `_base_client.py`), sem mudança desde v7.49.0 / v3.44.0:

| Cabeçalho | Valor | Quando |
|---|---|---|
| `User-Agent` | `OpenAI/JS 7.71.0` ou `OpenAI/Python 3.66.0`; o nome vem da classe: `AsyncOpenAI/Python ...`, `AzureOpenAI/...` | sempre (no navegador o JS não envia) |
| `Authorization` | `Bearer <chave>` | sempre |
| `X-Stainless-Lang` | `js` / `python` | sempre |
| `X-Stainless-Package-Version` | versão do pacote | sempre |
| `X-Stainless-OS`, `X-Stainless-Arch` | SO e arquitetura | sempre |
| `X-Stainless-Runtime`, `X-Stainless-Runtime-Version` | `node`/`deno`/`edge`/`browser:*`; `CPython` etc. | sempre |
| `X-Stainless-Retry-Count` | tentativas já feitas (0 na primeira) | sempre |
| `X-Stainless-Timeout` (JS, segundos) / `x-stainless-read-timeout` (Python) | timeout efetivo | quando definido |
| `X-Stainless-Helper-Method` | ex.: `stream` | nos helpers de stream (JS) |
| `X-Stainless-Async` | `false` ou `async:<lib>` | só Python |
| `OpenAI-Organization`, `OpenAI-Project` | de `organization`/`project` ou env | só se configurados |

- **Não há cabeçalho de sessão**, de sessão-mãe nem de subagente. Indícios de conversa só no **corpo**: `prompt_cache_key`, `safety_identifier`, `user` (obsoleto), `previous_response_id`, `conversation`.
- `X-Stainless-Retry-Count > 0` identifica retentativas do cliente.
- Python v3.59.0 passou a redigir cabeçalhos de credencial nos objetos de erro (só local, sem efeito na rede).

### Outros endpoints

| Chamada do SDK | Rota | Observação |
|---|---|---|
| `chat.completions.create/stream/parse` | `POST /chat/completions` | servida |
| `responses.create/stream/parse` | `POST /responses` | servida |
| `models.list` / `models.retrieve` | `GET /models`, `GET /models/{id}` | servidas |
| `models.delete` | `DELETE /models/{id}` | 404 (fora do escopo) |
| `embeddings.create` | `POST /embeddings` | servida (passthrough). JS pede `encoding_format: "base64"` por padrão e decodifica |
| `audio.transcriptions.create` | `POST /audio/transcriptions` | servida (passthrough multipart) |
| `responses.retrieve/delete/cancel` | `GET`/`DELETE /responses/{id}`, `POST /responses/{id}/cancel` | 404 (G5) |
| `responses.inputItems.list` | `GET /responses/{id}/input_items` | 404 (G5) |
| `responses.inputTokens.count` | `POST /responses/input_tokens` | 404 (G5) |
| `responses.compact` | `POST /responses/compact` | 404 (G5); aceita `prompt_cache_options` desde v7.65.0 |
| `chat.completions.retrieve/list/update/delete` | `/chat/completions/{id}` | 404; exige `store: true` |
| Responses WebSocket (`responses.ws`, JS; equivalente no Python) | `GET` com upgrade em `ws(s)://<baseURL>/responses` | sem rota (G8) |
| `images`, `moderations`, `files`, `batches`, `realtime`, `fine_tuning`, `vector_stores`, `evals` (obsoleto desde v7.66.0), `containers`, `conversations`, `admin`, `beta.agents` | rotas próprias | fora do escopo do gateway; 404 |

O SDK não chama health nem telemetria. Um 404 vira `NotFoundError` sem retentativa.

### Recursos usados

- **Chat Completions**: `stream_options.include_usage`, `tools`/`tool_choice`, `parallel_tool_calls`, `response_format` (`json_schema` com `strict`), `reasoning_effort`, `verbosity`, `max_completion_tokens`, `prompt_cache_key`, `prompt_cache_retention` (`in_memory`|`24h`), `prompt_cache_options` e `prompt_cache_breakpoint` por parte de conteúdo, `safety_identifier`, `service_tier`, `store`, `logprobs`, `n`, `modalities`/`audio`.
- **Responses**: `instructions`, `input` (itens `message`, `reasoning`, `function_call`, `function_call_output`, `custom_tool_call`, `compaction`, `item_reference`), `reasoning.{effort,summary}`, `text.{format,verbosity}`, `include`, `previous_response_id`, `conversation`, `store`, `truncation`, `context_management`, ferramentas hospedadas, `prompt_cache_key`, `prompt_cache_retention`, `prompt_cache_options` `{mode: implicit|explicit, ttl: 30m|12h}`, `prompt_cache_breakpoint` `{mode: explicit, ttl?}` em `input_text`/`input_image`/`input_file`, `background` (janelas de 2 h e 8 h desde v7.58.0), `max_tool_calls`.
- `toResponseInputItems()` (JS) normaliza `response.output` para reenvio; o gateway deve devolver os itens de `output` completos, estáveis e na ordem.
- Helpers: `chat.completions.parse`/`responses.parse` (Zod/Pydantic) enviam `json_schema` e validam localmente; `runTools` e o tool runner de Responses fazem o laço de ferramentas no cliente.

### Erros e retentativas

Idêntico nos dois SDKs e inalterado desde a revisão anterior:

- Retenta **2 vezes**: conexão/timeout, `408`, `409`, `429` e `>=500`. Os demais `4xx` não.
- `x-should-retry: true|false` tem precedência sobre o status.
- Espera: `retry-after-ms`, depois `retry-after` (segundos ou data HTTP); fora da faixa (JS 60 s, Python 120 s), backoff exponencial 0,5 s a 8 s com jitter.
- Timeout de 10 minutos por requisição; no Node, `headersTimeout`/`bodyTimeout` de 5 minutos do undici podem estourar antes em stream sem bytes.
- Corpo de erro `{ "error": { "message", "type", "param", "code" } }`.
- 429 de limite por minuto e de cota são tratados igual (2 retentativas e `RateLimitError`).

### Snippet de setup do Thinker

- Dashboard: correto. `framework-snippets.ts` gera Python/TypeScript, Responses por padrão com `store=False`, Chat como alternativa, e comenta `default_headers={"x-session-key": ...}`.
- Guia `docs/usuario/conectar-harnesses.md:401-411`: ainda só Python com `chat.completions`, sem TypeScript, sem Responses e sem `OPENAI_BASE_URL`/`OPENAI_API_KEY` (G7). A seção de sessão (`:454`) já cita `default_headers`/`defaultHeaders` e `OPENAI_CUSTOM_HEADERS`.
- Alternativa sem código: `OPENAI_BASE_URL=http://localhost:2099/v1`, `OPENAI_API_KEY=thk_...`, `OPENAI_CUSTOM_HEADERS="x-session-key: minha-conversa"`.

### Formato na rede

Variante harness: o que o SDK envia além do protocolo base e o que ele exige na resposta. Base canônica: [Chat Completions](../api/api-openai.md#formato-na-rede) e [Responses](../api/api-openai.md#formato-na-rede) no dossiê `api-openai`. Nenhuma captura deste SDK ainda.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo do protocolo base, sem campos próprios; o SDK repassa campos desconhecidos (`extra_body`). Cabeçalhos da tabela "Cabeçalhos e sessão"; nenhum de sessão. | sdk openai-node@v7.71.0 `src/resources/chat/completions/completions.ts` | não verificado em produção |
| Resposta | `create()` não valida o corpo. O helper `stream()`/`finalChatCompletion()` (JS) exige `finish_reason` em cada choice (exceto choice de áudio concluído) e `role` no delta acumulado; senão lança `missing finish_reason for choice N` / `missing role for choice N`. | sdk openai-node@v7.71.0 `src/lib/ChatCompletionStream.ts:2250-2265` | não verificado em produção |
| Uso | Lê `usage` do chunk final quando `stream_options.include_usage`; tipos com `prompt_tokens_details.{cached_tokens,cache_write_tokens}` e `completion_tokens_details.reasoning_tokens`. | sdk openai-node@v7.71.0 `src/resources/completions.ts:185-218` | não verificado em produção |
| Stream | SSE; para em `data: [DONE]`, mas também termina limpo no fim da conexão sem `[DONE]`. No modo padrão `legacy`, `event: error` ou um JSON com chave `error` vira `APIError` depois do HTTP 200. JSON inválido em `data:` lança `SyntaxError`. Modo `events` (opcional) entrega o payload sem lançar. | sdk openai-node@v7.71.0 `src/core/streaming.ts:109-180`; openai-python@v3.66.0 `src/openai/_streaming.py:60-100` | não verificado em produção |
| Ferramentas | O helper de stream exige `type: "function"` e `function.name` no primeiro delta de cada `tool_calls[index]`; se `name`/`type` mudar entre deltas do mesmo `index`, lança `changed tool call identity`. Na finalização exige `function.name` e `function.arguments`. | sdk openai-node@v7.71.0 `src/lib/ChatCompletionStream.ts:630-636,1525-1531,2356-2380` | não verificado em produção |
| Raciocínio | n/a (o SDK ignora campos extras como `reasoning_content`) | sdk openai-node@v7.71.0 | não verificado em produção |
| Erro | `{error:{message,type,param,code}}`; respeita `x-should-retry`, `retry-after-ms`, `retry-after`. | sdk openai-node@v7.71.0 `src/client.ts` | não verificado em produção |

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo do protocolo base. Campos de cache que o gateway deve repassar: `prompt_cache_key`, `prompt_cache_retention`, `prompt_cache_options{mode,ttl}`, `prompt_cache_breakpoint{mode:"explicit",ttl?}` em partes de conteúdo. Reenvia `output` anterior inteiro via `toResponseInputItems()` (inclui `reasoning` com `encrypted_content`). | sdk openai-node@v7.71.0 `src/resources/responses/responses.ts:1528,1549,4650,5943,12329` | não verificado em produção |
| Resposta | `create()` não valida. `Response.input_transformations[]` `{id, type:"reasoning", action:"removed", reason}` é novo (v7.56.0), opcional. | sdk openai-node@v7.71.0 `responses.ts:1468,1710-1726` | não verificado em produção |
| Uso | `usage.input_tokens_details.cache_write_tokens` (obrigatório no tipo) e `cache_write_tokens_details.ttl_12h_tokens` (opcional), além de `cached_tokens`; tipos não são validados em runtime. | sdk openai-node@v7.71.0 `responses.ts:9736-9760` | não verificado em produção |
| Stream | SSE com `event:` + `data:`; `[DONE]` é aceito e encerra, mas não é exigido. O helper `responses.stream()` (JS) é estrito: todo evento de ciclo de vida (`response.created/queued/in_progress/completed/failed/incomplete`) precisa de `response` objeto com o mesmo `id`; se `response.created` trouxer itens em `output`, um `response.output_item.added` no mesmo `output_index` lança `Duplicate response output index N`; deltas com `output_index` sem `output_item.added` prévio lançam `missing output at index N`; `response.completed` com item aberto sem correspondente no `output` final lança `Cannot complete response with unfinished output items`; stream sem nenhum evento de resposta lança `request ended without sending any events`. Eventos filtrados por `sequence_number` ao retomar (`starting_after`). | sdk openai-node@v7.71.0 `src/lib/responses/ResponseStream.ts:210-330,585-600,700-705` | não verificado em produção |
| Ferramentas | Itens `function_call` `{id, call_id, name, arguments}`; a identidade do item (`id`/`call_id`, `type`) não pode mudar entre `output_item.added`, snapshots e `response.completed`. Resultados voltam como `function_call_output{call_id, output}`. | sdk openai-node@v7.71.0 `ResponseStream.ts` (`validateResponseOutputItemIdentity`) | não verificado em produção |
| Raciocínio | Itens `reasoning` (com `encrypted_content` quando `include: ["reasoning.encrypted_content"]`) devem voltar intactos no turno seguinte; o README avisa que filtrá-los quebra o próximo turno. | sdk openai-node@v7.71.0 README | não verificado em produção |
| Erro | HTTP como Chat. No stream, `event: error` (modo `legacy`) vira `APIError`; `response.failed` termina o helper sem exceção (resposta parcial). | sdk openai-node@v7.71.0 `src/core/streaming.ts:157-163` | não verificado em produção |

#### GET /v1/responses com upgrade WebSocket (Responses WebSocket)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | URL `ws://` ou `wss://` derivada da `baseURL` + `/responses` (troca o esquema `http`→`ws`); mensagens do cliente `{type:"response.create", ...ResponseCreateParams}`. Opt-in. | sdk openai-node@v7.71.0 `src/resources/responses/internal-base.ts:107-114`, `responses.ts:9876`; openai-python@v3.61.0 (URL segue a base) | não verificado em produção |
| Stream | Mesmos eventos tipados de Responses, um por mensagem WebSocket. | sdk openai-node@v7.71.0 `src/resources/responses/ws.ts` | não verificado em produção |

## Como o Thinker implementa hoje

Superfície declarada: `chat_completions` (`packages/shared/src/agent-type.ts:99`), nome `OpenAI SDK` (`:126`), categoria `app` (`:139`), ícone (`:162`). A rota Responses é servida da mesma forma para qualquer harness.

Rotas (`packages/backend/src/routing/proxy/proxy.controller.ts`): `GET /v1/key` (`:305`), `GET /v1/models` (`:318`), `GET /v1/models/:id` (`:435`, mesmo objeto da listagem, 404 OpenAI se ausente), `POST /v1/embeddings` (`:455`, passthrough), `POST /v1/audio/transcriptions` (`:467`), `POST /v1/messages/count_tokens` (`:503`), `POST /v1/chat/completions` (`:645`), `POST /v1/responses` (`:653`), `POST /v1/messages` (`:661`). Sem `responses/:id`, `responses/input_tokens`, `responses/compact` nem WebSocket.

Sessão: `harness-session.ts:5,23` lê `x-session-key` (convenção do Thinker para apps SDK) além dos cabeçalhos próprios de outros harnesses; o SDK OpenAI não manda nenhum, então sem configuração cai em `default`.

Corpo Responses: `validate` em `proxy.service.ts:630-660` rejeita `previous_response_id`, `conversation` e `item_reference` com `M303`. `toChatCompletionsRequest` (`responses-adapter.ts:140-200`, chamado em `proxy.service.ts:624`) copia `model`, `temperature`, `top_p`, `stream`, `metadata`, `store`, `user`, `parallel_tool_calls`, `max_output_tokens`→`max_tokens`, `reasoning.effort`→`reasoning_effort`, `text.verbosity`→`verbosity`, `prompt_cache_key`, `text.format`→`response_format`, `tools`, `tool_choice`. Descarta `prompt_cache_retention`, `prompt_cache_options`, `safety_identifier`, `service_tier`, `include`, `truncation` e o `prompt_cache_breakpoint` das partes (G9). Itens `reasoning` são descartados na conversão (`:122-128`). `CODEX_SUBSCRIPTION_UNSUPPORTED_PARAMS` (`:236-244`) remove `prompt_cache_retention` etc. só no caminho ChatGPT. `OPENAI_ONLY_FIELDS` (`provider-client-converters.ts:125-135`) remove `service_tier`, `store` etc. para provedores não OpenAI.

Stream Responses sintetizado (`responses-adapter.ts:744-1125`): emite `response.created` e `response.in_progress` com `output` vazio, abre itens com `output_item.added`/`content_part.added` antes dos deltas, fecha antes de `response.completed`, numera `sequence_number` e termina com `data: [DONE]` (`:1125`). Uso com `input_tokens_details.{cached_tokens,cache_write_tokens}` (`:483-507`). Compatível em leitura de código com as regras do helper `responses.stream()`; falta captura.

Chat Completions: `stream_options.include_usage` forçado nos provedores que o aceitam; corpo em passthrough para `openai`/`openrouter` (`provider-client-converters.ts:117`), então `prompt_cache_retention`/`prompt_cache_options` chegam à OpenAI por esta rota.

Classificação do chamador: `classifyCaller` (`caller-classifier.ts:36-130`) lê `User-Agent` e `x-stainless-*`; a regex `/^(?:Async|Azure)?OpenAI\/(\w+)\s+([\d.]+)/i` (`:108`) cobre as três classes.

Setup: `packages/frontend/src/services/framework-snippets.ts` (`getOpenAIChatPythonSnippet` `:127`, `getOpenAIChatTypeScriptSnippet` `:149`, `getPythonSnippets` `:229` com comentário de `x-session-key` `:235-238`, `getTypeScriptSnippets` `:269`), alternância em `FrameworkSnippets.tsx`. Guia: `docs/usuario/conectar-harnesses.md:401-411` e `:454`.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/proxy.service.ts`
- `packages/backend/src/routing/proxy/responses-adapter.ts`
- `packages/backend/src/routing/proxy/chatgpt-adapter.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/cors-csp-config.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/services/framework-snippets.ts`
- `packages/frontend/src/components/FrameworkSnippets.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O SDK não envia cabeçalho de sessão; snippet/guia não ensinavam `x-session-key`. | frontend-dev | [#380](https://github.com/patrickbrandao/thinker/issues/380) (comentário) | resolvida (snippet e guia com x-session-key) |
| G2 | degradação | `POST /embeddings` dava 404. | backend-dev | [#365](https://github.com/patrickbrandao/thinker/issues/365) (comentário) | resolvida (POST /v1/embeddings em passthrough) |
| G3 | degradação | Responses traduzida para Chat descartava `reasoning`, `text.verbosity`, `prompt_cache_key`; `previous_response_id`/`conversation` impossíveis. | backend-dev | [#386](https://github.com/patrickbrandao/thinker/issues/386) | resolvida (reasoning/verbosity/prompt_cache_key preservados; previous_response_id e conversation dão M303) |
| G4 | degradação | `classifyCaller` não reconhecia `AsyncOpenAI/Python` nem `AzureOpenAI/...`. | backend-dev | [#387](https://github.com/patrickbrandao/thinker/issues/387) | resolvida (AsyncOpenAI e AzureOpenAI reconhecidos) |
| G5 | oportunidade | Rotas de Responses não servidas: `GET`/`DELETE /responses/{id}`, `POST /responses/{id}/cancel`, `GET /responses/{id}/input_items`, `POST /responses/input_tokens` e `POST /responses/compact`. Contagem de tokens e compactação são as úteis para um gateway sem estado. | backend-dev | — | aberta |
| G6 | oportunidade | `GET /v1/models/{id}` não existia. | backend-dev | [#372](https://github.com/patrickbrandao/thinker/issues/372) | resolvida em e52dfa9e (#461) |
| G7 | oportunidade | O guia `conectar-harnesses.md:401-411` mostra só Python/Chat Completions; acrescentar TypeScript, Responses e `OPENAI_BASE_URL`/`OPENAI_API_KEY`, com o aviso de `/v1` na URL base. | docs-ptbr | — | aberta |
| G8 | oportunidade | Responses WebSocket (opt-in) conecta em `ws(s)://<baseURL>/responses` e manda `{type:"response.create", ...}` (confirmado em v7.71.0); o Thinker não tem rota WebSocket e quem ligar o modo vê falha de conexão. | backend-dev | — | aberta |
| G9 | degradação | `/v1/responses` descarta `prompt_cache_retention` (`24h`), `prompt_cache_options` (TTL `12h`), `prompt_cache_breakpoint` das partes, `safety_identifier` e `service_tier` ao converter para Chat (`responses-adapter.ts:140-200`); o cliente perde cache estendido e breakpoints explícitos mesmo com destino OpenAI. Sugestão: copiar os campos e removê-los via `OPENAI_ONLY_FIELDS` para provedores que não os aceitam. | backend-dev | [#718](https://github.com/patrickbrandao/thinker/issues/718) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra o fonte de `openai-node` v7.49.0 e `openai-python` v3.44.0. Abertas G3 (#386) e G4 (#387); G1 e G2 vinculadas a #380 e #365; G5-G8 como oportunidade.
- 2026-12-09: revisão contra `openai-node` v7.71.0 (25a69e7) e `openai-python` v3.66.0 (bad7d98), com diff de transporte entre as tags (sem mudança de cabeçalhos, retry ou timeout). Novos: `cache_write_tokens` e TTL `12h`, `input_transformations`, modo de stream `events`, URL do WebSocket de Responses confirmada. G6 resolvida (e52dfa9e); G8 confirmada; aberta G9 (#718). Primeira versão de "Formato na rede" (variante harness, só doc/SDK).
