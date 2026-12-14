---
id: api-groq
categoria: api
entidade: Groq
agente: api-groq
thinker_ids: [groq]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09 (changelog até 2026-09-21; groq-typescript v1.6.0, groq-python v1.7.0)
---

# Groq (acesso por API)

Especificação mantida pelo agente `api-groq` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

API compatível com OpenAI (Chat Completions e Responses) em `https://api.groq.com/openai/v1`, chave `gsk_...` em `Authorization: Bearer`. Catálogo self-serve enxuto: gpt-oss 120b/20b/safeguard e Qwen 3.8 27B; os Llama 3.x e MiniMax/Muse ficaram só para Enterprise. Preços dos gpt-oss subiram (cerca de 2x) desde 2026-11-04. Cobrança pós-paga (fatura mensal com limiares progressivos); não há endpoint de saldo ou uso por API key, só cabeçalhos `x-ratelimit-*` em toda resposta. Uma lacuna de degradação aberta (preços semeados antigos, G4); 429 diário, spend limit e leitura passiva dos `x-ratelimit-*` já estão no Thinker.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs (aceitam sufixo `.md`) | <https://console.groq.com/docs/overview> | 2026-12-09 |
| Compatibilidade OpenAI | <https://console.groq.com/docs/openai> | 2026-12-07 |
| Models (+ páginas `/docs/model/<id>` com preço de cache) | <https://console.groq.com/docs/models> | 2026-12-09 |
| Deprecations | <https://console.groq.com/docs/deprecations> | 2026-12-09 (última entrada 2026-09-21) |
| Rate limits (abas Free / Developer) | <https://console.groq.com/docs/rate-limits> | 2026-12-07 |
| Errors | <https://console.groq.com/docs/errors> | 2026-12-07 |
| Spend limits | <https://console.groq.com/docs/spend-limits> | 2026-12-07 |
| Billing FAQs | <https://console.groq.com/docs/billing-faqs> | 2026-12-07 |
| Prompt caching | <https://console.groq.com/docs/prompt-caching> | 2026-12-07 |
| API reference | <https://console.groq.com/docs/api-reference> | 2026-12-07 |
| Changelog | <https://console.groq.com/docs/changelog> | 2026-12-09 (última entrada 2026-09-21) |
| SDK TypeScript | <https://github.com/groq/groq-typescript> | v1.6.0 (`6de8d02`; última release em 2026-12-09) |
| SDK Python | <https://github.com/groq/groq-python> | v1.7.0 (última release em 2026-12-09) |
| Repositório do changelog (RSS) | <https://github.com/groq/groq-changelog> | commit de 2026-11-16 (entradas até 2026-09-21) |
| Pricing | <https://groq.com/pricing> | 2026-12-07 (página institucional sem valores; preços vêm das páginas de modelo) |

Sem agente/CLI próprio com fonte pública: não há mapa em `docs/externos/fontes/`.

## Contrato

### Endpoints e protocolos

- Base URL: `https://api.groq.com/openai/v1` (única; o cabeçalho `x-groq-region` mostra o PoP que atendeu, ex. `bra`, `dls`). Auth: `Authorization: Bearer gsk_...` (doc openai, 2026-12-07; sonda 2026-12-07).
- Chat Completions (`/chat/completions`) e Responses API (texto e imagem, estado, function calling) (doc openai).
- Áudio: transcrição/tradução (`vtt`/`srt` não suportados; arquivo até 100 MB), TTS Orpheus. Batch (50% de desconto) e Flex (`service_tier: "flex"`) só no Developer plan.
- Parâmetros que dão 400: `logprobs`, `logit_bias`, `top_logprobs`, `messages[].name`, `n` diferente de 1. `temperature: 0` vira `1e-8` (doc openai).
- `reasoning_effort`: Qwen 3.8 aceita `none` (padrão), `low`, `medium`, `high`; gpt-oss aceita `low`, `medium` (padrão), `high`; valor fora do conjunto dá 400 (openapi embutida em docs/rate-limits, 2026-12-07; sdk groq-typescript@v1.6.0 `src/resources/chat/completions.ts:2029`).

### Modelos

`GET /openai/v1/models`: formato OpenAI (`id`, `object`, `created`, `owned_by`) mais `context_window`, `max_completion_tokens`, `active` e às vezes `input_modalities`/`output_modalities` (doc api-reference, 2026-12-07). Sem chave responde 401 (sonda 2026-12-07).

Produção (docs/models, 2026-12-07):

