---
id: api-xiaomi
categoria: api
entidade: Xiaomi MiMo
agente: api-xiaomi
thinker_ids: [xiaomi]
revisado_em: 2026-12-09
versao_observada: docs mimo.mi.com 2026-12-09 (plataforma V2.2.4 de 2026-12-08; família V2.6; Billing Query OpenAPI de 2026-11-03)
---

# Xiaomi MiMo (acesso por API)

Especificação mantida pelo agente `api-xiaomi` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md). O acesso por assinatura (Token Plan, chaves `tp-`/`ttp-`) está em [sub-xiaomi](../assinatura/sub-xiaomi.md).

## Resumo

- Pay-as-you-go pré-pago com chave `sk-...` (saldo em conta: caixa + bônus + crédito) em `https://api.xiaomimimo.com`. Documentação em `mimo.mi.com/docs`; cada página tem versão Markdown em `<url>.md` e há índice em `https://mimo.mi.com/llms.txt` (a SPA não precisa mais ser renderizada).
- Modelos de texto: `mimo-v2.6-pro`, `mimo-v2.6-flash`, `mimo-v2.6-pro-ultraspeed` (1M de contexto, 128K de saída). Speech: `mimo-v2.5-asr` e três `mimo-v2.5-tts*`. Nenhum modelo novo desde 2026-11-04.
- Protocolos: Chat Completions (`/v1/chat/completions`), Anthropic Messages (`/anthropic/v1/messages`) e Responses (`/v1/responses`, sem `previous_response_id`). Thinking vem ligado por padrão.
- **Novo (2026-11-03, plataforma V2.2.0):** "Billing Query OpenAPI" com a mesma chave `sk-`: `GET /v1/platform/balance` (saldo), `GET /v1/platform/usage/daily` (consumo diário por modelo e chave) e `GET /v1/platform/billing/daily` (fatura diária). O saldo do Token Plan tem endpoint próprio no host do plano (escopo de `sub-xiaomi`).
- O Thinker fala Chat Completions com Bearer e usa `GET /v1/models`; não consulta saldo. Um 402 já esfria a rota por 1 h. As lacunas são de preço, normalização de `finish_reason`, protocolos extras e monitoramento de saldo.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Índice da documentação (Markdown) | <https://mimo.mi.com/llms.txt>, páginas em `<url>.md`, sitemap em <https://mimo.mi.com/sitemap.xml> | 2026-12-09 |
| Plataforma MiMo (console; docs redirecionam para `mimo.mi.com`) | <https://platform.xiaomimimo.com> | 2026-12-09 |
| Notas da plataforma | <https://mimo.mi.com/docs/en-US/updates/feature/platform> | V2.2.4 (2026-12-08; só contrato corporativo online, sem efeito na API) |
| Notas de modelos | <https://mimo.mi.com/docs/en-US/updates/model> | 2026-09-22 (última entrada) |
| Tabela de modelos e limites | <https://mimo.mi.com/docs/en-US/quick-start/summary/model> | doc 2026-12-09 |
| Preços pay-as-you-go | <https://mimo.mi.com/docs/en-US/price/pay-as-you-go> | doc 2026-12-09 (sem mudança) |
| Limites de taxa | <https://mimo.mi.com/docs/en-US/api/guidance/rate-limit> | doc 2026-12-07 |
| Códigos de erro | <https://mimo.mi.com/docs/en-US/api/guidance/error-codes> | doc 2026-12-07 |
| Referência Chat Completions | <https://mimo.mi.com/docs/en-US/api/chat/openai-api-post> | doc 2026-12-07 |
| Referência Anthropic Messages | <https://mimo.mi.com/docs/en-US/api/chat/anthropic-api-post> | doc 2026-12-07 |
| Referência Responses | <https://mimo.mi.com/docs/en-US/api/chat/responses-post> | doc 2026-12-07 |
| Listagem de modelos | <https://mimo.mi.com/docs/en-US/api/model/list-models-get> | doc 2026-12-07 |
| Consulta de saldo | <https://mimo.mi.com/docs/en-US/api/asset/balance-get> | doc 2026-12-07 |
| Consumo diário | <https://mimo.mi.com/docs/en-US/api/asset/consumption-get> | doc 2026-12-07 |
| Fatura diária | <https://mimo.mi.com/docs/en-US/api/asset/daily-bill-get> | doc 2026-12-07 |
| FAQ de pagamento | <https://mimo.mi.com/docs/en-US/quick-start/faq/payment> | doc 2026-12-07 |
| Bônus de boas-vindas | <https://mimo.mi.com/docs/en-US/quick-start/promotions/Welcome%20Bonus> | 2026-10-15 |
| Depreciação de modelos | <https://mimo.mi.com/docs/en-US/updates/deprecate> | doc 2026-12-09 (sem aviso novo) |
| MiMo Code (CLI oficial, fork do OpenCode, MIT) | <https://github.com/XiaomiMiMo/MiMo-Code> | v0.1.18 (`c76be68`, 2026-11-27); mapa: [fontes/mimo-code.md](../fontes/mimo-code.md) (mantido por `sub-xiaomi`) |
| MiMo models (Hugging Face) | <https://huggingface.co/XiaomiMiMo> | 2026-12-09 (só pesos abertos; últimas mudanças em 2026-11-27 nos MiMo-VL-7B) |

