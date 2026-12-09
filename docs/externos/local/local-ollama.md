---
id: local-ollama
categoria: local
entidade: Ollama
agente: local-ollama
thinker_ids: [ollama]
revisado_em: 2026-12-09
versao_observada: ollama v0.40.21 (estável) / v0.40.22-rc1; docs 2026-12-09
---

# Ollama (runtime local)

Especificação mantida pelo agente `local-ollama` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Ollama v0.40.21 (2026-12-04) é a estável; v0.40.22-rc1 (2026-12-05). Cadência de 1 a 3 releases por semana, sempre 0.40.x. Nenhuma quebra de API desde o corte (2026-11-04).
- Serve API nativa (`/api/*`), OpenAI-compatível (`/v1/*`, incluindo `/v1/responses`, embeddings e áudio) e Anthropic-compatível (`/v1/messages`).
- O Thinker usa `/v1/chat/completions`, lista modelos por `/api/tags` e sonda `/api/version`, `/api/ps`, `/api/show`. Lacuna nova: o raciocínio do Ollama vem no campo `reasoning` (não `reasoning_content`) e o Thinker não o normaliza nem o devolve no histórico (G5, #721). Correção do corte anterior: `keep_alive` é aceito também em `/v1/chat/completions` (G4).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Ollama repository and releases | <https://github.com/ollama/ollama> | v0.40.21 (2026-12-04), código lido nesta tag; v0.40.22-rc1 (2026-12-05) |
| API docs | <https://docs.ollama.com/api> (fonte: `docs/api.md` em v0.40.21) | 2026-12-09 |
| OpenAI compatibility | <https://docs.ollama.com/api/openai-compatibility> (fonte: `docs/api/openai-compatibility.mdx` em v0.40.21) | 2026-12-09 |
| Anthropic compatibility | <https://docs.ollama.com/api/anthropic-compatibility> (fonte: `docs/api/anthropic-compatibility.mdx` em v0.40.21) | 2026-12-09 |
| FAQ (rede, keep_alive, contexto) | <https://docs.ollama.com/faq> | 2026-12-09 |
| Context length | <https://docs.ollama.com/context-length> (fonte: `docs/context-length.mdx`) | 2026-12-09 |
| Thinking | <https://docs.ollama.com/capabilities/thinking> | 2026-11-04 |
| Código OpenAI/Anthropic compat | `openai/openai.go`, `middleware/openai.go`, `anthropic/anthropic.go`, `server/routes.go` em `ollama/ollama@v0.40.21` | v0.40.21 |

## Contrato

### Versões

- Última estável v0.40.21 (2026-12-04); pré-lançamento v0.40.22-rc1 (2026-12-05). Anteriores: 0.40.20 (11-28), 0.40.19 (11-26), 0.40.18 (11-24), 0.40.17 (11-10), 0.40.16 (11-09), 0.40.15 (11-03). Fonte: <https://github.com/ollama/ollama/releases>.
- Mudanças relevantes para gateways desde o corte:
  - v0.40.20: ids de resposta OpenAI (`chatcmpl-`, `cmpl-`, Responses) passam a usar `crypto/rand.Text()` em vez de 999 valores possíveis (PR #20077, #20080); falha depois de iniciado o stream em `/v1/chat/completions` e `/v1/completions` agora emite um frame SSE de erro seguido de `data: [DONE]` (PR #20105); chamadas de ferramenta malformadas do Gemma 4 viram erro em vez de serem descartadas em silêncio (PR #20046, #20049).
  - v0.40.17: desligar thinking mapeia para o nível mais baixo suportado pelo modelo; definições de ferramenta preservam palavras-chave de JSON Schema que o Ollama não modela; MLX no Apple silicon atende vários pedidos em paralelo.
  - v0.40.16: `/v1/responses` respeita `truncation` (antes truncava em silêncio; a doc ainda marca como não suportado); `/v1/models` devolve lista vazia em vez de `null`.
  - v0.40.22-rc1: Qwen4 anuncia só `off`, `low`, `high`, `xhigh` como níveis de raciocínio (PR #20178).
- v0.40.14 fez os endpoints OpenAI respeitarem os padrões de amostragem do modelo quando o cliente não manda `temperature`/`top_p`.

### APIs

| API | Caminhos | Observações |
|---|---|---|
| Nativa | `/api/chat`, `/api/generate`, `/api/embed`, `/api/tags`, `/api/ps`, `/api/show`, `/api/version` | `keep_alive` e `options.num_ctx` por pedido. Raciocínio em `message.thinking` (chat) ou `thinking` (generate). |
| OpenAI | `/v1/chat/completions`, `/v1/responses` (sem estado), `/v1/completions`, `/v1/models`, `/v1/models/{model}`, `/v1/embeddings`, `/v1/audio/speech`, `/v1/audio/transcriptions`, `/v1/audio/translations` | Base `http://localhost:11434/v1/`; chave ignorada no servidor local. |
| Anthropic | `/v1/messages` | Header `anthropic-version: 2023-06-01`. |

`/v1/chat/completions` (doc + `openai/openai.go@v0.40.21`): suportados `model`, `messages`, `temperature`, `top_p`, `max_tokens` (vira `num_predict`), `stop`, `seed`, `stream`, `stream_options.include_usage`, `frequency_penalty`, `presence_penalty`, `response_format` (`json_object`, `json_schema`), `tools`, `reasoning_effort`, `reasoning.effort` (tem precedência), imagem só base64. O código também aceita `logprobs`/`top_logprobs` (a doc diz não suportado) e a extensão `keep_alive` (comentário no código: sem ela um cliente OpenAI não consegue descarregar o modelo). Não suportados: `tool_choice`, `logit_bias`, `user`, `n`, URL de imagem; campos desconhecidos são ignorados pelo decodificador JSON (não rejeitados). Não há `num_ctx` pela rota OpenAI (só Modelfile ou `OLLAMA_CONTEXT_LENGTH`).

`/v1/responses`: sem `previous_response_id`/`conversation`; extensão `think`. `/v1/messages`: `tool_choice` e `metadata` são lidos mas ignorados (doc); sem `cache_control`, `count_tokens`, batches, PDF; `thinking.type` enabled/disabled liga/desliga (modelos que não desligam usam o nível mais baixo); `budget_tokens` aceito sem efeito; `output_config.effort` aplicado com os nomes do modelo.

### Modelos e carregamento

- `GET /api/tags`: baixados (`name`, `model`, `size`, `details.*`). `GET /api/ps`: carregados (`expires_at`, `size_vram`, `context_length`). `POST /api/show {model}`: `capabilities` (`completion`, `vision`, `tools`, `thinking`, ...), `model_info.<arch>.context_length`, parâmetros do Modelfile, valores de thinking suportados e, desde v0.40.21, `licenses`.
- Id `nome:tag`; `:latest` implícito. `ollama cp` cria alias.
- Carregamento sob demanda no primeiro pedido. Descarga após `keep_alive` (padrão `5m`; `OLLAMA_KEEP_ALIVE` global). `keep_alive` por pedido em `/api/chat`, `/api/generate`, `/api/embed` e, como extensão, em `/v1/chat/completions` (duração `"10m"`, segundos, negativo = fixo, `0` = descarrega). Fonte: FAQ e `openai/openai.go@v0.40.21` (`ChatCompletionRequest.KeepAlive`, já presente em v0.40.14).
- Contexto padrão por VRAM: menos de 24 GiB = 4k, 24-48 GiB = 32k, 48 GiB ou mais = 256k; `OLLAMA_CONTEXT_LENGTH` sobrescreve; `ollama ps` mostra o contexto alocado. A FAQ ainda diz "4096" (desatualizada). Fonte: `docs/context-length.mdx` e `envconfig/config.go` em v0.40.21.
- Concorrência: `OLLAMA_MAX_LOADED_MODELS` (3 x GPUs, 3 em CPU), `OLLAMA_NUM_PARALLEL` (0 = padrão do backend: 1, ou automático no MLX/Metal), `OLLAMA_MAX_QUEUE` (512, depois 503).

### Capacidades por família de modelo

- Tools e thinking dependem do modelo; usar `capabilities` de `/api/show`.
- Thinking: `think` nativo aceita `true`, `false`, `null` ou um nome da lista do modelo. Rota OpenAI (`reasoning_effort` ou `reasoning.effort`): `none` = desliga; com metadados, nomes suportados valem exatamente e os demais caem no padrão do modelo; modelos só booleanos mapeiam efforts para `true`; sem metadados `minimal`→`low`, `xhigh`/`ultra`→`max`, e um valor fora da lista dá 400 `invalid reasoning value`. gpt-oss: `xhigh`/`ultra`→`high` e `none`→`low` (não desliga). Fonte: doc OpenAI compat 2026-12-09 e `ThinkingFromReasoningEffort` em `openai/openai.go@v0.40.21`.
- Modelos novos nas releases: Ripple Preview (65B), Inkling 2 Mini (só Apple silicon), Medgemma 2, Molmo 3 (só Apple silicon), Qwen4-35B-A3B.

### Rede e Docker

- Bind padrão `127.0.0.1:11434`; `OLLAMA_HOST=0.0.0.0:11434` expõe. CORS por `OLLAMA_ORIGINS`. Sem autenticação embutida.
- De um contêiner: `host.docker.internal` (Podman: `host.containers.internal`) com Ollama em `0.0.0.0`. Docker Desktop no macOS não dá GPU ao Ollama em contêiner.

### Novidades aproveitáveis

- `keep_alive` direto na rota OpenAI (G4): manter modelo quente ou descarregar sem mudar para `/api/chat`.
- `prompt_tokens_details.cached_tokens` no uso (reuso de cache de prompt) para estatística de cache local.
- `/v1/responses` e `/v1/embeddings` (Thinker não tem rota de embeddings, ver #365).

### Formato na rede

Ollama local não tem host público: nenhuma sonda feita (não havia servidor em `localhost:11434` na máquina de pesquisa em 2026-12-09). Nenhuma captura em `docs/externos/capturas/local-ollama/`.

#### POST /v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos extras: `reasoning: {effort}`, `keep_alive`. Mensagens do assistente aceitam `reasoning` (string, vira `thinking` do histórico); `reasoning_content` é ignorado. `tool` aceita `tool_call_id` (o nome da ferramenta é deduzido do id). `tool_choice`, `n`, `logit_bias`, `user` ignorados. Imagem só `data:` base64. | sdk `ollama/ollama@v0.40.21` `openai/openai.go`; doc <https://docs.ollama.com/api/openai-compatibility> (2026-12-09) | não verificado em produção |
| Resposta | `{id:"chatcmpl-<rand>", object:"chat.completion", system_fingerprint:"fp_ollama", choices:[{index:0, message:{role, content, reasoning?, tool_calls?}, finish_reason, logprobs?}], usage, timings?}`. `finish_reason` = `done_reason` do runtime (`stop`, `length`, ...); `stop` com tool_calls vira `tool_calls`. Extra `timings` (`prompt_n`, `predicted_per_second`, ...). | sdk `openai/openai.go` `ToChatCompletion` | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `total_tokens`; `prompt_tokens_details.cached_tokens` só quando o runtime informa. Sem tokens de raciocínio separados (ficam em `completion_tokens`). | sdk `openai/openai.go` `ToUsage` | não verificado em produção |
| Stream | SSE só `data:`. Primeiro chunk com `role:"assistant"`; quando um evento do runtime traz raciocínio e conteúdo juntos, vira dois chunks (primeiro `delta.reasoning`, depois `content`/`tool_calls`). Chunk final separado com `delta:{}` e `finish_reason`; com `include_usage`, mais um chunk `choices:[]` com `usage` e `timings`; depois `data: [DONE]`. Erro após HTTP 200 (v0.40.20+): `data: {"error":{"message","type":"api_error","param":null,"code":null}}` seguido de `data: [DONE]`. Sem keep-alive. | sdk `middleware/openai.go` (ChatWriter), PR #20105 | não verificado em produção |
| Ferramentas | Chamadas chegam completas, não em fragmentos de argumentos: cada `delta.tool_calls[]` traz `{index, id, type:"function", function:{name, arguments:"<json inteiro>"}}`. Id gerado pelo servidor: `call_` + 8 caracteres `[a-z0-9]` (ou o id que o parser do modelo fornecer). Paralelas: várias entradas com `index` distintos, no mesmo chunk ou em chunks seguidos; não há chave para desligar. Resultado: `role:"tool"` com `tool_call_id`. Chamada malformada pode virar erro (Gemma 4, v0.40.20). | sdk `openai/openai.go` `ToToolCalls`, `server/routes.go` `toolCallId` | não verificado em produção |
| Raciocínio | Campo `reasoning` (string) em `message` e `delta`; não existe `reasoning_content` nem assinatura. Para manter o histórico, devolver o texto em `messages[].reasoning` do assistente. | sdk `openai/openai.go` (`Message.Reasoning`, `FromChatRequest`) | não verificado em produção |
| Erro | `{error:{message, type, param:null, code:null}}`; `type` = `invalid_request_error` (400), `not_found_error` (404, ex.: modelo não baixado) ou `api_error`. Sem request-id nem retry headers. Fila cheia: 503. | sdk `openai/openai.go` `NewError`; FAQ | não verificado em produção |

#### POST /v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `tool_choice` (incl. `disable_parallel_tool_use`) e `metadata` lidos e ignorados; `cache_control` ignorado; `thinking.budget_tokens` sem efeito; `output_config.effort` aplicado. Tools aceitam `defer_loading`. | sdk `anthropic/anthropic.go@v0.40.21`; doc anthropic-compatibility (2026-12-09) | não verificado em produção |
| Resposta / Uso | `usage` com `input_tokens`, `output_tokens` e `cache_read_input_tokens` opcional; sem `cache_creation_input_tokens`. | sdk `anthropic/anthropic.go` | não verificado em produção |
| Ferramentas | `tool_use.id` vem do runtime (`call_xxxxxxxx`, não `toolu_`); id de server tool `srvtoolu_`. | sdk `server/routes.go`, `middleware/anthropic.go` | não verificado em produção |
| Raciocínio | Blocos `thinking` com `signature` (vazia ou sem verificação; não confirmado). | sdk `anthropic/anthropic.go` | não verificado em produção |
| Erro | `{type:"error", error:{type, message}, request_id?}`; no stream, evento `error`. | sdk `anthropic/anthropic.go`, `middleware/anthropic.go` | não verificado em produção |

#### POST /api/chat (nativo, NDJSON; o Thinker não usa para inferência)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, messages:[{role, content, images?, thinking?, tool_calls?, tool_name?, tool_call_id?}], tools?, think?, format?, options?{num_ctx, num_predict, temperature, ...}, stream? (padrão true), keep_alive?, logprobs?}` | sdk `api/types.go@v0.40.21` | não verificado em produção |
| Resposta / Stream | Um objeto JSON por linha: `{model, created_at, message:{role, content, thinking?, tool_calls?:[{id, function:{index, name, arguments:{...objeto}}}]}, done}`; o último tem `done:true`, `done_reason`, `total_duration`, `load_duration`, `prompt_eval_count`, `prompt_eval_cached_count?`, `eval_count`. Erro no meio do stream: linha `{"error":"..."}`. | sdk `api/types.go` | não verificado em produção |

## Como o Thinker implementa hoje

- Tile `ollama` built-in, `requiresApiKey: false`, `localOnly: true` (`packages/shared/src/providers.ts:417`); setup `ollama pull llama3.1:8b   # then: ollama serve` (`providers.ts:646-648`).
- Base URL `process.env.OLLAMA_HOST || 'http://localhost:11434'` (`packages/backend/src/common/constants/ollama.ts:2`); `ollama-cloud` usa `https://ollama.com` (`:5`).
- Inferência: `/v1/chat/completions`, formato `openai`, só `Content-Type`, `stream_options.include_usage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:709-715`). Decisões (systemone) em `/v1/systemone` com timeout 30 s (`provider-endpoints.ts:1056-1062`).
- Raciocínio na ida: `reasoning_effort` repassado (`provider-client-converters.ts:147-163,509-517`); `thinking` Anthropic vira `reasoning_effort` (`none` se desligado, padrão do modelo se ligado) (`:518-524`). Raciocínio anterior do assistente vai como `reasoning_content` (`anthropic-messages-adapter.ts:145`), que o Ollama ignora.
- Raciocínio na volta: `getOpenAiReasoningStreamFormat` devolve `null` para `ollama`/`ollama-cloud` e lê só `reasoning_content` para `custom` (`reasoning-format.ts:131-145`); o adaptador Messages lê só `reasoning_content` (`anthropic-messages-adapter.ts:518,661`). O `reasoning` do Ollama passa cru para clientes OpenAI e se perde para clientes Anthropic.
- Política de parâmetros: remove `user`, `n`, `logit_bias`, `logprobs`, `top_logprobs`, `tool_choice` para `ollama`/`ollama-cloud` (`param-policy.ts:303-312`).
- `keep_alive`/`num_ctx`: nunca enviados (nenhuma referência no backend). Modelos frios: warm-up de stream de 60 s para provedores locais (`stream-warmup.ts:14,74`).
- Descoberta: `GET {OLLAMA_HOST}/api/tags`, remove `:latest` (`model-discovery/provider-model-fetcher.service.ts:936,1675`); sincronização no boot em `database/ollama-sync.service.ts`.
- Servidores locais do tipo Ollama: `LOCAL_SERVER_TYPE_DEFAULTS.ollama` (`common/constants/local-servers.ts:183`); sonda `/api/ps` (contexto carregado), `/api/show` (capabilities, `<arch>.context_length`, `num_ctx`), descarta modelos sem `completion` (`routing/custom-provider/local-server-probe.ts:141-192`).
- Inferência de provedor: id com `:` sem `/` vira `ollama` (`packages/shared/src/provider-inference.ts:73`).

Pontos no código:

- `packages/backend/src/common/constants/ollama.ts`
- `packages/backend/src/common/constants/local-servers.ts`
- `packages/shared/src/providers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/stream-warmup.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/custom-provider/local-server-probe.ts`
- `packages/backend/src/database/ollama-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/proxy-servers/proxy-egress.service.ts`
- `packages/backend/src/routing/dto/custom-provider.dto.ts`
- `packages/backend/src/routing/provider.controller.ts`
- `packages/backend/src/routing/routing-core/provider-key.service.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/api/routing.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/shared/src/provider-inference.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `reasoning_effort` e `thinking` eram descartados para `ollama`/`ollama-cloud`. Arquivos: `provider-client-converters.ts`. | providers | [#449](https://github.com/patrickbrandao/thinker/issues/449) | resolvida (normalização de reasoning na entrada e na saída) |
| G2 | degradação | Contexto padrão do Ollama (hoje 4k/32k/256k por VRAM) trunca em silêncio; o Thinker anunciava `<arch>.context_length`. Arquivo: `local-server-probe.ts`. | backend-dev | [#450](https://github.com/patrickbrandao/thinker/issues/450) | resolvida (janela efetiva do /api/ps ou num_ctx; OLLAMA_CONTEXT_LENGTH documentado) |
| G3 | degradação | `tool_choice`, `n`, `logit_bias`, `logprobs`, `user` seguiam no pedido. | providers | [#338](https://github.com/patrickbrandao/thinker/issues/338) | resolvida (mesma regra do Ollama Cloud aplicada ao Ollama local) |
| G4 | oportunidade | `keep_alive` é aceito em `/v1/chat/completions` (extensão do Ollama, código v0.40.21); o Thinker nunca o envia. Permitiria fixar ou liberar o modelo por conexão sem trocar para `/api/chat` e reduzir cargas a frio. `num_ctx` continua só pela API nativa. Arquivos: `provider-endpoints.ts:709-715`, `local-server-probe.ts`. Sugestão: campo opcional `keep_alive` na conexão Ollama, injetado no corpo. Sem issue. | backend-dev | — | aberta |
| G5 | degradação | O Ollama devolve o raciocínio em `message.reasoning`/`delta.reasoning` e só lê `reasoning` no histórico. O Thinker não normaliza `reasoning` para `ollama`/`ollama-cloud`/servidores locais Ollama (`reasoning-format.ts:131-145`), então clientes Anthropic perdem os blocos `thinking` (`anthropic-messages-adapter.ts:518,661`), e devolve o raciocínio anterior como `reasoning_content` (`:145`), que o Ollama ignora. Sugestão: formato com `['reasoning_content','reasoning']` como no Cerebras e renomear para `reasoning` na ida. Relacionada a #594. | providers | [#721](https://github.com/patrickbrandao/thinker/issues/721) | aberta |
| G6 | oportunidade | O código aceita `logprobs`/`top_logprobs` em `/v1/chat/completions` (a doc diz não suportado); o Thinker os remove (`param-policy.ts:310`). Baixo valor; confirmar com captura antes de liberar. Sem issue. | providers | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (v0.40.14, docs de compatibilidade OpenAI/Anthropic, FAQ, thinking). Contrato preenchido; lacunas G1-G4; issues #449 e #450; G3 vinculada a #338.
- 2026-12-09: revisão periódica (v0.40.15 a v0.40.21, código de `openai/`, `middleware/`, `anthropic/` em v0.40.21). Formato na rede escrito a partir do código (sem sonda nem captura). `keep_alive` confirmado na rota OpenAI (G4 atualizada); contexto padrão por VRAM; G5 (#721) e G6 novas.