| Id | Contexto | Saída máx. | US$/1M entrada / cache / saída |
|---|---|---|---|
| `openai/gpt-oss-120b` | 131072 | 65536 | 0,33 / 0,17 / 0,71 |
| `openai/gpt-oss-20b` | 131072 | 65536 | 0,17 / 0,09 / 0,36 |
| `llama-3.1-8b-instant` | 131072 | 131072 | Enterprise ("contact sales") |
| `llama-3.3-70b-versatile` | 131072 | 32768 | Enterprise ("contact sales") |
| `whisper-large-v3` / `-turbo` | n/a | n/a | US$0,111 / US$0,04 por hora |

Preview: `qwen/qwen3.8-27b` (131072/16384; 0,80/4,00, sem preço de cache; imagem até 20 MB), `openai/gpt-oss-safeguard-20b` (131072/65536; 0,17/0,09/0,36), `meta-llama/llama-prompt-guard-2-22m|86m` (512; 0,03 e 0,04), `canopylabs/orpheus-v1-english` (US$22/1M caracteres) e `-arabic-saudi` (US$40/1M caracteres); Enterprise: `minimaxai/minimax-m2.7` (196608/131072), `meta-models/muse-spark-open` (131072/131072).

Desligamentos já ocorridos (docs/deprecations): `groq/compound`, `groq/compound-mini` 2026-09-21; `qwen/qwen3.6-27b` 2026-09-14 (-> `qwen/qwen3.8-27b`); `llama-3.1-8b-instant` e `llama-3.3-70b-versatile` 2026-08-16 para free/developer (seguem para Enterprise com contrato; por isso a página de modelos ainda os lista); `qwen/qwen3-32b`, `meta-llama/llama-4-scout-17b-16e-instruct` 2026-07-17; anteriores conforme a página. Pedido a modelo desligado retorna erro com `code` `model_decommissioned`; outros códigos de acesso: `model_not_found`, `model_terms_required`, `model_permission_blocked...` (changelog 2026-09-21).

### Capacidades

GPT-OSS: raciocínio, busca no navegador e execução de código (ferramentas do Groq). Qwen 3.8: multimodal (visão), modos thinking/instruct, tools, JSON mode (deprecations, 2026-12-07). Prompt caching automático: 50% de desconto na entrada em cache; tokens em cache não contam nos limites de taxa; Batch não acumula o desconto de cache (doc prompt-caching).

### Streaming e uso

SSE padrão OpenAI. Uso: `usage.prompt_tokens_details.cached_tokens`, `usage.completion_tokens_details.reasoning_tokens`, mais tempos `queue_time`, `prompt_time`, `completion_time`, `total_time` (sdk groq-typescript@v1.6.0 `src/resources/completions.ts`). No stream o SDK tipa o uso dentro de `x_groq.usage` do chunk final; `stream_options` existe na OpenAPI mas oculto (não confirmado se `usage` também vem no topo com `include_usage`).

### Preços

Tabela acima (páginas `/docs/model/<id>`, 2026-12-07). Cache: metade do preço de entrada. Batch: 50% em todos os tokens. Modelos Enterprise sem preço público.

### Limites e erros

- Limites por organização e por modelo: RPM, RPD, TPM, TPD, ASH, ASD; algumas organizações também ITPM/OTPM. Vale o primeiro atingido. Valores na seção de cotas abaixo.
- 401 `invalid_api_key` (sonda); 400 parâmetro não suportado ou `blocked_api_access` (spend limit); 404 modelo; 413 corpo grande; 422 semântico; 424 MCP remoto; 429 limite de taxa (com `retry-after`); 498 capacidade Flex esgotada (retentável); 499 cancelado pelo cliente (só nos logs); 500/502/503 não são cobrados (doc errors).

### Cotas, créditos e saldo

**Modelo de cobrança.** Free Plan: sem cartão, só limites de taxa por modelo. Developer Plan: pós-pago, fatura mensal em atraso, com cobranças progressivas na primeira vez que o uso acumulado cruza US$1, 10, 100, 500, 1.000 (Índia: 1, 10 e depois a cada 100); cobrança mínima US$0,50. Créditos promocionais ocasionais (hackathons), sem saldo consultável por API (doc billing-faqs, 2026-12-07). Spend Limit opcional (só pago, dono da org): teto mensal em USD, reinicia no dia 1, gasto atualizado com atraso de 10-15 min (doc spend-limits).

**Limites publicados (doc rate-limits, 2026-12-07; "pode haver exceções"; os exatos ficam em `console.groq.com/settings/limits`):**

