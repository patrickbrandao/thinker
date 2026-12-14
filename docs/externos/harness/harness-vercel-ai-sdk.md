---
id: harness-vercel-ai-sdk
categoria: harness
entidade: Vercel AI SDK
agente: harness-vercel-ai-sdk
thinker_ids: [vercel-ai-sdk]
revisado_em: 2026-12-09
versao_observada: ai@7.1.3 (@ai-sdk/openai 4.0.132, @ai-sdk/openai-compatible 3.0.102, commit 88a4b681)
---

# Vercel AI SDK (harness)

Especificação mantida pelo agente `harness-vercel-ai-sdk` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Vercel AI SDK é uma biblioteca **TypeScript/JavaScript** (npm `ai` + `@ai-sdk/*`), não um agente. Não existe SDK Python oficial da Vercel.
- Dois caminhos para o Thinker: `@ai-sdk/openai-compatible` (`createOpenAICompatible`, **Chat Completions**, usado no snippet do Thinker) ou `@ai-sdk/openai` (`createOpenAI`, **Responses** por padrão; Chat só com `.chat(id)`).
- Desde a revisão anterior: linha `ai@7.1` (7.1.0 a 7.1.3, dez/2026). Para o Thinker importa só que o `openai-compatible` passou a ler `prompt_tokens_details.cache_write_tokens` (G7) e a tratar `refusal`; retentativas passaram a valer também para streams.
- O SDK não envia cabeçalho de sessão (o snippet ensina `x-session-key`) e o UA não é reconhecido pelo classificador (G5).
- Confiança: alta para o contrato (código em tag); o UA final é leitura de código, sem captura.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| AI SDK repository (clone parcial, diff entre tags) | <https://github.com/vercel/ai> | tag `ai@7.1.3`, commit `88a4b681da451db05563f47bffb1394441eb492c` (2026-12-09); npm `latest` 7.1.3, `ai-v6` 6.0.344, `ai-v5` 5.0.297 |
| Docs (fonte em `content/` do repositório; ai-sdk.dev é o render) | <https://ai-sdk.dev/docs/introduction> | `content/` em `ai@7.1.3` |
| Provedor OpenAI-compatible | <https://ai-sdk.dev/providers/openai-compatible-providers> | `@ai-sdk/openai-compatible` 3.0.102 (`ai-v6`: 2.0.96, `ai-v5`: 1.0.65) |
| Provedor OpenAI | <https://ai-sdk.dev/providers/ai-sdk-providers/openai> | `@ai-sdk/openai` 4.0.132 (`ai-v6`: 3.0.148, `ai-v5`: 2.0.145) |
| CHANGELOGs `packages/{ai,openai,openai-compatible,provider-utils}/CHANGELOG.md` | <https://github.com/vercel/ai> | diff `ai@7.0.162..ai@7.1.3` |

O pacote PyPI `ai-sdk` (terceiros) saiu da lista: o snippet Python foi removido (G3) e ele não é fonte desta entidade. `packages/harness-*` do repositório (adaptadores que rodam outros harnesses dentro do AI SDK) seguem fora do escopo.

## Contrato

### Configuração do gateway

Fonte: `sdk vercel/ai@ai@7.1.3 packages/openai/src/openai-provider.ts`, `packages/openai-compatible/src/openai-compatible-provider.ts`.

| Pacote | Fábrica | Rota chamada | Observação |
|---|---|---|---|
| `@ai-sdk/openai` | `createOpenAI({ baseURL, apiKey, headers, organization, project, name, fetch })`; `provider(id)`, `.responses(id)` | `{baseURL}/responses` | padrão desde o AI SDK 5 |
| `@ai-sdk/openai` | `.chat(id)` | `{baseURL}/chat/completions` | |
| `@ai-sdk/openai` | `.completion(id)` | `{baseURL}/completions` | legado; o Thinker não serve |
| `@ai-sdk/openai-compatible` | `createOpenAICompatible({ name, baseURL, apiKey, headers, queryParams, includeUsage, supportsStructuredOutputs, fetch })`; `provider(id)` | `{baseURL}/chat/completions` | `name` obrigatório |

- `baseURL` com `/v1` (só a barra final é removida). `createOpenAI` lê `OPENAI_BASE_URL` e `OPENAI_API_KEY`; `createOpenAICompatible` não lê variáveis. Thinker: `http://localhost:2099/v1`, chave `thk_...` como `Authorization: Bearer`.
- `headers` do provedor vão em toda requisição; `headers` por chamada (`generateText`/`streamText`) são mesclados por cima (`combineHeaders`, a última chave vence).
- `includeUsage: true` (só `openai-compatible`) põe `stream_options: { include_usage: true }` no corpo em stream (`openai-compatible-chat-language-model.ts:584-587`).
- Linhas publicadas em paralelo: `ai@7` (spec `LanguageModelV4`), `ai-v6` e `ai-v5`; todas mantêm Responses como padrão do `openai()`.

