---
id: api-meta
categoria: api
entidade: Meta (Muse Spark)
agente: api-meta
thinker_ids: [meta]
revisado_em: 2026-12-09
versao_observada: docs dev.meta.ai 2026-12-09 (muse-spark-1.3, muse-wonder-1.0 preview, muse-ember-1.1 e 1.0)
---

# Meta (Muse Spark) (acesso por API)

Especificação mantida pelo agente `api-meta` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- A "Meta Model API" fica em `https://api.meta.ai/v1`, auth Bearer com chave `LLM_<id numérico>_<segredo>`, e fala Chat Completions, Responses e Anthropic Messages.
- Modelos de chat: `muse-wonder-1.0` (preview), `muse-spark-1.3/1.2/1.1`, as variantes `-contributor` (1.3 e 1.2), `muse-ember-1.1` (novo, recomendado, **grátis até 15/12/2026**, depois 0,07/0,002/0,35 sem nível de contexto longo) e `muse-ember-1.0` (preço de contexto longo acima de 200K). Todos com contexto de 1.048.576 tokens.
- `-contributor` = mesmo modelo, preço ~12x menor, em troca de permissão para a Meta treinar modelos futuros com o conteúdo (pedido e resposta). A escolha é só pelo id do modelo; não há flag na conta. Limite de taxa bem menor (150 RPM).
- Cobrança pós-paga (fatura por limiar e no dia 1º); **não há endpoint de saldo/uso por API key**. Só dá para ler os cabeçalhos `x-ratelimit-*` (RPM/TPM) e reagir a 402/429.
- O Thinker não conhece `muse-ember-1.1` nem `muse-ember-1.0` (G6, [#602](https://github.com/patrickbrandao/thinker/issues/602)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice das docs (`llms.txt`) | <https://dev.meta.ai/llms.txt> | 2026-12-09 |
| Visão geral | <https://dev.meta.ai/docs/overview.md> | 2026-12-09 |
| Modelos | <https://dev.meta.ai/docs/models.md> | 2026-12-09 |
| Muse Spark / Wonder / Ember | <https://dev.meta.ai/docs/muse-spark.md>, <https://dev.meta.ai/docs/muse-wonder.md>, <https://dev.meta.ai/docs/muse-ember.md> | 2026-12-09 |
| Preços e limites | <https://dev.meta.ai/docs/pricing-rate-limits.md> | 2026-12-09 |
| Autenticação | <https://dev.meta.ai/docs/authentication.md> | 2026-12-09 |
| Erros | <https://dev.meta.ai/docs/error-handling.md> | 2026-12-09 |
| Chat Completions (guia + schemas) | <https://dev.meta.ai/docs/protocols/chat-completions.md>, <https://dev.meta.ai/docs/api-reference/chat-completions/schemas.md> | 2026-12-09 |
| Messages (guia) | <https://dev.meta.ai/docs/protocols/messages.md> | 2026-12-09 |
| Responses (guia) | <https://dev.meta.ai/docs/protocols/responses.md> | 2026-12-09 |
| Tool calling | <https://dev.meta.ai/docs/tool-calling.md> | 2026-12-09 |
| Status (sem auth) | <https://dev.meta.ai/docs/api-reference/status.md> | 2026-12-09 |
| Muse Code: assinaturas e auth | <https://dev.meta.ai/docs/muse-code/subscriptions.md>, <https://dev.meta.ai/docs/muse-code/auth.md> | 2026-12-09 |
| Muse Code changelog | <https://dev.meta.ai/docs/muse-code/changelog.md> | 2026-12-09 (Muse Code 1.4.28, nada de API) |
| Muse Code SDK (protocolo de sessão, público) | <https://github.com/meta-models/muse-code-sdk> | commit `e6ef4a6` (2026-11-21), npm `@muse-code/sdk@1.4.25` |
| `developers.meta.ai` | DNS não resolve | removida |
| `llama.developer.meta.com/docs/overview` | redireciona para `dev.meta.ai` | removida (redirect) |

Sem SDK próprio de inferência: a doc usa os SDKs OpenAI e Anthropic. O agente oficial (Muse Code, binário nativo `muse`) é fechado; só o SDK do protocolo de sessão é público, e ele não fala com `api.meta.ai` (sem mapa de fontes).

## Contrato

### Endpoints e protocolos

- Base URL `https://api.meta.ai/v1`, sem regiões. Auth `Authorization: Bearer <chave>`; a doc usa `MODEL_API_KEY`. Chaves começam com `LLM_`, seguidas de id numérico e segredo separados por `_` (ex. `LLM_1607358788850350_...`) ([authentication](https://dev.meta.ai/docs/authentication.md), 2026-12-09). Limites são por time, não por chave.
- `POST /v1/chat/completions` (OpenAI), `POST /v1/messages` (Anthropic; SDK Anthropic usa host `https://api.meta.ai`, chave como Bearer), `POST /v1/responses` (+ `GET/DELETE /v1/responses/{id}`, `cancel`, `POST /v1/responses/input_tokens`), `POST /v1/messages/count_tokens`.
- Outros: `/v1/images/generations`, `/v1/images/edits` (`muse-image-1.0`), `/v1/files`, `/v1/asr/transcribe` e `wss://api.meta.ai/v1/asr/realtime`, `sam-3.1` via Responses.
- `GET /v1/status`: sem autenticação, `{is_alive, service_status, service_message, updated_at, model_statuses[]}` ([status](https://dev.meta.ai/docs/api-reference/status.md); sondas 2026-12-07 e 2026-12-09: 200, `service_status: "operational"`, `model_statuses: []`).
- Busca (`web_search`) e tool search só em Responses e Messages; Chat Completions tem function tools completas.

### Modelos

- `GET /v1/models` retorna `{object:"list", data:[Model]}` com os modelos habilitados para o time; aceita `?client=` (visão de catálogo por cliente, não documentada além disso).
- Chat: `muse-wonder-1.0` (preview), `muse-spark-1.3` (recomendado), `muse-spark-1.2`, `muse-spark-1.1`, `muse-spark-1.3-contributor`, `muse-spark-1.2-contributor`, `muse-ember-1.1` (novo em 2026-12-08, recomendado na família Ember; melhor em tarefas agênticas, subtarefas de código e documentos/imagens) e `muse-ember-1.0`. Ember só Standard; as duas versões aceitam o mesmo corpo ([muse-ember](https://dev.meta.ai/docs/muse-ember.md), 2026-12-09).
- Sem contributor: Wonder, Ember (1.0 e 1.1) e Spark 1.1. Muse Wonder Full existe só no Muse Code (assinatura Power+).
- Não chat: `muse-image-1.0`, `muse-voice-transcribe-1.0`, `sam-3.1`. Open-weight (Muse Spark Open, Muse Glimmer) não são servidos pela API.
- Aposentadorias anunciadas: nenhuma.

### Variantes `-contributor` (consentimento de treino)

- Mesmo modelo, preço com desconto, em troca de permissão para usar pedido, código, arquivos, contexto e respostas no treino de modelos futuros da Meta ([pricing-rate-limits#contributor-mode](https://dev.meta.ai/docs/pricing-rate-limits.md), 2026-12-09).
- Na API pay-as-you-go a escolha é **só pelo id** (`muse-spark-1.3` vs `muse-spark-1.3-contributor`); não há opt-in de conta nem cabeçalho. Quem roteia para o id contributor está consentindo em nome do usuário.
- Diferenças: `-contributor` 1.3 não aceita `reasoning_effort: "max"`; limite 150 RPM / 3.000.000 TPM contra 3.000 RPM / 4.000.000 TPM.
- Não confundir com o período grátis do `muse-ember-1.1`: ele também tem 150 RPM / 3.000.000 TPM, mas é Standard (sem treino com o conteúdo). O id não leva `-contributor`, e o desconto acaba em 15/12/2026.
- No Muse Code (assinatura) o Contributor mode é uma configuração local do CLI (ligada por padrão no interativo), dá "mais uso" da franquia, e não aparece para pay-as-you-go nem ZDR ([muse-code/subscriptions](https://dev.meta.ai/docs/muse-code/subscriptions.md)).

### Capacidades

- Contexto 1.048.576 tokens (Wonder, Spark, Ember); saída máxima documentada só para Ember (1.0 e 1.1): 524.288 tokens. `input + max_output` precisa caber no contexto, senão 400.
- Entrada texto, imagem, vídeo, áudio, PDF; saída texto. Áudio no Spark 1.3 degradado.
- Sempre raciocinam: `reasoning_effort: "none"` → 400. Valores `minimal`…`xhigh`, `max`; `max` só em Wonder, Spark 1.3 e Ember (1.0 e 1.1). Padrão: `max` em Wonder e Ember, `high` em Spark.
- Chat Completions aceita `reasoning_content` (alias `reasoning`) em mensagens `assistant` reenviadas (schemas); o guia diz que Chat Completions não carrega raciocínio entre turnos. Para continuidade a doc recomenda Responses (`encrypted_content`) ou Messages (`redacted_thinking`).
- Tools paralelas e em streaming, `response_format`, prompt caching (`prompt_cache_key`, `prompt_cache_retention` `in_memory`|`24h`), contagem de tokens. Nome de função: `^[a-zA-Z0-9_.-]+$` com **no máximo um ponto** (dois ou mais → 400). Para nomes MCP com vários segmentos a doc recomenda uma *namespace tool* (nome externo sem ponto, internos com até um); ferramentas `custom` são isentas da regra ([tool-calling](https://dev.meta.ai/docs/tool-calling.md), 2026-12-09).
- A Meta injeta um prompt de sistema próprio; esses tokens não são cobrados nem contados no `usage`.

### Preços

Por 1M tokens ([pricing-rate-limits](https://dev.meta.ai/docs/pricing-rate-limits.md), 2026-12-09):

| Modelo | Entrada | Entrada em cache | Saída |
|---|---|---|---|
| `muse-wonder-1.0` | 4,00 | 0,20 | 20,00 |
| `muse-spark-1.3` / `1.2` / `1.1` | 1,25 | 0,15 | 4,25 |
| `muse-spark-1.3-contributor` / `1.2-contributor` | 0,10 | 0,002 | 0,20 |
| `muse-ember-1.1` (qualquer tamanho; **grátis de 08/12 até 15/12/2026 23:59 PT**) | 0,07 | 0,002 | 0,35 |
| `muse-ember-1.0` (entrada total ≤ 200K) | 0,10 | 0,004 | 0,50 |
| `muse-ember-1.0` (entrada total > 200K, pedido inteiro) | 0,30 | 0,012 | 1,50 |

- No Ember 1.0 o nível é decidido pela entrada total do pedido, cache incluso (e histórico via `previous_response_id`). Wonder, Spark e Ember 1.1 sem prêmio de contexto longo.
- Extras: `web_search` US$ 2,50 / 1.000 buscas; imagem US$ 0,01; transcrição US$ 0,18/h; SAM US$ 2,50 / 1.000 imagens, US$ 0,20 / 1.000 frames (mín. 50 por vídeo). Sem camada gratuita.

### Limites e erros

- Por time e por modelo (RPM / TPM): Wonder, Spark 1.3/1.2/1.1 e Ember 1.0 3.000 / 4.000.000; contributor 150 / 3.000.000; `muse-ember-1.1` 150 / 3.000.000 enquanto grátis (o limite depois de 15/12 não está publicado; não confirmado que suba para 3.000); `sam-3.1` 3.000 RPM; `muse-image-1.0` 150 RPM; transcrição 256 streams simultâneos e 16.000/h. Background (`background: true`) 600 criações/min.
- Envelope de erro: `{error:{message, type, param, code}}`. `type`: `invalid_request_error`, `authentication_error`, `rate_limit_error`, `billing_error`, `server_error`.
- 401 `invalid_api_key` (sem chave, chave inválida/revogada ou fora do formato `LLM_`); 402 `billing_error` / `billing_not_configured` (saldo insuficiente, pagamento recusado); 403 sem permissão para o modelo; 404 `model_not_found` (e 404 com corpo vazio para caminho desconhecido); 413 `payload_too_large`; 429 `rate_limit_exceeded` com `Retry-After`; 500 (repetível); 503 `server_shutting_down` / `service_overloaded` / `backend_unavailable` com `Retry-After` (60 s nos dois últimos; 503 pode substituir 404 de modelo); 504 `gateway_timeout` em não-streaming longo (não repetir igual).
- Não repetir 400, 401, 402, 403, 404, 413 ([error-handling](https://dev.meta.ai/docs/error-handling.md), 2026-12-09).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pay-as-you-go pós-pago: os custos acumulam e o cartão é cobrado quando o saldo devedor atinge o "payment threshold" (que sobe com o histórico) e no dia 1º de cada mês; "Pay now" antecipa ([muse-code/auth#billing](https://dev.meta.ai/docs/muse-code/auth.md), 2026-12-09). Não há créditos pré-pagos, janelas nem camada gratuita na API. Os únicos limites são RPM/TPM por time e modelo (tabela acima). Assinaturas (Everyday, High 5x, Power 20x, Maximum 80x; janela de 5 h + semanal) valem **só para a chave do Muse Code criada no onboarding do CLI**, que a Meta restringe ao uso no Muse Code; qualquer outra chave é pay-as-you-go ([muse-code/subscriptions](https://dev.meta.ai/docs/muse-code/subscriptions.md)). Preços das assinaturas (US$ 5/15/50/200) só em fontes de terceiros (não confirmado).

**Endpoints de consulta.**

| Mecanismo | Endpoint | Credencial | Resposta | Documentado? |
|---|---|---|---|---|
| Saldo / fatura / uso em US$ | nenhum na API; só painéis `https://dev.meta.ai/billing` e `https://dev.meta.ai/usage` | sessão do console (Meta Account), não a chave | n/a | não há API |
| Status do serviço | `GET https://api.meta.ai/v1/status` | nenhuma | `is_alive`, `service_status`, `model_statuses[]` | sim (sonda 2026-12-07) |
| Modelos habilitados | `GET /v1/models` | a chave de inferência | lista; sem limites nem saldo | sim |
| Franquia da assinatura Muse Code | interno do CLI (`muse usage`, `/usage`); o protocolo de sessão expõe `usage/read` e `usage/changed` com `{observedAtMs, tier, window:{usedPercent, resetsAtMs, windowDurationMins}, weekly:{usedPercent, resetsAtMs}}` | chave/sessão do Muse Code | `usedPercent` inteiro (pode passar de 100), reset em epoch ms | só o formato do protocolo local (`muse-code-sdk@e6ef4a6` `schema/msp/msp.d.ts:3441-3467`); a chamada HTTP que o CLI faz a `api.meta.ai` não é pública. O comentário `observedAtMs` ("frame arrival or mint request-send") sugere que o CLI lê a franquia de respostas da inferência (não confirmado) |

**Cabeçalhos de resposta da inferência.** Toda resposta **bem-sucedida** baseada em tokens traz `x-ratelimit-limit-tokens`, `x-ratelimit-remaining-tokens`, `x-ratelimit-limit-requests`, `x-ratelimit-remaining-requests` (janela de 1 minuto implícita; sem `x-ratelimit-reset-*` documentado). Transcrição não traz. 429 e 503 trazem `Retry-After` (segundos). Respostas trazem `x-request-id` e `x-route: model-api-rust` (sonda 2026-12-07, no 401). Se os cabeçalhos aparecem no início do stream SSE é o comportamento HTTP normal, mas não verificado.

**Erros de cota/saldo.** "Saldo zerado" = 402 `type: billing_error`, `code: billing_not_configured` (não repetir; resolve-se no painel). "Rate limit" = 429 `type: rate_limit_error`, `code: rate_limit_exceeded`, mensagem "Please retry after N seconds" e `Retry-After`. Não existe "janela esgotada" na API pay-as-you-go. No Muse Code o protocolo tem `QuotaDetail {limitKind: "tierLimit", resetsAtMs}` (`msp.d.ts:2118`), mas o corpo HTTP correspondente não é público. Em stream (Responses), 429 no meio chega como evento `error` / `response.failed` com `code: rate_limit_exceeded`.

**Terceiros.** Não achamos ferramenta que leia saldo da Meta Model API. Sites de preço (aipricing.guru, toolcolumn) descrevem só as assinaturas do Muse Code (não confirmado).

**Recomendação para o Thinker.**
- Monitorável sem gastar inferência: nada de saldo. Dá para mostrar a folga de RPM/TPM **passivamente** a partir dos `x-ratelimit-remaining-*` das respostas já feitas (por time e modelo), e usar `remaining-requests = 0` como sinal para desviar o roteamento antes do 429. Lembrar que o limite é do time: várias chaves do mesmo time no pool de chaves não somam capacidade.
- Custo: contagem local com os preços semeados é o único "saldo" possível (gasto no mês). Precisa do Ember 1.1 e do nível Ember 1.0 > 200K (G6).
- 402 já vira cooldown longo; correto para Meta. `GET /v1/status` é gratuito mas é tráfego para o provedor sem pedido do usuário; só usar se uma ADR permitir.
- Não usar a chave de assinatura do Muse Code no Thinker: a Meta a restringe ao CLI (risco de revogação, "Policy violation").

**O que o Thinker já faz.** 402 → cooldown de cota de 1 h na conexão inteira (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:1118-1135`, `:213`; `meta` em `BALANCE_ACCOUNT_SCOPE`, `packages/backend/src/routing/proxy/quota-reset.ts:746`); 429 → cooldown pelo `Retry-After`, padrão 15 s (`proxy-fallback.service.ts:207`, `:1173`). O proxy entrega os cabeçalhos de toda resposta a `QuotaSnapshotService.observeHeaders` (`proxy-fallback.service.ts:724`), que lê os baldes `x-ratelimit-*` (`packages/backend/src/quota/quota-header-reader.ts:242-352`) e mostra no painel Quota da conexão; o roteamento ainda não usa `remaining = 0` para desviar antes do 429.

### Formato na rede

Base: [OpenAI Chat Completions](api-openai.md#formato-na-rede) (a superfície que o Thinker usa). Fonte comum: `doc https://dev.meta.ai/docs/api-reference/chat-completions/schemas.md (2026-12-09)` e guias citados.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Mesmo corpo para Wonder, Spark e Ember 1.0/1.1. Aceitos: `model`, `messages`, `temperature` (0-2), `top_p` (>0), `max_completion_tokens` (`max_tokens` obsoleto aceito), `stream`, `stream_options.include_usage`, `reasoning_effort`, `n` (só 1), `tools`, `tool_choice`, `parallel_tool_calls`, `response_format`, `prompt_cache_key`, `prompt_cache_retention`, `safety_identifier`, `service_tier`, `seed`/`user` (obsoletos). 400: `stop`, `n>1`, `verbosity`, `logit_bias`, `prediction`, `web_search_options`, `modalities`, `audio`, `logprobs: true`, `max_output_tokens`, `reasoning_effort: "none"`, `top_p: 0`. `frequency_penalty`/`presence_penalty` sem efeito, podem dar erro. `assistant` aceita `reasoning_content` (alias `reasoning`) | doc protocols/chat-completions.md + schemas (2026-12-09) | não verificado em produção |
| Resposta | Igual à base; `message.reasoning_content` com o raciocínio; `annotations[].url_citation`; `finish_reason` ∈ `stop`, `length`, `tool_calls`, `content_filter`, `function_call` | doc schemas (2026-12-09) | não verificado em produção |
| Uso | `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`; sem campo de escrita de cache. Tokens injetados pela Meta não contam. Em stream, só no último chunk (com `choices: []`) se `include_usage`; stream interrompido pode não ter | doc schemas (2026-12-09) | não verificado em produção |
| Stream | SSE `data:` com `chat.completion.chunk`; `delta.reasoning_content` para raciocínio; terminador `[DONE]` | doc protocols/chat-completions.md (2026-12-09) | não verificado em produção |
| Ferramentas | Paralelas por `index` em `delta.tool_calls`; `parallel_tool_calls: false` desliga; ids `call_...` (exemplo `call_abc123`) gerados pelo servidor; resultado em `role:"tool"` com `tool_call_id`; faltar a mensagem `assistant` com `tool_calls` ou um `tool` por chamada → 400. Nome de função com 2+ pontos → 400 | doc tool-calling.md (2026-12-09) | não verificado em produção |
| Raciocínio | Sempre ligado; `reasoning_content` na resposta. Reenvio aceito no pedido, mas a doc diz que não dá continuidade (usar Responses/Messages) | doc (2026-12-09) | não verificado em produção |
| Erro | `{error:{message, type, param, code}}`; 404 de caminho desconhecido sem corpo; `x-request-id` | doc error-handling.md (2026-12-07) | sonda 2026-12-07: POST sem chave → 401 `{"error":{"code":"invalid_api_key","message":"Unauthorized","param":null,"type":"authentication_error"}}`, cabeçalhos `x-request-id`, `x-route: model-api-rust`, `proxy-status`, sem `x-ratelimit-*` |

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

O Thinker não usa esta superfície para `meta`. Resumo: auth Bearer; `stop_sequences`, `top_k`, `container`, `inference_geo` e **qualquer campo de topo desconhecido** → 400; `system` só blocos `text`; `thinking: {type:"disabled"}` → 400, `adaptive` recomendado, profundidade por `output_config.effort`; `display: summarized|omitted`; raciocínio criptografado volta como `redacted_thinking`; `tool_choice {type:"tool"}` → 400; uso `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `output_tokens_details.thinking_tokens`. Fonte: doc protocols/messages.md (2026-12-09). Ao vivo: não verificado em produção.

#### POST /v1/responses (diferenças em relação a OpenAI Responses)

O Thinker não usa esta superfície para `meta`. Resumo: ids de raciocínio `rs_`; `include: ["reasoning.encrypted_content"]` com `store:false` para replay sem estado; texto intermediário antes de `function_call` deve levar `phase:"commentary"`; `call_id` 1-64 caracteres; `max_output_tokens` ≥ 16; background com corpo ≤ 1 MiB; erros em stream como `response.failed` ou evento `error` com `code` no topo. Fonte: doc error-handling.md e protocols/responses.md (2026-12-09). Ao vivo: não verificado em produção.

## Como o Thinker implementa hoje

- Base URL `https://api.meta.ai` (`packages/backend/src/routing/proxy/provider-endpoints.ts:250`), formato `openai`, caminho `/v1/chat/completions` (`provider-endpoints.ts:138`, `:526-532`), Bearer, `stream_options.include_usage` (`provider-endpoints.ts:126`).
- Listagem `https://api.meta.ai/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:101`), filtrada por `META_MODEL_API_MODEL_BY_ID` (`:442-450`): ids fora da lista somem; contexto fixo 1.048.576, raciocínio e código ligados, entradas texto/imagem/áudio/vídeo.
- Modelos fixos: `muse-spark-1.3`, `muse-spark-1.3-contributor`, `muse-wonder-1.0`, `muse-spark-1.2`, `muse-spark-1.2-contributor`, `muse-spark-1.1`; os contributor avisam no nome que treinam a Meta (`packages/shared/src/providers.ts:59-78`). Mesmo filtro no fallback (`packages/backend/src/model-discovery/model-fallback.ts:72`, `:255-283`). Sem `muse-ember-1.1` nem `muse-ember-1.0`.
- Preços semeados para os seis modelos (`packages/backend/src/model-prices/provider-price-seeds.ts:93-100`); o seed suporta `longContext` (`:19`), ainda não usado para Meta.
- Registro: id `meta`, prefixo `LLM_`, mínimo 20 caracteres (`packages/shared/src/providers.ts:318-329`), coerente com a doc. Link da chave `https://dev.meta.ai/` (`packages/frontend/src/services/provider-api-key-urls.ts:16`). Decisions: `unsupported`, motivo ainda cita "Meta Llama API" (`packages/shared/src/decision-capabilities.ts:433-440`).
- Erros: 402 → cooldown de cota da conexão; 429 → `Retry-After` (ver "Cotas"). Sem remoção de parâmetros que dão 400 (G3).
- Cota passiva: baldes `x-ratelimit-*` lidos de toda resposta (`packages/backend/src/quota/quota-header-reader.ts:352`, coberto para `meta` em `quota-header-reader.spec.ts:180`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-fallback.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/quota-snapshot.service.ts`
- `packages/backend/src/routing/proxy/proxy-friendly-response.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- Leitura passiva de cota (2026-12-07, `packages/backend/src/quota/quota-header-reader.ts`): lê os baldes `x-ratelimit-*` de toda resposta. O retrato fica por conexão (`provider_quota_snapshots`, gravação a cada 30 s no máximo) e aparece no painel **Quota** do detalhe da conexão. Nenhuma chamada extra ao provedor.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Faltam `muse-spark-1.3`, `muse-spark-1.3-contributor` e `muse-wonder-1.0`; o filtro fixo esconde modelos novos de `/v1/models`. | providers | [#406](https://github.com/patrickbrandao/thinker/issues/406) | resolvida (lista de modelos atualizada) |
| G2 | degradação | Sem preços dos modelos Muse, custo fica sem valor. | providers | [#407](https://github.com/patrickbrandao/thinker/issues/407) | resolvida (preços semeados em provider-price-seeds.ts) |
| G3 | oportunidade | Parâmetros que dão 400 (`stop`, `n>1`, `logit_bias`, `reasoning_effort: none`, `frequency_penalty`/`presence_penalty`, `logprobs`): Thinker não os remove; pode quebrar clientes. Verificar com chave real. | backend-dev | — | aberta |
| G4 | oportunidade | Usar `/v1/messages` ou `/v1/responses` para preservar raciocínio entre turnos (Chat Completions não preserva). | providers | — | aberta |
| G5 | oportunidade | Prefixo de chave `LLM_` não confirmado. | providers | — | descartada (doc confirma `LLM_<id>_<segredo>`, 2026-12-09) |
| G6 | degradação | `muse-ember-1.1` (novo, recomendado, grátis até 15/12/2026, depois 0,07/0,002/0,35) e `muse-ember-1.0` ausentes: o filtro de `/v1/models` e o fallback os escondem e não há preço (1.0 com nível > 200K: 0,30/0,012/1,50). Adicionar os dois em `META_MODEL_API_MODELS` e nos seeds. | providers | [#602](https://github.com/patrickbrandao/thinker/issues/602) | aberta |
| G7 | oportunidade | Nome de função com 2+ pontos → 400; ferramentas MCP com nomes pontuados de harnesses quebram. Sanitizar e desfazer o mapeamento na resposta (a *namespace tool* da doc não serve a Chat Completions de terceiros). | backend-dev | — | aberta |
| G8 | oportunidade | Ler `x-ratelimit-remaining-requests/-tokens` das respostas para mostrar folga de RPM/TPM e desviar antes do 429. Leitura e painel feitos em 536d6ffa (#669); falta só o desvio com `remaining = 0`. | backend-dev | — | aberta (parcial: leitura resolvida em 536d6ffa) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa. Fontes migradas para `dev.meta.ai`; levantados modelos 1.3 e Wonder, preços, limites, parâmetros; G1 a G5 registradas.
- 2026-12-07: novo `muse-ember-1.0` (preço com nível > 200K) → G6/#602; prefixo `LLM_` confirmado (G5 descartada); contrato de erros completo (402 `billing_error`, 503 com `Retry-After`); seção "Cotas, créditos e saldo" (pós-pago, sem endpoint de saldo, só `x-ratelimit-*`; assinatura Muse Code restrita ao CLI); "Formato na rede" escrito (Chat Completions completo em diferenças, Messages e Responses em resumo) com sondas de `/v1/status` e 401; G7 e G8.
- 2026-12-09: novo `muse-ember-1.1` (2026-12-08; grátis até 15/12, depois 0,07/0,002/0,35 sem nível de contexto longo, 150 RPM enquanto grátis) → G6/#602 ampliada; *namespace tool* documentada para nomes MCP (G7); leitura passiva de `x-ratelimit-*` implementada (G8 parcial); referências de código atualizadas.