## Contrato

### Endpoints e protocolos

| Item | Valor | Fonte |
|---|---|---|
| Base pay-as-you-go | `https://api.xiaomimimo.com` | referência Chat Completions (2026-12-07) |
| Chat Completions | `POST /v1/chat/completions` | idem |
| Anthropic Messages | `POST /anthropic/v1/messages` | referência Anthropic (2026-12-07) |
| Responses | `POST /v1/responses` (desde 2026-06-23) | referência Responses; notas da plataforma |
| Listagem de modelos | `GET /v1/models` → `{object:"list", data:[{id, object:"model", owned_by}]}` | referência List Models |
| Saldo, consumo, fatura | `GET /v1/platform/balance`, `/v1/platform/usage/daily`, `/v1/platform/billing/daily` | ver "Cotas, créditos e saldo" |

- Autenticação: `api-key: <chave>` ou `Authorization: Bearer <chave>`, ambos aceitos em todas as rotas acima. Chave `sk-...`; a chave do Token Plan (`tp-`) não vale aqui e misturar dá 401 (códigos de erro).
- Região: uma base só para pay-as-you-go. Preço doméstico em CNY e internacional em USD; pagamentos internacionais em USD via Waffo (FAQ de pagamento).
- Servidor de borda: `server: MiFE/...`; cabeçalho `x-model-request-id` (UUID) nas rotas de modelo (sonda 2026-12-07).

### Modelos

| Modelo | Contexto | Saída máx. | RPM / TPM | Observação |
|---|---|---|---|---|
| `mimo-v2.6-pro` | 1M | 128K | 100 / 10M | Entrada multimodal (texto, imagem, áudio, vídeo), thinking, function call, saída estruturada, busca na web |
| `mimo-v2.6-flash` | 1M | 128K | 100 / 10M | Mesmas capacidades, mais barato |
| `mimo-v2.6-pro-ultraspeed` | 1M | 128K | cota reservada, sob contato | Sem Batch API |
| `mimo-v2.5-asr` | 8K | 2K | 100 / 10K | Fala para texto |
| `mimo-v2.5-tts`, `-voiceclone`, `-voicedesign` | 8K | 8K | 100 / 10M | Síntese de fala; grátis por tempo limitado |

- Aposentados: `mimo-v2.5-pro` e `mimo-v2.5` (2026-10-21, 10:00 UTC+8; trocados por V2.6 a partir de 2026-10-14); `mimo-v2-pro`, `-omni`, `-flash`, `-tts` (2026-06-30). Erro devolvido a ids aposentados não documentado (não confirmado).
- Pesos abertos no Hugging Face (`XiaomiMiMo/MiMo-V2.6-*` etc.): só para runtimes locais.