| Modelo | Free RPM / RPD / TPM / TPD | Developer RPM / RPD / TPM |
|---|---|---|
| `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b` | 30 / 1K / 8K / 200K | 1K / 500K / 250K |
| `openai/gpt-oss-safeguard-20b` | 3 / 1K / 2K / 200K | 1K / 500K / 150K |
| `meta-llama/llama-prompt-guard-2-22m|86m` | 30 / 14,4K / 15K / 500K | 100 / 50K / 30K |
| `canopylabs/orpheus-*` | 10 / 100 / 1,2K / 3,6K | 250 / 100K / 50K |
| `whisper-large-v3` | 20 / 2K, ASH 7,2K, ASD 28,8K | 300 / 200K, ASH 200K, ASD 4M |
| `whisper-large-v3-turbo` | 20 / 2K, ASH 7,2K, ASD 28,8K | 400 / 200K, ASH 400K, ASD 4M |

O Developer não publica TPD (sem teto diário de tokens). O Markdown da página só exporta a aba Free com o rótulo "Developer plan"; os valores Developer vêm da segunda tabela do HTML e batem com a coluna "Rate limits (Developer plan)" de docs/models.

**Endpoints de consulta.** Não há endpoint documentado de saldo, gasto ou limite que aceite a API key. Uso e gasto ficam só no console (`/dashboard/usage`, `/settings/limits`, `/settings/billing/limits`), com sessão web; nenhum cliente oficial com fonte pública lê esses dados. Não investigado endpoint interno do console (exigiria login; fora do escopo).

**Cabeçalhos da inferência** (doc rate-limits): em toda resposta (sucesso e erro de limite), `x-ratelimit-limit-requests` / `x-ratelimit-remaining-requests` / `x-ratelimit-reset-requests` (sempre RPD, reset em duração Go como `2m59.56s`) e `x-ratelimit-limit-tokens` / `x-ratelimit-remaining-tokens` / `x-ratelimit-reset-tokens` (sempre TPM, ex. `7.66s`). `retry-after` (segundos) só em 429. Valores refletem o modelo pedido (não confirmado). RPM, TPD, ITPM/OTPM e gasto não aparecem em cabeçalho. Não vêm no 401 (sonda 2026-12-07). Em stream chegam nos cabeçalhos HTTP iniciais (não confirmado).

