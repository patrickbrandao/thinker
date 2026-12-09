---
id: sub-ollama-cloud
categoria: assinatura
entidade: Ollama Cloud
agente: sub-ollama-cloud
thinker_ids: [ollama-cloud]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09; ollama v0.40.21 (e0e73013), v0.40.22-rc1
---

# Ollama Cloud (assinatura)

Especificação mantida pelo agente `sub-ollama-cloud` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Ollama Cloud é o serviço hospedado do Ollama em `https://ollama.com`. A credencial é uma **chave de API** (não OAuth), enviada como `Authorization: Bearer`, que não expira e é revogável.
- Três superfícies de inferência: nativa (`/api/chat`), OpenAI (`/v1/...`) e Anthropic (`/v1/messages`). O Thinker usa Chat Completions em `/v1/chat/completions` e lista modelos em `/api/tags` (público, sem chave).
- Planos: Pay as you go (US$ 0), Pro (US$ 20/mês, US$ 60 em créditos), Max (US$ 100/mês, US$ 300), Team, Enterprise. Limite por **créditos em USD** com reset mensal, mais **concorrência** (3 ou 10). Planos antigos Pro/Max ainda têm janelas de sessão e semana.
- **Novo:** existem endpoints oficiais e documentados de saldo (`GET /api/balance`) e de uso (`GET /api/usage`), autenticados com a mesma chave de API, limite de 10 req/min por usuário. É o melhor caminho de monitoramento de cota entre os provedores de assinatura.
- Lacunas abertas: G3 (Messages nativo), G4 (concorrência), G5 (custo DeepSeek em horário de pico, #651), G7 (reconciliar uso), G9 (structured outputs). G6 e G8 resolvidas (consulta de `/api/balance` e cooldown na conexão inteira).
- Confiança: alta em saldo/uso (OpenAPI no repositório + sonda), média-alta no contrato de inferência (docs + código do servidor local, que compartilha os conversores), baixa nos textos de erro de cota (fixtures de teste e um caso relatado pelo mantenedor, sem captura).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Ollama Cloud docs | <https://docs.ollama.com/cloud> | 2026-12-09 |
| Uso, saldo e planos | <https://docs.ollama.com/cloud/usage> | 2026-12-07 (repo `docs/cloud/usage.mdx`) |
| `GET /api/balance` | <https://docs.ollama.com/api/balance> | 2026-12-07 (repo `docs/api/balance.mdx`, commit f8646015 de 2026-10-07) |
| `GET /api/usage` | <https://docs.ollama.com/api/cloud-usage> | 2026-12-07 (repo `docs/api/cloud-usage.mdx`, commit 2476d5ea de 2026-10-16) |
| OpenAPI (inclui balance/usage) | `docs/openapi.yaml` em ollama/ollama@v0.40.21 | e0e73013 |
| Cloud FAQ | <https://docs.ollama.com/cloud/faq> | 2026-12-07 |
| Ciclo de vida dos modelos | <https://docs.ollama.com/cloud/model-lifecycle> | 2026-12-07 (sem aposentadorias agendadas) |
| Autenticação | <https://docs.ollama.com/api/authentication> | 2026-11-03 |
| Compatibilidade OpenAI | <https://docs.ollama.com/api/openai-compatibility> | 2026-12-07 (repo) |
| Compatibilidade Anthropic | <https://docs.ollama.com/api/anthropic-compatibility> | 2026-11-03 |
| Erros | <https://docs.ollama.com/api/errors> | 2026-12-07 (repo) |
| Pricing (planos e preço por token) | <https://ollama.com/pricing> | 2026-12-09 |
| Catálogo cloud | `GET https://ollama.com/api/tags` | sonda 2026-12-09 (27 modelos, igual a 12-07) |
| Repositório e releases | <https://github.com/ollama/ollama> | v0.40.21 (2026-12-04); v0.40.22-rc1 (2026-12-05, sem mudança para o cloud); nenhum commit em `docs/` desde 2026-12-06 |
| Mapa do código-fonte | [fontes/ollama.md](../fontes/ollama.md) | v0.40.21 |

## Contrato

### Planos

Fonte: <https://ollama.com/pricing> (2026-12-09, sem mudança desde 2026-12-07).

| Plano | Preço | Concorrência | Créditos incluídos |
|---|---|---|---|
| Pay as you go | US$ 0 | 3 | nenhum; cada pedido consome créditos comprados |
| Pro | US$ 20/mês (US$ 200/ano) | 3 | US$ 60/mês |
| Max | US$ 100/mês | 10 | US$ 300/mês |
| Team | US$ 500/mês (early access) | 10 | US$ 1.000/mês, compartilhado; excedente em saldo do time cobrado conforme uso |
| Enterprise | sob consulta | n/d | n/d (orçamento por usuário e por chave) |

- Ordem de consumo: créditos incluídos do plano primeiro, depois o saldo de créditos comprados. Qualquer plano pode comprar créditos; há recarga automática opcional.
- Créditos incluídos reiniciam mensalmente no dia de início da assinatura (também no plano anual) e não acumulam. E-mail de alerta em 90% do incluído (planos pagos).
- Acima da concorrência, pedidos entram em fila de tamanho fixo (não publicado); com a fila cheia são rejeitados (código HTTP não documentado).
- Pro/Max antigos têm limites de **sessão** e **semana**; ao migrar para o plano atual esses limites acabam e a data de reset é mantida.
- Modelos marcados como "Pro" exigem plano pago ou créditos (`required_plan`, ver Modelos).

### Preços por token

Fonte: <https://ollama.com/pricing> (2026-12-09), US$ por 1M tokens. Colunas: entrada, entrada em cache, saída. Seleção:

| Modelo | Entrada | Cache | Saída |
|---|---|---|---|
| deepseek-v4.1-flash | 0,30 (fora de pico 0,15) | 0,006 (0,003) | 1,20 (0,60) |
| deepseek-v4-pro | 1,32 (fora de pico 0,66) | 0,044 (0,022) | 3,96 (1,98) |
| glm-5.4 / glm-5.3 / glm-5.2 | 1,40 | 0,26 | 4,40 |
| kimi-k3 | 3,00 | 0,30 | 15,00 |
| kimi-k3.1-pro | 2,00 | 0,20 | 10,00 |
| gpt-oss:120b | 0,15 | 0,014 | 0,60 |
| gemma4 | 0,14 | 0,05 | 0,40 |

- Fora de pico: fora de 12:00–18:00 UTC em dias úteis e o dia todo no fim de semana; hoje só os dois DeepSeek têm tarifa fora de pico.
- `clef` (System One) cobra só entrada (0,24).
- models.dev (`ollama-cloud`, lido em 2026-12-07) traz os DeepSeek **só com a tarifa fora de pico**, sem `tiers` de horário (ver G5).

### Autenticação

- Chave criada em ollama.com/settings/keys; `Authorization: Bearer <chave>`. Não expira; sem OAuth, refresh nem client id (<https://docs.ollama.com/cloud/api>).
- No `/v1/messages` a chave só em `x-api-key` **não** é aceita (<https://docs.ollama.com/api/authentication>, 2026-11-03).
- A "Ollama Public Key" (ed25519 em `~/.ollama/id_ed25519`) é outra credencial: identifica uma instalação local (`ollama signin`) e assina pedidos ao cloud. É o caminho do `local-ollama`, não do Thinker (`server/cloud_proxy.go:408`, v0.40.21).

### Endpoints

| Superfície | URL | Observações |
|---|---|---|
| Nativa chat | `POST https://ollama.com/api/chat` | NDJSON; erro no meio do stream vem como objeto `error` final |
| Nativa lista | `GET https://ollama.com/api/tags` | **público** (sonda 2026-12-07: 200 sem chave); `models[]` sem janela de contexto nem capacidades |
| OpenAI | `https://ollama.com/v1` | `chat/completions`, `completions`, `models` (público), `embeddings`, `responses` |
| Anthropic | `POST https://ollama.com/v1/messages` | exige `anthropic-version: 2023-06-01` e Bearer |
| System One | `POST https://ollama.com/v1/systemone` | decisões; exige plano pago ou créditos |
| Saldo | `GET https://ollama.com/api/balance` | ver "Cotas, créditos e saldo" |
| Uso | `GET https://ollama.com/api/usage` | ver "Cotas, créditos e saldo" |

Campos não suportados:

- Chat Completions: `logprobs`, URLs de imagem (só base64), `tool_choice`, `logit_bias`, `user`, `n` (`docs/api/openai-compatibility.mdx`, v0.40.21).
- "Cloud models currently do not support structured outputs" (<https://docs.ollama.com/cloud>, 2026-12-07): `response_format` com esquema não é garantido no cloud; se é rejeitado ou ignorado `(não confirmado)` (G9).
- Responses: `truncation` passou a ser respeitado e não trunca mais por padrão (v0.40.16); sem `previous_response_id`/`conversation`.
- Messages: `tool_choice`, `metadata`, `count_tokens`, `cache_control`, batches, citações, `document` PDF; `budget_tokens` aceito e não aplicado.

### Identificação do cliente

Nenhum User-Agent, cabeçalho ou gate de versão é exigido para a API direta com chave. O servidor local envia `X-Ollama-Client-Version` e `User-Agent: ollama/<versão> (...)` ao proxiar (`server/cloud_proxy.go:33`, `api/client.go:139`, v0.40.21), mas isso vale para o caminho com chave pública, não para a chave de API.

### Clientes permitidos e termos

A documentação não menciona gateways. Política de retenção zero: prompts e respostas não são guardados nem usados para treino (<https://docs.ollama.com/cloud/faq>, 2026-12-07). Uso por chave de API com cobrança por token é o uso previsto; risco de ação na conta ao rotear por gateway `(não confirmado)`, sem indício.

### Erros

- Nativo: `{"error":"<texto>"}`. OpenAI-compat: `{"error":{"message","type","param","code"}}` com `type` `invalid_request_error` (400), `not_found_error` (404) ou `api_error` (demais, inclusive 401 e 429) (`openai/openai.go:258`, v0.40.21; sonda 2026-12-07). Anthropic-compat: `{"type":"error","error":{"type","message"},"request_id"}` com 429 → `rate_limit_error`, 503/529 → `overloaded_error` (`anthropic/anthropic.go:39`).
- Documentados: 400, 404, 429, 500, 502 (modelo cloud inalcançável) (<https://docs.ollama.com/api/errors>). 401 visto na sonda; 402 e 403 aparecem no código/OpenAPI (ver abaixo).
- 401 na API OpenAI: corpo `{"error":{"message":"Unauthorized","type":"api_error","param":null,"code":null}}` (sonda). 401 em `/api/balance` e `/api/usage`: `{"error":"invalid credentials"}` (sonda).
- 403: conta suspensa (OpenAPI de balance/usage).

### Modelos

`GET /api/tags` em 2026-12-07 (sonda, 27): beam, clef:27b, deepseek-v4-pro:0813, deepseek-v4.1-flash, deepseek-v4.1-flash:1017, ergo, gemma4:31b, glm-5.2, glm-5.3, glm-5.3-flash, glm-5.4, gpt-oss:120b, gpt-oss:20b, hy4, inkling-2-small, kimi-k2.6, kimi-k2.7-code, kimi-k3, kimi-k3.1-pro, mimo-v2.6-flash, mimo-v2.6-pro, minimax-m3, minimax-m3.1-flash, mistral-large-4, muse-spark-open, nemotron-3-super, nemotron-3-ultra. Novos desde 2026-11-03: glm-5.4, kimi-k3.1-pro, ergo, hy4, inkling-2-small, gpt-oss. Fora da lista: minimax-m2.7, nemotron-3-nano. Nenhuma aposentadoria agendada; última leva em 2026-09-25 (`qwen3.5:397b`, `glm-5.1`, `deepseek-v4-flash:0731`).

O endpoint `GET https://ollama.com/api/experimental/model-recommendations` (público na sonda 2026-12-07; o cliente oficial o assina, `server/model_recommendations.go:197`) traz `context_length`, `max_output_tokens`, `required_plan` (`pro`) e `thinking.values` para alguns modelos cloud. É experimental e cobre poucos modelos.

### Cotas, créditos e saldo

**1. Modelo de cobrança.** Pré-pago em créditos USD: créditos incluídos no plano (mensais, reset no dia da assinatura, sem acúmulo) e créditos comprados (não expirados), consumidos nessa ordem, por token na tarifa de cada modelo (ver Planos e Preços). Limite de taxa por concorrência (3 ou 10) com fila. Planos legados: janelas de sessão e semana expressas em %. Não há RPM/TPM publicado para inferência.

**2. Endpoints de consulta** (documentados; `docs/openapi.yaml:2172`, `:2246` em v0.40.21):

| Endpoint | Auth | Resposta | Notas |
|---|---|---|---|
| `GET https://ollama.com/api/balance` | a mesma chave de API (Bearer) | `{included, purchased:{balance_usd}}`. Plano atual: `included:{balance_usd, allowance_usd, period:{from, until}}`. Legado: `included:{session:{remaining_percent, resets_at}, weekly:{remaining_percent, resets_at}}` | sem parâmetros; datas UTC (`from` inclusivo, `until` exclusivo); `remaining_percent` 0–100; time compartilha saldo |
| `GET https://ollama.com/api/usage?range=24h\|7d\|30d[&group_by=model][&scope=self\|team]` | a mesma chave; `scope=team` exige admin do time | `{range, scope, granularity, from, until, totals:{request_count, usage_usd, input_tokens, cached_input_tokens, output_tokens, groups?}, buckets:[{from, until, partial?, ...}]}` | buckets horários (24h) ou diários; até 10 grupos + `remainder`; uso aparece com atraso; legado só tem `request_count`; inclui busca/fetch web |

- Limite de ambos: **10 req/min por usuário**, somado entre chaves e dispositivos; a doc recomenda 1 consulta por minuto; 429 traz `Retry-After` em segundos. Outros status: 400 (parâmetro inválido ou repetido), 401 (`invalid credentials`), 403 (conta suspensa ou `scope=team` sem admin), 503 (relatório indisponível).
- Não consome créditos (não é inferência). Resposta com `cache-control: private, no-store` (sonda).
- O cliente oficial só faz proxy desses endpoints no servidor local, autenticando com a chave pública (`server/routes.go:2722`, `BalanceHandler`); nenhuma UI oficial os exibe na v0.40.21.
- `POST https://ollama.com/api/me` devolve o plano (`plan`: `free`, `pro`, ...) mas o cliente oficial o chama com assinatura ed25519 (`api/client.go:545`); aceitação de Bearer de chave de API `(não confirmado)`.

**3. Cabeçalhos de inferência.** Nenhum cabeçalho de cota ou `x-ratelimit-*` documentado nem visto na sonda 401 (vieram só `x-request-id`, `x-build-commit`, `x-cloud-trace-context`). Se um 429 de inferência traz `Retry-After` `(não confirmado)`.

**4. Erros de cota/saldo.** Corpo `{"error":"<texto>"}` no nativo; dentro de `error.message` na superfície OpenAI. Textos conhecidos:

| Situação | Status | Texto (início) | Fonte |
|---|---|---|---|
| Janela de sessão legada esgotada | 429 | `you've reached your session usage limit, please wait or upgrade to continue` | fixture `app/ui/ui_test.go:516` (v0.40.21) |
| Limite mensal do plano esgotado | 429 | `you (...) have reached your monthly usage limit, upgrade for higher limits` | relato do mantenedor (#598, sem captura) |
| Modelo fora do incluído do plano gratuito | 402 | `this model is not included in your free usage, add usage credits ...` | `app/ui/ui.go:633`, fixture `ui_test.go:495` |
| Modelo só por créditos e saldo zerado | 402 | `this model uses usage credits only (not included plan usage) and your usage credit balance is empty ...` | fixture `ui_test.go:505` |
| Falha de recarga automática | 402 | `usage credits auto reload payment failed ...` | fixture `ui_test.go:510` |
| Concorrência/fila cheia | não documentado | não documentado | pricing |

Nenhuma mensagem traz o horário de reset; ele só sai de `/api/balance` (`period.until` ou `resets_at`).

**5. Terceiros.** CodexBar (steipete) lê as janelas do Ollama Cloud por cookies do navegador na página de configurações, não pela chave `(não confirmado)`; extensões do pi.dev (`pi-ollama-usage`, `pi-ollama-cloud-usage-tracker`) leem uso; um PR do Claude-Code-Usage-Monitor afirma que a chave só identifica o plano (anterior aos endpoints atuais) `(não confirmado)`. Com `/api/balance` documentado, nada disso é mais necessário.

**6. Recomendação para o Thinker.**

- Monitorar saldo por **polling de `GET /api/balance`** com a chave da conexão: mostrar `balance_usd`/`allowance_usd` (incluído), `purchased.balance_usd` e `period.until`; no legado, `remaining_percent` e `resets_at` de sessão e semana. Intervalo de 60 s ou mais por conta (o limite é por usuário, compartilhado com outras ferramentas do mesmo usuário), respeitando `Retry-After`.
- Usar o saldo para **roteamento**: incluído e comprado ambos zerados (ou janela legada em 0%) → pular a conexão até `period.until`/`resets_at`, em vez do cooldown fixo de 1 h.
- Opcional: `GET /api/usage?range=30d&group_by=model` para reconciliar o custo estimado do Thinker com o cobrado (ver G5).
- Riscos: baixo. Endpoint documentado, não cobra, mesma credencial. Chave compartilhada com outros clientes do usuário divide o limite de 10/min. Sem saldo por chave (a doc lista "breakdowns by API key" como futuro).

**7. O que o Thinker já faz.**

- Regra própria `ollamaCloudRule` (`packages/backend/src/routing/proxy/quota-reset.ts:693`): `reached your (monthly|weekly|session) usage limit`, `usage credit balance is empty` e `auto reload payment failed` esfriam a **conexão inteira**; `not included in your free usage` esfria só o modelo (G8 resolvida em e6e5667a, #668).
- Consulta `GET /api/balance` com a chave da conexão (`packages/backend/src/quota/poll/documented-adapters.ts:92`): incluído como janela `month` com `period.until`, sessão/semana legadas em %, saldo comprado; intervalo mínimo de 1 min; leitura autoritativa libera cooldowns quando há saldo (`packages/backend/src/quota/poll/quota-poller.service.ts:291`). G6 resolvida em 8f032632 (#670).
- Não consulta `/api/usage` (G7).

### Formato na rede

Superfície usada pelo Thinker: `/v1/chat/completions`. O serviço cloud não publica código; as linhas `sdk` citam os conversores do servidor Ollama (ollama/ollama@v0.40.21), que a doc trata como a mesma API. Base canônica: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede).

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem `tool_choice`, `logit_bias`, `user`, `n`, `logprobs`; imagem só `data:` base64; aceita `reasoning_effort` e `reasoning.effort` (nomes do modelo; `none` desliga quando suportado). Structured outputs não suportados em modelos cloud | doc <https://docs.ollama.com/api/openai-compatibility> (2026-12-07); doc <https://docs.ollama.com/cloud> (2026-12-07) | não verificado em produção |
| Resposta | Raciocínio em `message.reasoning` (não `reasoning_content`); campo extra `timings` | sdk ollama/ollama@v0.40.21 `openai/openai.go:45`, `:56` | não verificado em produção |
| Uso | `usage.prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens` (quando houver); sem tokens de raciocínio separados | sdk ollama/ollama@v0.40.21 `openai/openai.go:272` | não verificado em produção |
| Stream | `data:`-only SSE; chunk de `finish_reason` separado; com `stream_options.include_usage`, chunk final com `choices: []` e `usage` antes de `data: [DONE]`. Erro após 200: chunk `data: {"error":{...,"type":"api_error"}}` seguido de `[DONE]` | sdk ollama/ollama@v0.40.21 `middleware/openai.go:79`, `:151`-`:178` | não verificado em produção |
| Ferramentas | `tool_calls[]` com `index` e `id` `call_` + 8 caracteres `[a-z0-9]` gerado pelo servidor; resultado via `role:"tool"` + `tool_call_id` | sdk ollama/ollama@v0.40.21 `openai/openai.go:313`, `server/routes.go:2910` | não verificado em produção |
| Raciocínio | `reasoning` no delta; ao reenviar, `reasoning` do assistente é aceito como pensamento anterior; sem assinatura | sdk ollama/ollama@v0.40.21 `openai/openai.go:651` | não verificado em produção |
| Erro | `{"error":{"message","type","param":null,"code":null}}`, `type` `api_error` exceto 400/404; cabeçalhos `x-request-id`, `x-cloud-trace-context`; sem cabeçalhos de cota | sdk ollama/ollama@v0.40.21 `openai/openai.go:258` | sonda 2026-12-07: POST sem credencial, corpo `{"model":"gemma4:31b",...,"max_tokens":1}` → 401 `{"error":{"message":"Unauthorized","type":"api_error","param":null,"code":null}}` |

#### GET /api/balance e GET /api/usage (nativo, sem protocolo base)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, `Authorization: Bearer`; balance sem parâmetros; usage `range` obrigatório-padrão (`24h`, `7d`, `30d`), `group_by=model`, `scope=self\|team` | openapi ollama/ollama@e0e73013 `docs/openapi.yaml:2172`, `:2246` | não verificado em produção |
| Resposta | ver "Cotas, créditos e saldo" | idem | não verificado em produção |
| Erro | `{"error":"<texto>"}`; 429 com `Retry-After` | idem | sonda 2026-12-07: GET sem credencial nos dois → 401 `{"error":"invalid credentials"}`, `cache-control: private, no-store` |

## Como o Thinker implementa hoje

- Autenticação: chave de API colada, modo `token`, sem prefixo (`packages/shared/src/subscription/configs.ts:227`); só assinatura na UI (`packages/frontend/src/services/providers.ts:539`); link de criação da chave `packages/frontend/src/services/provider-api-key-urls.ts:22`.
- Inferência: `https://ollama.com` (`packages/backend/src/common/constants/ollama.ts:5`) + `/v1/chat/completions`, `Authorization: Bearer`, formato `openai` com `stream_options.include_usage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:716`, `:126`, `:128`).
- Decisões (System One): `/v1/systemone`, timeout 10 s (`provider-endpoints.ts:1063`); preço de `clef` semeado (`packages/backend/src/model-prices/provider-price-seeds.ts:156`, `packages/backend/src/model-discovery/provider-model-fetcher.service.ts:927`).
- Listagem: `GET /api/tags` com Bearer, ids sem `:latest`, preço 0 no descobrimento, qualidade 2 (`provider-model-fetcher.service.ts:1678`, `parseOllama` `:932`, `parseOllamaCloud` `:942`).
- Preço, capacidades e contexto: models.dev `ollama-cloud` é autoritativo para preço e capacidades (`packages/backend/src/database/models-dev-sync.service.ts:49`), com remoção de tag `:preview`/ano (`:565`); `maxContextWindow: 128000` é o fallback (`configs.ts:234`).
- Parâmetros removidos: `user`, `n`, `logit_bias`, `logprobs`, `top_logprobs`, `tool_choice` (`packages/backend/src/routing/proxy/param-policy.ts:304`); `thinking` removido (`packages/backend/src/routing/proxy/provider-client-converters.ts:152`, `:162`). `response_format` segue no pedido.
- Modelo sem prefixo de fornecedor preservado (`packages/backend/src/routing/proxy/model-prefix.ts:43`).
- Cota: ver item 7 de "Cotas, créditos e saldo" (`quota-reset.ts:693`, `documented-adapters.ts:92`).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/ollama.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/quota/poll/documented-adapters.ts`
- `packages/backend/src/quota/poll/quota-poller.service.ts`

Outros arquivos que citam `ollama-cloud`: `packages/backend/src/model-discovery/model-capabilities.ts`, `packages/backend/src/routing/proxy/provider-client-converters.ts`, `packages/backend/src/routing/proxy/model-prefix.ts`, `packages/backend/src/routing/decisions/local-decision-profiles.ts`, `packages/shared/src/decision-capabilities.ts`, `packages/shared/src/provider-urls.ts`, `packages/shared/src/providers.ts`, `packages/frontend/src/components/ProviderIcon.tsx`, `packages/frontend/src/services/playground-store.ts`, `packages/cli/src/provider-catalog.gen.ts`.
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): Os erros de limite e de saldo esfriam a conexão inteira (G8 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET https://ollama.com/api/balance` com a chave da conexão: franquia inclusa, janelas de sessão/semana dos planos antigos e saldo comprado. No mínimo 1 min entre consultas (limite de 10 req/min). Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `tool_choice`, `user`, `n`, `logit_bias`, `logprobs` não suportados em `/v1/chat/completions` seguiam no pedido. | providers | [#338](https://github.com/patrickbrandao/thinker/issues/338) | resolvida (param-policy.ts:304) |
| G2 | oportunidade | Descobrimento grava preço 0. | providers | — | resolvida (preço via models.dev `ollama-cloud`, models-dev-sync.service.ts:49) |
| G3 | oportunidade | `/v1/messages` nativo permitiria passthrough Anthropic sem conversão; exige `anthropic-version` e Bearer. | providers | — | aberta |
| G4 | oportunidade | Concorrência 3 (Pay as you go/Pro) ou 10 (Max/Team) com fila finita; limitar paralelismo por conexão evitaria rejeições. Código da rejeição desconhecido. | backend-dev | — | aberta |
| G5 | degradação | Pricing cobra DeepSeek (`deepseek-v4-pro`, `deepseek-v4.1-flash`) em dobro das 12:00 às 18:00 UTC em dias úteis; models.dev só traz a tarifa fora de pico e sem `tiers`, então o Thinker subestima o custo em 50% no pico. O Thinker já entende faixas de horário (`models-dev-sync.service.ts:86`). | providers | [#651](https://github.com/patrickbrandao/thinker/issues/651) | aberta |
| G6 | oportunidade | `GET /api/balance` (mesma chave, 10/min) dá créditos incluídos/comprados, período e janelas legadas com `resets_at`; o Thinker não consulta e usa cooldown fixo de 1 h no limite mensal. Usar para painel de cota e para cooldown até `period.until`/`resets_at`. | backend-dev | — | resolvida em 8f032632 (#670, `documented-adapters.ts:92`) |
| G7 | oportunidade | `GET /api/usage?group_by=model` permite reconciliar custo estimado com o cobrado. | backend-dev | — | aberta |
| G8 | oportunidade | Limites de sessão/semana/mês e saldo zerado são da conta, mas o cooldown é por modelo (`proxy-fallback.service.ts:1138`): cada outro modelo da mesma conexão falha uma vez antes de esfriar. Para Ollama Cloud, esfriar a conexão inteira nesses textos (exceto `not included in your free usage`, que é por modelo). | backend-dev | — | resolvida em e6e5667a (#668, `quota-reset.ts:693`) |
| G9 | oportunidade | Doc diz que modelos cloud não suportam structured outputs; `response_format` segue no pedido. Se é rejeitado (400) ou ignorado `(não confirmado)`; se rejeitado, vira degradação. | providers | — | aberta |

## Histórico

- 2026-11-03: primeira revisão completa (docs oficiais, pricing, releases até v0.40.14). G1 a G4 registradas; issue #338 aberta para G1.
- 2026-12-07: revisão com foco em cotas (releases até v0.40.21, clone em `tmp/fontes/ollama`). Achados: endpoints `/api/balance` e `/api/usage` (documentados desde 2026-10, ausentes na revisão anterior), textos de erro 402/429, preço por token no pricing, `/api/tags` público, catálogo com 27 modelos. `### Formato na rede` escrito (doc + sonda). G1 e G2 marcadas resolvidas; G5 a G9 novas (issue #651 para G5). Mapa de fontes `ollama` criado.
- 2026-12-09: revisão periódica (corte 2026-12-07). Fonte sem mudanças: pricing, docs cloud e catálogo (`/api/tags`, 27 modelos) iguais; v0.40.22-rc1 sem efeito no cloud. Código do Thinker: G6 resolvida (#670, consulta de `/api/balance`) e G8 resolvida (#668, cooldown na conexão). Abertas: G3, G4, G5 (#651), G7, G9.