### Capacidades

- `thinking`: `{"type":"enabled"|"disabled"}`, padrão `enabled`; com thinking, `temperature`/`top_p` ficam em 1.0/0.95. Na Responses, `reasoning.effort: "none"` desliga e qualquer outro nível liga sem diferença de intensidade.
- Faixas: `temperature` 0 a 1.5, `top_p` 0.01 a 1, penalidades -2 a 2, `stop` até 4.
- `max_completion_tokens`: padrão e teto 131072 (conta raciocínio).
- `tools`: `type:"function"` e `type:"web_search"` (campos `force_search`, `max_keyword`, `limit`, `user_location:{type:"approximate", country, region, city, district, longitude, latitude}`). `tool_choice`: só `auto`; outros valores são removidos pelo backend.
- `response_format`: `text` ou `json_object` (o modelo só gera JSON se o prompt pedir).
- Papéis: `developer`, `system`, `user`, `assistant`, `tool`. Em multi-turno com tools e thinking, o `reasoning_content` anterior deve voltar, senão 400.
- `stream_options`: não documentado (não confirmado se `include_usage` é aceito).

### Streaming e uso

- SSE `chat.completion.chunk`; `delta` com `content`, `reasoning_content`, `tool_calls` (por `index`).
- `finish_reason`: `stop`, `length`, `tool_calls`, `content_filter`, `repetition_truncation` (fora do padrão OpenAI).
- `usage`: `prompt_tokens`, `completion_tokens`, `total_tokens`, `completion_tokens_details.reasoning_tokens`, `prompt_tokens_details.{cached_tokens, audio_tokens, image_tokens, video_tokens}` e `web_search_usage.{tool_usage, page_usage}`. Sem campo de cache-write (escrita de cache grátis por tempo limitado).
- Anthropic: `usage.cache_read_input_tokens`; `stop_reason` inclui `content_filter` e `repetition_truncation`.

### Preços

Fonte: página pay-as-you-go, 2026-12-07 (sem mudança desde 2026-11-04). Por 1M de tokens.

| Modelo | Doméstico CNY (hit / miss / saída) | Internacional USD (hit / miss / saída) |
|---|---|---|
| `mimo-v2.6-pro` | 0,025 / 3,00 / 6,00 | 0,0036 / 0,435 / 0,87 |
| `mimo-v2.6-flash` | 0,02 / 1,00 / 2,00 | 0,0028 / 0,14 / 0,28 |
| `mimo-v2.6-pro-ultraspeed` | 0,25 / 30,00 / 60,00 | 0,036 / 4,35 / 8,70 |

- Batch API pela metade (pro e flash). ASR USD 0,074/h (por segundo). Busca na web USD 5 por 1000 chamadas, fora dos tokens. Cache write e TTS gratuitos por tempo limitado. Sem faixas por contexto.

### Limites e erros

- RPM/TPM por conta e por modelo, somando todas as chaves; limite de concorrência por conta sem número publicado. Nenhum cabeçalho de limite documentado.
- Códigos (doc 2026-12-07): 400 formato/modelo inexistente/`reasoning_content` ausente; 401 chave inválida ou tipo de chave errado; 402 saldo insuficiente; 403 região sem serviço ou chave bloqueada por risco; 404 modelo sem imagem; 421 moderação; 429 requisições frequentes (ou cota do Token Plan esgotada, só no plano); 500; 503 sobrecarga. Retentáveis: 429, 500, 503.
- Corpo de erro do gateway de modelos: `{error:{message, param, code, type}}` com `code` em string (`"401"`) (sonda 2026-12-07). Segundo o MiMo Code, moderação e controle de risco podem vir como HTTP 400 com `error.code` `"421"` ou `"441"` e o motivo real em `error.param` (`packages/cli/src/provider/error.ts`, v0.1.18; não verificado em produção).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pré-pago em moeda (CNY no doméstico, USD no internacional). O consumo debita primeiro o bônus (gift) e depois o saldo recarregado (anúncio de cobrança, 2026-01-23). Bônus de boas-vindas internacional de USD 0,72 na primeira recarga, válido por 40 dias. Há "credit limit" (crédito concedido) no saldo. Com saldo zerado a API para; um atraso de cobrança pode deixar o saldo negativo, e a próxima recarga quita a dívida primeiro (FAQ de pagamento). Alertas de saldo baixo por SMS/e-mail configuráveis no console. Não há janelas (5 h, diária, semanal) no pay-as-you-go: só RPM/TPM por minuto e por modelo (100 RPM / 10M TPM nos V2.6) e concorrência sem número. Sem tier gratuito contínuo. As janelas mensais em Credits são do Token Plan (ver [sub-xiaomi](../assinatura/sub-xiaomi.md)).