### Seleção de modelo

- Id livre passado pelo desenvolvedor (`thinker("auto")`); o SDK **não chama `GET /v1/models`**. Ids com barra passam intactos em `model`.
- Capacidades são inferidas pelo id no catálogo de modelos de cada provedor (`openai-model-catalog.ts`; o `openai-compatible` ganhou catálogo próprio em 3.0.86, sem mudar o pedido). Ids desconhecidos (`auto`) caem no padrão não-reasoning; `providerOptions.openai.forceReasoning` força.

### Cabeçalhos e sessão

Fonte: `sdk vercel/ai@ai@7.1.3 packages/provider-utils/src/with-user-agent-suffix.ts`, `post-to-api.ts:100-104`, `get-runtime-environment-user-agent.ts`, `packages/ai/src/generate-text/generate-text.ts:749`, `openai-compatible-provider.ts:163`.

| Cabeçalho | Quando | Valor |
|---|---|---|
| `Authorization` | sempre que há `apiKey` | `Bearer <apiKey>` |
| `user-agent` | sempre | montado em camadas: o provedor põe `ai-sdk-openai-compatible/<v>` (ou `ai-sdk-openai/<v>`), `generateText`/`streamText` põem `ai/<v>` nos cabeçalhos da chamada (que, mesclados por cima, substituem o UA do provedor) e `postToApi` acrescenta `ai-sdk-provider-utils/<v>` e o UA da runtime (`navigator.userAgent` em minúsculas, ex. `node.js/22`; `node.js/v<versão>` em Node < 21.1; `vercel-edge`). Resultado esperado via `generateText`: `ai/7.1.3 ai-sdk-provider-utils/5.0.90 node.js/22` (leitura de código, não confirmado em execução) |
| `OpenAI-Organization`, `OpenAI-Project` | só se configurados em `createOpenAI` | strings do usuário |
| outros | só via `headers` | definido pelo usuário |

- **Nenhum cabeçalho de sessão, conversa, agente pai ou `x-stainless-*`.** Quem quer sessão no Thinker passa `x-session-key` em `headers`.
- Responses: `prompt_cache_key` e `previous_response_id` só via `providerOptions.openai`.

### Outros endpoints

| Chamada do SDK | Rota |
|---|---|
| `generateText` / `streamText` / `generateObject` / `streamObject` | `/chat/completions` ou `/responses` |
| `embed` / `embedMany` | `/embeddings` |
| `transcribe` / `streamTranscription` (estável desde 4.0.127) | `/audio/transcriptions` (stream de transcrição e tradução usa realtime/WebSocket) |
| `generateImage` | `/images/generations`, `/images/edits` |
| `generateSpeech` | `/audio/speech` |
| Files, batches, realtime, skills | `/files`, `/batches`, `/realtime`… (só `@ai-sdk/openai`) |

Nenhuma telemetria de rede, contagem de tokens ou health check.

### Recursos usados

- Tools nas duas rotas; saída estruturada (`response_format` JSON Schema no `openai-compatible` só com `supportsStructuredOutputs: true`, senão `json_object`).
- Raciocínio: `reasoning_effort` (Chat; só escrito quando há valor) e `reasoning: { effort, summary }` (Responses).
- Imagens e arquivos nas mensagens do usuário; arquivos de texto inline viram texto (3.0.85).
- Responses: `store` **verdadeiro por padrão** (`openai-responses-language-model.ts:477`); com ele, mensagens de assistente e ferramentas provider-defined voltam como `item_reference` (`convert-to-openai-responses-input.ts:838-1040`). O Thinker responde 400 M303 pedindo `store: false`.
- Multi-step reenvia todo o histórico a cada passo; sem subagentes ou requisições paralelas próprias.

### Erros e retentativas

Fonte: `sdk vercel/ai@ai@7.1.3 packages/provider/src/errors/api-call-error.ts:28-32`, `packages/ai/src/util/retry-with-exponential-backoff.ts`, CHANGELOG `ai` (a13a1da).

- `maxRetries` padrão 2, backoff exponencial respeitando `retry-after` / `retry-after-ms`. Desde 7.1 o mesmo vale para retentativas de stream, e a espera é abortada no cancelamento.
- Retentável: 408, 409, 429, >= 500. Outros 4xx falham na hora.
- Corpo de erro lido no formato `{ error: { message, type, code } }`; fora disso, mensagem genérica.