**Erros de cota.**
- Limite de taxa: 429 + `retry-after`; corpo `{error:{message, type, code:"rate_limit_exceeded"}}` com `type` `tokens`/`requests` e mensagem "Rate limit reached for model `<id>` in organization `<org>` service tier `on_demand` on tokens per day (TPD): Limit N, Used N, Requested N. Please try again in 7m12.5s." (não confirmado: [discourse](https://meta.discourse.org/t/ai-exceeds-llm-token-thresholds-randomly-and-unpredictably/402334/4), [aider#3265](https://github.com/Aider-AI/aider/issues/3265)). A janela (RPM/RPD/TPM/TPD) só aparece no texto.
- Spend limit atingido: 400, código `blocked_api_access`, até o dia 1 do mês (doc spend-limits).
- Flex sem capacidade: 498 (não é cota).
- Não há 402 documentado.

**Terceiros.** Guias e plugins só reproduzem a doc de cabeçalhos; nenhum endpoint de saldo encontrado (não confirmado).

**Recomendação.** (1) Leitura passiva dos `x-ratelimit-*` de cada resposta do Groq, por chave e modelo: RPD restante e reset (útil sobretudo no Free, 1K/dia), TPM restante; sem custo e sem risco de ToS. (2) Classificar o 429 diário (mensagem com "per day") como cota esgotada com reset do `retry-after`/"try again in" (G5) e `blocked_api_access` como cota mensal (G6). (3) Gasto mensal: só por contagem local de custo do Thinker com preços corretos (G4); não há API. Riscos: valores dos cabeçalhos são por modelo e organização (várias chaves da mesma org compartilham); o 429 sem formato documentado pode mudar.

### Formato na rede

#### POST /openai/v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Rejeita com 400 `logprobs`, `top_logprobs`, `logit_bias`, `messages[].name`, `n≠1`. Extras: `reasoning_format` (`hidden`/`raw`/`parsed`, exclusivo com `include_reasoning`), `reasoning_effort` (valores por modelo, ver acima), `service_tier` (`auto`/`on_demand`/`flex`/`performance`), `seed`, `debug` | doc openai (2026-12-07); sdk groq/groq-typescript@v1.6.0 `src/resources/chat/completions.ts:1966-2073` | não verificado em produção |
| Resposta | Extras: `x_groq: {id:"req_...", seed?, debug?, usage?:{dram_cached_tokens, sram_cached_tokens}}`, `usage_breakdown`, `service_tier`; `message.reasoning` (com `reasoning_format: parsed`), `message.executed_tools` (ferramentas do Groq). `finish_reason`: `stop`/`length`/`tool_calls`/`function_call` | sdk groq-typescript@v1.6.0 `src/resources/chat/completions.ts:85-320` | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`, mais `queue_time`, `prompt_time`, `completion_time`, `total_time` (segundos) | sdk groq-typescript@v1.6.0 `src/resources/completions.ts`; doc prompt-caching | não verificado em produção |
| Stream | SSE `data:` + `[DONE]`. `x_groq` no primeiro chunk (`id`) e no final (`id`, `seed`, `usage`); `x_groq.error` (string) quando o stream para antes; `delta.reasoning`, `delta.executed_tools`. Uso no topo com `stream_options.include_usage`: (não confirmado) | sdk groq-typescript@v1.6.0 `src/resources/chat/completions.ts:383-454, 970-1005` | não verificado em produção |
| Ferramentas | `parallel_tool_calls` aceito; resultado via `role:"tool"` + `tool_call_id`. Formato do id: (não confirmado) | sdk groq-typescript@v1.6.0 `src/resources/chat/completions.ts:525, 2010` | não verificado em produção |
| Raciocínio | Campo `reasoning` (não `reasoning_content`) na mensagem e no delta quando `parsed`; com `raw` vem em `<think>` no `content`; nada a reenviar entre turnos (não confirmado) | sdk groq-typescript@v1.6.0 `src/resources/chat/completions.ts:316-320, 2035` | não verificado em produção |
| Erro | `{error:{message, type, code}}` (`code` presente: `invalid_api_key`, `rate_limit_exceeded`, `blocked_api_access`, `model_decommissioned`...). Cabeçalhos `x-request-id: req_<26 chars>`, `x-groq-region`. Status próprios 498 (Flex) e 499 | doc errors (2026-12-07); doc spend-limits | sonda 2026-12-07: POST sem chave, `{"model":"openai/gpt-oss-20b",...,"max_tokens":1}` -> 401, corpo `{"error":{"message":"Invalid API Key","type":"invalid_request_error","code":"invalid_api_key"}}`, sem `x-ratelimit-*` |

#### POST /openai/v1/responses (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

Pendente: o Thinker não roteia Responses para o Groq; só se sabe que aceita texto e imagem, estado e function calling (doc openai, 2026-12-07). Não verificado em produção.

#### GET /openai/v1/models

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | `{object:"list", data:[{id, object:"model", created, owned_by, active, context_window, max_completion_tokens, input_modalities?, output_modalities?}]}` | doc api-reference (2026-12-07) | sonda 2026-12-07: sem chave -> 401 `invalid_api_key` |

## Como o Thinker implementa hoje

- Base `https://api.groq.com/openai`, formato `openai`, Bearer, uso em stream via `stream_options` (`packages/backend/src/routing/proxy/provider-endpoints.ts:429-435`).
- Descoberta: `https://api.groq.com/openai/v1/models` com `parseGroq`, que lê `id`, `context_window` e modalidades (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:661-677`, `:1513-1517`). Filtro de não-chat `compound|prompt-guard|orpheus` (`:513-523`).
- Política de parâmetros remove `logprobs`, `top_logprobs`, `logit_bias`, `n≠1`, `messages[].name` (`packages/backend/src/routing/proxy/param-policy.ts:315-330`).
- Ids com `/` não são cortados (`packages/backend/src/routing/proxy/model-prefix.ts:33`).
- Chave: prefixo `gsk_`, mínimo 50, `openRouterPrefixes: []` (`packages/shared/src/providers.ts:216-233`).
- Preços semeados (valores de 2026-11-04, sem `cacheRead`): 120b 0,15/0,60; 20b e safeguard 0,075/0,30; Qwen 3.8 0,80/4,00 (`packages/backend/src/model-prices/provider-price-seeds.ts:102-108`); models.dev como outra fonte (`packages/backend/src/database/models-dev-sync.service.ts:46`).
- Cotas e cooldown: `groqRule` classifica 400 `blocked_api_access` como `groq_spend_limit` (escopo conexão, até o dia 1 UTC) e 429 com "per day"/`(RPD)`/`(TPD)` como `groq_daily` (escopo modelo, reset por "try again in" ou `x-ratelimit-reset-requests`) (`packages/backend/src/routing/proxy/quota-reset.ts:494-509`, `:721`; desde v0.48.5). Outros 429 seguem o cooldown curto pelo `retry-after` (`packages/backend/src/routing/proxy/proxy-fallback.service.ts`).
- Leitura passiva: `x-ratelimit-*` de toda resposta, balde de requisições rotulado diário e de tokens por minuto (`packages/backend/src/quota/quota-header-reader.ts:249`; desde v0.49.0); retrato por conexão em `provider_quota_snapshots`, painel **Quota** da conexão. Sem consulta ativa: o Groq não tem endpoint de saldo, e o poller não tem adaptador para ele (`packages/backend/src/quota/poll/`).
- `max_completion_tokens` do `/models` continua ignorado por `parseGroq` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:662-677`).
- Decisions: Groq marcado sem API nativa (`packages/shared/src/decision-capabilities.ts:418-423`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/param-policy.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/fallback-status-codes.ts`
- `packages/backend/src/playground/playground-response-headers.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/quota/quota-header-reader.ts`
- `packages/backend/src/quota/poll/` (sem adaptador Groq)


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `logprobs`, `top_logprobs`, `logit_bias`, `n>1`, `messages[].name` seguem no pedido e dão 400 | providers | [#413](https://github.com/patrickbrandao/thinker/issues/413) | resolvida (param-policy.ts) |
| G2 | degradação | contexto e saída máxima do `/models` não são lidos | providers | [#414](https://github.com/patrickbrandao/thinker/issues/414) | resolvida (contexto lido; `max_completion_tokens` ainda ignorado) |
| G3 | degradação | sem preços Groq; custo dependia do models.dev | providers | [#415](https://github.com/patrickbrandao/thinker/issues/415) | resolvida (provider-price-seeds.ts) |
| G4 | degradação | Preços subiram em 2026-12 (120b 0,33/0,71; 20b e safeguard 0,17/0,36) e há preço de cache (0,17; 0,09); seeds têm os valores antigos sem `cacheRead` (`provider-price-seeds.ts:102-108`). Atualizar e incluir `cacheRead` | providers | [#603](https://github.com/patrickbrandao/thinker/issues/603) | aberta |
| G5 | degradação | 429 por janela diária (RPD/TPD) do Free é tratado como burst: cooldown limitado a 5 min. Reconhecer `rate_limit_exceeded` + "per day" em `quota-reset.ts` e usar `retry-after`/"try again in" com teto de 24 h (confirmar corpo com captura) | backend-dev | [#612](https://github.com/patrickbrandao/thinker/issues/612) | resolvida em v0.48.5 (`groqRule`, quota-reset.ts:494) |
| G6 | degradação | Spend limit (400 `blocked_api_access`) não esfria a rota: cada pedido tenta o Groq até o dia 1. Incluir em `QUOTA_EXHAUSTED_RE` | backend-dev | [#615](https://github.com/patrickbrandao/thinker/issues/615) | resolvida em v0.48.5 (`groqRule`, quota-reset.ts:495) |
| G7 | oportunidade | Ler passivamente `x-ratelimit-{limit,remaining,reset}-{requests,tokens}` (RPD e TPM) por chave e modelo e mostrar restante/reset no dashboard; nenhum endpoint de saldo existe | backend-dev, frontend-dev | sem issue (plano consolidado de cotas) | resolvida em v0.49.0 (quota-header-reader.ts:249) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs Groq); contrato preenchido; lacunas G1-G3 abertas (#413-#415).
- 2026-12-07: revisão completa + rodada de cotas. Preços dos gpt-oss subiram e ganharam preço de cache; Llama 3.x agora só Enterprise; limites Free e Developer por modelo separados; nova seção "Cotas, créditos e saldo" (sem endpoint de saldo; cabeçalhos RPD/TPM; spend limit `blocked_api_access`); "Formato na rede" preenchido a partir do SDK v1.6.0 e sonda 401. G1-G3 resolvidas; G4-G6 abertas (#603, #612, #615); G7 oportunidade.
- 2026-12-09: revisão periódica. Nenhuma mudança na fonte desde 2026-12-07 (changelog, deprecations, modelos, preços e SDKs iguais). G5 e G6 marcadas resolvidas (v0.48.5), G7 resolvida (v0.49.0); "Como o Thinker implementa hoje" reescrito. G4 (#603) segue aberta.