**Endpoints de consulta** (todos documentados, "Billing Query OpenAPI", plataforma V2.2.0 de 2026-11-03; não custam inferência; frequência recomendada não publicada):

| Endpoint | Credencial | Resposta | Observação |
|---|---|---|---|
| `GET https://api.xiaomimimo.com/v1/platform/balance` | a mesma chave `sk-` de inferência (`api-key` ou Bearer) | `{object:"balance", is_available:bool, balance_infos:[{currency, cash_balance, gift_balance, frozen_balance, credit_limit, credit_available, total_available}]}`; valores em **string** com 2 casas; `total_available` = caixa + bônus + crédito disponível; `is_available` = `total_available - frozen_balance > 0` | Array hoje com um elemento só; "tempo real" segundo as notas. Sonda sem chave: 401 com corpo `{error:{message:"Invalid API key.", type:"invalid_request_error", param:null, code:"invalid_api_key"}}`, formato diferente do gateway de modelos |
| `GET .../v1/platform/usage/daily?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD` | chave `sk-` | `{object:"list", data:[{date, resource_type:"model"\|"plugin", name, masked_api_key, currency, consumed_amount, request_count, input_cache_hit_amount, input_cache_miss_amount, output_amount, total_tokens, input_cache_hit_tokens, input_cache_miss_tokens, output_tokens, audio_transcription_seconds, inference_type:"online"\|"batch"}]}` | Dias UTC, intervalo fechado até 31 dias, dados desde 2026-09-01, sem paginação. Valores pós-desconto e antes do bônus, 6 casas |
| `GET .../v1/platform/billing/daily?start_date=&end_date=` | chave `sk-` | `{object:"list", data:[{date, currency, original_amount, discount_amount, gift_amount, final_paid_amount}]}` | Mesmas regras de datas; ordem por data decrescente |
| `GET https://token-plan-<região>.xiaomimimo.com/v1/platform/token_plan` | chave `tp-` do plano | `{plan_code, period:{start_at,end_at (UTC)}, quota:{total_credits, used_credits, remaining_credits}, auto_renew, claw_enabled}` | Escopo de `sub-xiaomi`; não aceita `sk-` |

- Fonte: páginas `api/asset/*` (doc 2026-12-07) e notas da plataforma V2.2.0. Não se sabe se uma chave `sk-` com permissões restritas consegue ler o saldo da conta inteira, nem se há limite de taxa nessas rotas (não confirmado).

**Cabeçalhos de resposta da inferência.** Nenhum `x-ratelimit-*` nem `Retry-After` documentado. Na sonda sem credencial (401) vieram só `x-model-request-id`, `server: MiFE/...` e `x-mife-upstream-status`. Se um 429 real traz `Retry-After` não foi verificado.