### Snippet de setup do Thinker

Conferido contra o contrato: `framework-snippets.ts:270-295` usa `createOpenAICompatible` com `name`, `baseURL`, `apiKey`, `includeUsage: true` e `headers` quando há cabeçalhos customizados: **correto**. Guia `docs/usuario/conectar-harnesses.md:428-455` explica a diferença Responses/Chat e o `x-session-key`: **correto**.

### Formato na rede

Superfície principal: a do snippet (`@ai-sdk/openai-compatible`). Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede). Para `createOpenAI()` o pedido segue o [Responses canônico](../api/api-openai.md#formato-na-rede) com as particularidades de "Recursos usados" (`store`, `item_reference`).

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos enviados: `model`, `messages`, `max_tokens`, `temperature`, `top_p`, `frequency_penalty`, `presence_penalty`, `stop`, `seed`, `user`, `response_format`, `reasoning_effort` (só se definido), `verbosity` (só se definido), `tools`, `tool_choice`, `stream`, `stream_options` (só com `includeUsage`). Extras arbitrários de `providerOptions.<name>` vão para o topo do corpo. Mensagem de assistente do histórico leva `reasoning_content` quando houve raciocínio e `name` por mensagem quando configurado | sdk vercel/ai@ai@7.1.3 `packages/openai-compatible/src/chat/openai-compatible-chat-language-model.ts:296-369`, `convert-to-openai-compatible-chat-messages.ts:307-312` | não verificado em produção |
| Resposta | Exige `choices[0]` (senão `InvalidResponseDataError` "Response did not contain any choices"). Lê `message.content`, `message.reasoning_content` ou `message.reasoning`, `message.refusal` (string; outros tipos ignorados; vira texto e muda `stop` para `content-filter`), `tool_calls` | idem `:438-470`, `:1090-1130` | não verificado em produção |
| Uso | Lê `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`, `prompt_tokens_details.cache_write_tokens` (desde 3.0.100; subtraído de `noCache`), `completion_tokens_details.reasoning_tokens`. Campos de topo fora desses (ex. `cache_creation_tokens`) ficam só em `usage.raw` | sdk `convert-openai-compatible-chat-usage.ts` | não verificado em produção |
| Stream | SSE `data:` + `[DONE]`; chunk com `{ error }` vira parte de erro; reasoning por `delta.reasoning_content` ou `delta.reasoning`; `delta.refusal` aceito; usage pedido só com `includeUsage` (o Thinker injeta `include_usage` no upstream de qualquer forma) | sdk `openai-compatible-chat-language-model.ts:720-830` | não verificado em produção |
| Ferramentas | Deltas agrupados por `index`; o SDK guarda o delta até chegar `function.name` (tolera nome depois do primeiro chunk); `id` ausente é gerado pelo SDK; `index` ausente aceito (Gemini). Aceita `extra_content.google.thought_signature` em chamadas | sdk `openai-compatible-chat-language-model.ts:615-700` | não verificado em produção |
| Raciocínio | Só texto (`reasoning_content`/`reasoning`); nada assinado é exigido de volta | idem | não verificado em produção |
| Erro | `{ error: { message, type, code } }`; retentativa por status (ver acima) | sdk `openai-compatible-error.ts` | não verificado em produção |

## Como o Thinker implementa hoje

Superfície declarada `chat_completions` (`packages/shared/src/agent-type.ts:101`), nome `Vercel AI SDK` (`:128`), categoria `app` (`:139`), ícone `/icons/vercel-ai-sdk.svg` (`:164`); aba do assistente usa `/icons/vercel.svg` (`packages/frontend/src/services/framework-snippets.ts:37`).

- **Rotas** (`packages/backend/src/routing/proxy/proxy.controller.ts`): `GET /v1/models` (`:318`), `POST /v1/embeddings` (`:455`, passthrough), `POST /v1/audio/transcriptions` (`:467`), `POST /v1/messages/count_tokens` (`:503`), `POST /v1/chat/completions` (`:645`), `POST /v1/responses` (`:653`), `POST /v1/messages` (`:661`). Sem `/v1/images/*`, `/v1/audio/speech`, `/v1/completions`.
- **Sessão:** `x-session-key` é o primeiro da lista de `harness-session.ts:22-37`; sem ele a sessão é `default`.
- **Responses com estado:** `previous_response_id`, `conversation` e itens `item_reference` são resolvidos no gateway (ADR 0021); só um id que o harness não guardou dá 400 M303 com `previous_response_not_found`.
- **Classificação do chamador** (`caller-classifier.ts:93-150`): reconhece OpenAI, Anthropic, typesafe, `nod`, curl, python-requests, node-fetch, axios e `x-stainless-*`; nenhum padrão `ai/<v>` (G5).
- **Usage traduzido Anthropic -> Chat:** `prompt_tokens_details: { cached_tokens }` mais `cache_read_tokens` / `cache_creation_tokens` no topo; sem `prompt_tokens_details.cache_write_tokens` (`anthropic-adapter.ts:810-812`, `:1050-1052`) (G7). O Kiro já emite `cache_write_tokens` (`kiro-adapter.ts:873`).
- **Usage em stream:** o proxy injeta `stream_options.include_usage` no upstream (`provider-client.ts:1086`).
- **Snippet:** `framework-snippets.ts:270-295` (só TypeScript; `:453-455`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/proxy.service.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/responses-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/frontend/src/services/framework-snippets.ts`
- `packages/frontend/src/components/FrameworkSnippets.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Snippet TypeScript usava `createOpenAI(...)(id)` (Responses) com superfície declarada Chat. | frontend-dev | [#392](https://github.com/patrickbrandao/thinker/issues/392) | resolvida (snippet createOpenAICompatible com includeUsage) |
| G2 | degradação | `item_reference` (store padrão verdadeiro) era descartado em rotas traduzidas. | backend-dev | [#393](https://github.com/patrickbrandao/thinker/issues/393) | resolvida (item_reference dá M303 pedindo store: false) |
| G3 | degradação | Snippet Python (`pip install ai-sdk`, `AIClient`) não era da Vercel. | frontend-dev | [#394](https://github.com/patrickbrandao/thinker/issues/394) | resolvida (snippet Python removido) |
| G4 | degradação | Sem cabeçalho de sessão e sem `x-session-key` no snippet/guia. | frontend-dev | comentário em [#380](https://github.com/patrickbrandao/thinker/issues/380) | resolvida (snippet e guia com x-session-key) |
| G5 | oportunidade | `classifyCaller` não reconhece o UA do AI SDK (`ai/<v> ai-sdk-provider-utils/<v> <runtime>`; o provedor também pode aparecer como `ai-sdk-openai-compatible/<v>` quando o modelo é chamado sem `generateText`). Regra sugerida: `\bai/([\d.]+)` ou `ai-sdk-(?:provider-utils\|openai(?:-compatible)?)/` -> `vercel-ai-sdk`. | backend-dev | — (oportunidade, sem issue) | aberta |
| G6 | oportunidade | `generateImage` e `generateSpeech` chamam `/v1/images/*` e `/v1/audio/speech`, que o Thinker não serve (404). | backend-dev | — (ver [#365](https://github.com/patrickbrandao/thinker/issues/365)) | aberta (embeddings e transcrição já servidas; faltam imagens e fala) |
| G7 | degradação | `@ai-sdk/openai-compatible` >= 3.0.100 lê escrita de cache só em `prompt_tokens_details.cache_write_tokens`; a tradução Anthropic -> Chat do Thinker põe a escrita em `cache_creation_tokens` no topo, então o app vê `cacheWrite` indefinido e `noCache` inflado. Acrescentar `cache_write_tokens` dentro de `prompt_tokens_details` (`anthropic-adapter.ts:810`, `:1050`). | backend-dev | [#742](https://github.com/patrickbrandao/thinker/issues/742) | resolvida (2026-12-13, v0.58.0 a v0.60.0) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa. Fontes: clone raso de `vercel/ai` na tag `ai@7.0.162` (commit 2feaeecb), docs em `content/providers/` da mesma tag, npm (`ai` 7.0.162, `@ai-sdk/openai-compatible` 3.0.84). Identificação do harness confirmada (as três fontes semente estavam corretas; acrescentada a doc do provedor OpenAI). Abertas as issues #392-#394 (G1-G3) e comentado #380 (G4). Pendente de teste ao vivo: G2 e o UA real enviado em Node.
- 2026-12-09: revisão periódica (corte 2026-11-03). Diff `ai@7.0.162..ai@7.1.3` (commit 88a4b681) em `packages/{ai,openai,openai-compatible,provider-utils}`. Novidades relevantes: `cache_write_tokens` lido pelo openai-compatible (G7, #742), `refusal` em Chat e Responses, retentativa com backoff em streams, catálogos de modelo por provedor. UA corrigido (sufixo `ai-sdk-openai-compatible/`, camada `ai-sdk-provider-utils/` e runtime). G6 reduzida a imagens e fala. Snippet e guia conferidos: corretos. Primeira versão de "Formato na rede" (doc).