**Erros de cota e saldo.**
- Saldo zerado: HTTP 402 "Insufficient Balance"; corpo exato não capturado (esperado `{error:{message, param, code:"402", type}}`, não confirmado). Não há horário de reset: só volta com recarga.
- Rate limit: HTTP 429 sem reset documentado; janela de um minuto (RPM/TPM), então um cooldown curto é o certo.
- O MiMo Code trata como terminal um 429 com `error.code:"429"`, `type:"limitation"`, `message:"quota exhausted"` (`packages/cli/src/session/retry.ts` em v0.1.18). Pelo código de erro da doc isso é o Token Plan esgotado, não o pay-as-you-go (não confirmado; repassado a `sub-xiaomi`).
- Fontes de terceiros: nenhuma ferramenta pública (CodexBar, plugins de quota do OpenCode, LiteLLM, OmniRoute) lendo o saldo do MiMo foi encontrada. O próprio MiMo Code v0.1.18 não chama `/v1/platform/*`; o login abre `platform.xiaomimimo.com/authorize` e cria uma chave `mimo-code-cli-key-*`, e a TUI não mostra saldo.

**Recomendação para o Thinker.**
- Dá para monitorar **saldo em moeda** por polling de `GET /v1/platform/balance` com a chave `sk-` já guardada: mostrar `total_available` + `currency`, sinalizar `is_available:false` e colocar a rota em cooldown antes do 402. Polling leve (por exemplo a cada 5 a 15 min, e logo após um 402) basta; não há janela a calcular.
- Para reconciliar custo, `GET /v1/platform/usage/daily` dá o gasto pós-desconto por modelo e chave mascarada (atraso de agregação desconhecido); útil para comparar com o custo local, não para tempo real.
- RPM/TPM: só contagem local (100 RPM / 10M TPM por modelo, somados entre chaves da mesma conta) ou inferência pelo 429.
- Riscos: as rotas são documentadas e usam a mesma credencial, então o risco de ToS é baixo. A chamada vai ao host do provedor configurado, o que é compatível com a regra de no-phone-home. O corpo de erro dessas rotas segue outro formato (`code:"invalid_api_key"`); as rotas têm só um mês e podem mudar.

**O que o Thinker já faz.** Desde v0.50.0 (#670) consulta `GET /v1/platform/balance` com a chave da conexão (Bearer), lendo `total_available` e as partes caixa/bônus/crédito e `is_available` (`packages/backend/src/quota/poll/documented-adapters.ts:283-307`); `is_available:false` marca a conexão como indisponível (`packages/backend/src/quota/poll/quota-poller.service.ts:74`). Além disso, um 402 de qualquer provedor vira cota esgotada com cooldown de 1 h, ou o `Retry-After` se vier (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:1069-1077`, `:213`). Um 429 sem `Retry-After` vira cooldown de 15 s (`:205`) e gira a chave do pool (`:216`). O `parseQuotaSignal` não tem padrão do MiMo (`packages/backend/src/routing/proxy/quota-reset.ts:23-24`); para o pay-as-you-go isso está correto, porque o 402 já cobre o saldo.

### Formato na rede

Bases: [Chat Completions e Responses](api-openai.md#formato-na-rede), [Anthropic Messages](api-anthropic.md#formato-na-rede). Só diferenças.

#### `POST /v1/chat/completions` (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campo extra `thinking:{type:"enabled"\|"disabled"}` (padrão `enabled`); `max_completion_tokens` (teto 131072); papel `developer` aceito; partes de conteúdo extras `input_audio`, `video_url` (com `fps`, `media_resolution`); `stream_options` não documentado | doc openai-api-post (2026-12-07) | não verificado em produção |
| Resposta | `message.reasoning_content` ao lado de `content`; `message.annotations` com URLs citadas pela busca; `finish_reason` extra `repetition_truncation` | idem | não verificado em produção |
| Uso | `prompt_tokens_details.{cached_tokens, audio_tokens, image_tokens, video_tokens}`, `completion_tokens_details.reasoning_tokens`, `web_search_usage.{tool_usage, page_usage}`; sem cache-write | idem | não verificado em produção |
| Stream | `data:` SSE padrão; `delta.reasoning_content` antes de `delta.content`; terminador e chunk de uso não documentados (supõe-se `[DONE]`) | idem | não verificado em produção |
| Ferramentas | `function` padrão (nome até 64) mais `{type:"web_search", force_search, max_keyword, limit, user_location}`; `tool_choice` diferente de `auto` é removido; chamadas paralelas e formato do id não documentados | idem | não verificado em produção |
| Raciocínio | `reasoning_content` precisa voltar no `assistant` seguinte em multi-turno com tools, senão 400 | doc openai-api-post; FAQ de integração | não verificado em produção |
| Erro | `{error:{message, param, code:"<status em string>", type}}`; `type:"invalid_key"` no 401; cabeçalho `x-model-request-id`; sem `Retry-After` documentado. Moderação/risco podem vir em HTTP 400 com `code` `"421"`/`"441"` | sonda 2026-12-07; sdk XiaomiMiMo/MiMo-Code@v0.1.18 `packages/cli/src/provider/error.ts` | sonda 2026-12-07 (POST sem chave → 401 com esse corpo, sem cabeçalhos de limite) |

#### `POST /anthropic/v1/messages` (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Auth por `api-key` ou Bearer (não `x-api-key`); `thinking` como no Chat; `disable_parallel_tool_use` aceito; imagem/vídeo com `media_resolution`/`fps`; `cache_control` não documentado | doc anthropic-api-post (2026-12-07) | não verificado em produção |
| Resposta | `stop_reason` extras `content_filter`, `repetition_truncation`; blocos `thinking` com `signature` | idem | não verificado em produção |
| Uso | `input_tokens`, `output_tokens`, `cache_read_input_tokens`; sem `cache_creation_input_tokens` | idem | não verificado em produção |
| Stream, Ferramentas, Raciocínio | Sem diferenças conhecidas além das acima (eventos `message_*`/`content_block_*` padrão; `tool_use`/`tool_result` com `tool_use_id`, `is_error`) | idem | não verificado em produção |
| Erro | Não documentado; supõe-se o mesmo corpo do gateway (`{error:{...}}`), não o envelope `{type:"error"}` da Anthropic (não confirmado) | — | não verificado em produção |

#### `POST /v1/responses` (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `background`, `previous_response_id`, `context_management` não suportados (ignorados ou erro); parâmetros não documentados são filtrados; `reasoning.effort` só liga (`none` desliga); item `encrypted_content` aceito, mas em texto plano | doc responses-post (2026-12-07) | não verificado em produção |
| Stream | Eventos `response.created`, `in_progress`, `output_item.added/done`, `content_part.added/done`, `output_text.delta/done`, `reasoning_text.delta/done`, `function_call_arguments.delta/done`, `custom_tool_call_input.delta/done`, `completed`, `incomplete` | idem | não verificado em produção |
| Resposta, Uso, Ferramentas, Erro | Sem diferenças conhecidas além das acima (`usage.input_tokens_details.cached_tokens`, `output_tokens_details.reasoning_tokens`; `function_call` com `call_id`) | idem | não verificado em produção |

## Como o Thinker implementa hoje

- Provedor `xiaomi` com aliases `mimo`, `xiaomi-mimo`, `xiaomi mimo`, prefixo OpenRouter `xiaomi`, chave `sk-` com mínimo de 50 caracteres (`packages/shared/src/providers.ts:331-340`); o tamanho real das chaves `sk-` não foi confirmado.
- Proxy: base `https://api.xiaomimimo.com` (`packages/backend/src/routing/proxy/provider-endpoints.ts:232`), formato `openai`, `Authorization: Bearer` (`:128`), caminho `/v1/chat/completions` (`:138`), uso por `stream_options` (`:126`); config em `:539-545`. Não usa `/anthropic` nem `/v1/responses`.
- Descoberta: `GET https://api.xiaomimimo.com/v1/models` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:87,1606-1609`), filtra `mimo-v*` (`:433-438`), exclui `asr`/`tts` (`:528`). Contexto fixo dos V2.6 (incluindo ultraspeed) em 1048576 (`:422-430`).
- Preços: nenhum preço estático de MiMo; o provedor é "capability-only" (`packages/backend/src/model-discovery/model-capabilities.ts:40,170`) e entra no sync do models.dev (`packages/backend/src/database/models-dev-sync.service.ts:67`).
- Inferência de provedor por `mimo-v*` (`packages/shared/src/provider-inference.ts:22`); família `mimo` tratada como modelo de raciocínio (`packages/backend/src/routing/proxy/reasoning-format.ts:61`).
- `finish_reason` `repetition_truncation` não tem mapeamento em nenhum adaptador (grep em `routing/proxy/*-adapter.ts`).
- Cotas: 402 vira cooldown de 1 h e 429 vira cooldown de 15 s; saldo consultado por polling desde v0.50.0 (ver "O que o Thinker já faz" acima). Decisões: MiMo não tem API nativa (`packages/shared/src/decision-capabilities.ts:474-479`).
- Links do console: chaves em `platform.xiaomimimo.com/console/api-keys` (`packages/frontend/src/services/provider-api-key-urls.ts:30`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/reasoning-format.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/reasoning-content-cache.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/routing/xiaomi-region.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /v1/platform/balance`: saldo disponível e suas partes (dinheiro, bônus, linha de crédito). Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Mapa de contexto sem os V2.6. | providers | #362 | resolvida (knownModels mimo-v2.6-pro/flash/ultraspeed) |
| G2 | oportunidade | Sem preços estáticos dos V2.6 (USD/CNY, cache hit, batch); se o models.dev os traz não foi conferido. Adicionar a `known-model-prices.ts`. | providers | — | aberta |
| G3 | oportunidade | `finish_reason`/`stop_reason` `repetition_truncation` não é normalizado (nenhum adaptador o mapeia); clientes estritos podem rejeitar. Mapear para `length`/`max_tokens`. | backend-dev | — | aberta |
| G4 | oportunidade | A API serve Anthropic Messages (`/anthropic/v1/messages`) e Responses (`/v1/responses`, sem `previous_response_id`); o Thinker só usa Chat Completions. | providers | — | aberta |
| G5 | oportunidade | Thinking ligado por padrão; conferir se o parâmetro de raciocínio do Thinker vira `thinking.type` e se `tool_choice` forçado é rebaixado para `auto`. | providers | — | aberta |
| G6 | oportunidade | Validar com chave real: `stream_options.include_usage`, resposta de `GET /v1/models` (inclui ASR/TTS?), erro de id aposentado, corpo do 402 e cabeçalhos de um 429. | providers | — | aberta |
| G7 | oportunidade | `GET /v1/platform/balance` (mesma chave `sk-`) dá o saldo em moeda e `is_available`. | backend-dev | — | resolvida em v0.50.0 (#670, `xiaomiApiAdapter`) |
| G8 | oportunidade | `GET /v1/platform/usage/daily` e `/billing/daily` dão gasto diário por modelo e chave; serviriam para reconciliar o custo calculado localmente. | backend-dev | — | aberta |

Nenhuma lacuna `quebra` ou `degradação` no pay-as-you-go; nenhuma issue aberta (as lacunas restantes são oportunidades pequenas).

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (família V2.6, preços, limites, campos de uso). Seis lacunas de oportunidade.
- 2026-12-07: docs em Markdown (`.md`, `llms.txt`) descobertos. Billing Query OpenAPI (saldo, consumo e fatura diários, plataforma V2.2.0) registrado em "Cotas, créditos e saldo". Responses confirmada com limitações. `response_format` aceita `json_object`; ferramenta `web_search` documentada. `### Formato na rede` escrito (doc + sonda sem chave). MiMo Code v0.1.18 lido para corpos de erro. G7 e G8 novas; G1 já resolvida.
- 2026-12-09: revisão periódica. Na fonte, só a plataforma V2.2.4 (contrato corporativo online), sem efeito na API; modelos, preços, depreciações e erros iguais (sonda `GET /v1/models` sem chave ainda 401). G7 resolvida em v0.50.0 (polling de saldo).
