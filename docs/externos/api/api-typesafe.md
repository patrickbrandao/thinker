---
id: api-typesafe
categoria: api
entidade: TypeSafe AI (System One)
agente: api-typesafe
thinker_ids: [typesafe]
revisado_em: 2026-12-09
versao_observada: OpenAPI 0.2.0 (api.typesafe.ai/openapi.json) + docs.typesafe.ai 2026-12-09 + typesafe-sdk 0.7.6 (PyPI) + @typesafe-ai/sdk 0.7.0 (npm)
---

# TypeSafe AI (System One, acesso por API)

Especificação mantida pelo agente `api-typesafe` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

API de decisões estruturadas, não de chat: `POST https://api.typesafe.ai/v1/systemone` recebe um `state` e um mapa de perguntas tipadas (`noul`, `choice`, `score`, `box`) e devolve respostas com probabilidades e confiança. Modelo único (Jev): `jev-1.14.0` e `jev-1.13.0`, aliases `jev-latest` e `jev-preview` (ambos apontam para `jev-1.14.0`). Cobra só tokens de entrada (US$ 0,042 por 1M); saída grátis. Pay-as-you-go self-serve, plano Custom para limites maiores. Sem streaming, sem ferramentas, sem endpoint público de saldo ou de uso; limites por organização em tokens/s e requisições/s, visíveis só no console.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| OpenAPI | <https://api.typesafe.ai/openapi.json> (Swagger em `/docs`, ReDoc em `/redoc`) | 0.2.0, 2026-12-09 |
| Docs (índice) | <https://docs.typesafe.ai/llms.txt>, `llms-full.txt` | 2026-12-09 |
| Modelos, contexto, limites de taxa, aliases | <https://docs.typesafe.ai/models.md> | 2026-12-09 |
| Regras de pedido e erros | <https://docs.typesafe.ai/api/errors.md> | 2026-12-07 |
| Changelog do modelo | <https://docs.typesafe.ai/changelog.md> | Jev 1.14 (2026-10-14), sem entrada nova em 2026-12-09 |
| Preços | <https://typesafe.ai/pricing> | 2026-12-07 |
| SDK Python | PyPI `typesafe-sdk`, repo <https://github.com/typesafe-ai/typesafe-sdk-python> | 0.7.6 (2026-11-25), ainda a última em 2026-12-09 |
| SDK JS/TS | npm `@typesafe-ai/sdk` | 0.7.0 (2026-10-14), ainda a última em 2026-12-09 |
| Console (chaves, limites, playground) | <https://console.typesafe.ai> (`/keys`, `/rate-limits`) | atrás de login e Cloudflare; não lido |
| Mapa de fontes | sem agente próprio (só SDKs e uma "Agent skill" em markdown) | n/a |

## Contrato

### Endpoints e autenticação

- Base: `https://api.typesafe.ai` (o SDK aceita `TYPESAFE_BASE_URL`). Sem regiões documentadas. Fonte: SDK Python 0.7.6 `typesafe_sdk/constants.py`.
- Autenticação: `Authorization: Bearer <chave>` (OpenAPI `securitySchemes.HTTPBearer`). Variável do SDK: `TYPESAFE_API_KEY`. Formato da chave não documentado.
- Rotas (as únicas da OpenAPI 0.2.0): `POST /v1/systemone` e `GET /v1/models`. Ambas exigem chave (sonda 2026-12-07: sem chave dá 403).
- Cabeçalhos opcionais de pedido: `TypeSafe-Danger-Zone-Images: true` (obrigatório para `assets` ou perguntas `box`), `TypeSafe-Danger-Zone-Long-Context: true` (sobe os dois limites de contexto para 262k). O SDK envia ainda `User-Agent: typesafe-sdk/<versão>`, `X-TypeSafe-SDK: typesafe-sdk/<versão>`, `X-TypeSafe-Runtime` e, em tentativas repetidas, `X-TypeSafe-Retry-Count` (SDK Python 0.7.6 `_core/transport.py:143-147`, `_core/constants.py:17-19`). Nenhum é exigido pelo servidor (não confirmado).
- Resposta: sempre `x-typesafe-request-id` (`req_` + 32 hex; sonda 2026-12-07). Servido atrás de Cloudflare.

### Modelos

| Id | Aponta para | Perguntas | Entrada | Contexto | Preço |
|---|---|---|---|---|---|
| `jev-1.14.0` | (versão) | choice, score, noul, box | texto, PNG/JPEG | 64k por pedido / 32k por pergunta; 262k/262k com long-context | US$ 0,042/1M entrada, saída 0 |
| `jev-1.13.0` | (versão) | choice, score, noul | texto, PNG/JPEG | idem | idem |
| `jev-latest` | `jev-1.14.0` | conforme alvo | | | |
| `jev-preview` | `jev-1.14.0` (sem build preview no momento) | conforme alvo | | | |

- `GET /v1/models` → `{"models":[{name, description, release_date}]}`. Hoje **lista só os aliases**; ids versionados são aceitos mesmo sem aparecer (docs `models.md`, 2026-12-07).
- A resposta traz `model` com o id versionado que respondeu, mesmo quando o pedido usou alias.
- Imagens no `state`, em `instructions` ou em `criteria` funcionam também na 1.13; `box` só na 1.14 (changelog 2026-10-14).
- Sem retirada anunciada.

### Capacidades e regras do pedido

- `choice`: `criteria` com 1 a 255 opções. `score`: `criteria` lista ordenada de 1 a 10 níveis (índice = nota, começando em 0). `noul`: `criteria` opcional `{true, false}`. `box`: só `instructions`. `instructions`, `criteria` e `state` aceitam string, objeto ou array (OpenAPI 0.2.0).
- Número de perguntas por pedido ilimitado, desde que caiba nos dois limites de contexto.
- Corpo: até 32 MiB (comprimido e descomprimido), UTF-8 sem BOM, aninhamento até 64 níveis em `state`/`instructions`/`criteria`, só números finitos. `Content-Encoding` `gzip`, `x-gzip` ou `zstd` (janela ≤ 8 MiB), uma camada só. `multipart/form-data` com a primeira parte `request` (JSON) e uma parte por imagem referenciada por `assets.<nome>.part` (docs `api/errors.md`, OpenAPI).
- Sem streaming, sem ferramentas, sem raciocínio, sem cache de prompt.

### Erros

| HTTP | Significado | Classe |
|---|---|---|
| 400 | regra de pedido violada; `max_tokens_exceeded` = acima do contexto | não retentar |
| 401 | chave ausente ou inválida (segundo a doc) | chave ruim |
| 403 | **observado** para chave ausente, com `detail.error_type: "authentication_error"` (sonda 2026-12-07); chave inválida não verificada | chave ruim |
| 413 | corpo acima de 32 MiB | reduzir |
| 415 | `Content-Encoding` não suportado ou mais de uma camada | não retentar |
| 422 | validação Pydantic: `{"detail":[{loc, msg, type, input?, ctx?}]}` | não retentar |
| 429 | limite de taxa da organização (tokens/s ou req/s) | retentar com backoff, honrar `retry-after` |
| 529 | sobrecarga da TypeSafe | retentar com backoff |

- 400 tem `detail` string ou objeto. Fonte: docs `api/errors.md` e OpenAPI 0.2.0 (`HTTPBadRequestError`, `HTTPValidationError`).
- SDKs retentam 408, 429 e 5xx (2 tentativas extras, backoff 0,5 s dobrando até 5 s, orçamento 30 s) e honram `retry-after-ms` e `retry-after` (segundos ou data HTTP). Timeout padrão do SDK Python: 10 s por operação (SDK Python 0.7.6 `_core/retry.py:64`, `_core/errors.py:16-37`, docs `sdk/python/api/constants.md`).

### Cotas, créditos e saldo

**Modelo de cobrança.** Pay-as-you-go self-serve: US$ 0,042 por 1M tokens de entrada, saída grátis, mesmo preço para texto, imagem e long-context; plano Custom (vendas) com limites maiores, ZDR, BAA e SSO (<https://typesafe.ai/pricing>, 2026-12-07). Se o pay-as-you-go é pré-pago com créditos ou fatura pós-paga não está documentado (não confirmado). Sem tier gratuito publicado. Sem janelas de cota (5 h, diária etc.).

**Limites.** Por organização, em tokens por segundo e requisições por segundo; os valores só aparecem no console em `https://console.typesafe.ai/rate-limits`; acima de qualquer um dá 429 (docs `models.md`, 2026-12-07). Nenhum valor numérico publicado.

| Mecanismo | Endpoint ou cabeçalho | Credencial | Campos | Reset | Documentado | Fonte |
|---|---|---|---|---|---|---|
| Uso por pedido | corpo `usage` de `POST /v1/systemone` | a mesma chave | `input_tokens` (cobrável), `output_tokens` (grátis) | n/a | sim | OpenAPI 0.2.0 `Usage` |
| Espera após 429/529 | `retry-after`, `retry-after-ms` | n/a | segundos / ms | relativo | sim (SDK) | SDK Python 0.7.6 `_core/errors.py:16` |
| Limites da organização | console `/rate-limits` | login no console | tokens/s, req/s | n/a | só existe na UI | docs `models.md` |
| Saldo, créditos, gasto | nenhum endpoint público | n/a | n/a | n/a | não | OpenAPI 0.2.0 tem só 2 rotas; SDKs só chamam essas 2 |
| Cabeçalhos `x-ratelimit-*` | não observados | n/a | n/a | n/a | não | sonda 2026-12-07 (só em 403); SDKs não leem |

- **Erros de cota/saldo:** só 429 (limite de taxa) e 529 (sobrecarga) são documentados. Não há código documentado para saldo zerado (402 ou similar), nem corpo com horário de reset; o reset vem apenas de `retry-after`/`retry-after-ms`, quando presente.
- **Terceiros:** nenhum leitor de cota da TypeSafe encontrado (CodexBar, ccusage e afins não cobrem). Agregadores que revendem Jev (OpenRouter, Requesty, Kilo, OpenCode, Command Code) têm saldo próprio; ver os dossiês deles.
- **Recomendação para o Thinker:** nada a monitorar por polling. O que dá: (1) contar localmente `usage.input_tokens × 4,2e-8` como gasto (já feito pelos preços semeados); (2) ler passivamente `retry-after`/`retry-after-ms` nos 429/529 para o cooldown (já feito); (3) se a TypeSafe passar a responder 402 ou um `error_type` de saldo, tratar como cota esgotada (G3). Não raspar o console: exige sessão de navegador, fica atrás de Cloudflare e não é API.
- **O que o Thinker já faz:** `parseDecisionRetryAfterMs` lê `retry-after-ms` e `retry-after` com teto de 60 s (`packages/backend/src/routing/decisions/decision-error-mapper.ts:140`); 429 rotaciona chave e esfria a rota, 529 só retenta (`decision-error-mapper.ts:302`, `:318`); o caminho de decisões não usa `parseQuotaSignal` (`packages/backend/src/routing/proxy/quota-reset.ts:117`, usado só em `proxy-fallback.service.ts:1072` para chat), então um 402 cairia no ramo genérico sem cooldown (`decision-error-mapper.ts:350-362`). Sem painel de saldo para a TypeSafe.

### Formato na rede

A TypeSafe não serve nenhum protocolo base: a estrutura completa fica aqui.

#### POST /v1/systemone (TypeSafe System One)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | JSON `{model, state, questions:{<nome>:{type:"noul"\|"choice"\|"score"\|"box", instructions?, criteria?}}, assets?:{<nome>:{type:"image", format:"png"\|"jpg"\|"jpeg", data_base64? \| part?}}}`; `model` e `state` e `questions` (≥ 1) obrigatórios. Não há prompt de sistema. Multipart: parte `request` (JSON) primeiro, depois uma parte binária por imagem | openapi api.typesafe.ai 0.2.0 `SystemOneRequest`, `Asset` (2026-12-07) | não verificado em produção |
| Resposta | `{model, answers:{<nome>: Answer}, usage}`; `Answer` discriminada por `type`: `noul {noul}`, `choice {choice, confidence, probabilities:{opção:p}}`, `score {score, confidence, legend, ...}`, `box {box:{top,bottom,left,right}, confidence\|null}`. Sem `finish_reason` | openapi 0.2.0 `SystemOneResponse`, `Answer` | não verificado em produção |
| Uso | `usage {input_tokens, output_tokens}`; o SDK JS 0.7.0 aceita contagens `null` | openapi 0.2.0 `Usage`; changelog SDK JS 0.7.0 | não verificado em produção |
| Stream | n/a (só síncrono) | openapi 0.2.0 | não verificado em produção |
| Ferramentas | n/a | openapi 0.2.0 | n/a |
| Raciocínio | n/a | openapi 0.2.0 | n/a |
| Erro | `{"detail": string \| object \| [ValidationError]}`; auth: `{"detail":{"error_type":"authentication_error","message":"..."}}` com HTTP 403; cabeçalhos `x-typesafe-request-id` e, em 429/529, `retry-after`/`retry-after-ms` | doc docs.typesafe.ai/api/errors.md (2026-12-07); sdk typesafe-sdk 0.7.6 `_core/errors.py` | sonda 2026-12-07: `POST` sem chave, corpo trivial → 403, corpo acima, `x-typesafe-request-id: req_…` |

#### GET /v1/models (TypeSafe)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | sem corpo; Bearer obrigatório | openapi 0.2.0 | sonda 2026-12-07: sem chave → 403 `authentication_error` |
| Resposta | `{"models":[{name, description, release_date:"YYYY-MM-DD"}]}`; hoje só aliases | openapi 0.2.0 `ModelMetadataList`; doc models.md (2026-12-07) | não verificado em produção |
| Erro | igual ao de `/v1/systemone` | sonda 2026-12-07 | sonda 2026-12-07 |

## Como o Thinker implementa hoje

- Cadastro: `packages/shared/src/providers.ts:515` (id `typesafe`, aliases `typesafe-ai`/`typesafe ai`, prefixo OpenRouter `typesafe`, sem prefixo de chave, mínimo 10 caracteres). Elegibilidade de decisões nativa `typesafe_systemone` em `packages/shared/src/decision-capabilities.ts:157`.
- Endpoint de decisões: `TYPESAFE_BASE_URL = https://api.typesafe.ai` (`packages/backend/src/routing/proxy/provider-endpoints.ts:47`); entrada em `DECISION_PROVIDER_ENDPOINTS` (`:903`) com `/v1/systemone`, Bearer + `Content-Type` (`openaiHeaders`) e `timeoutMs: 3_000`. Também há entrada em `PROVIDER_ENDPOINTS` (`:482`) com formato `openai`, mas o chat com ids Jev é rejeitado (`packages/backend/src/routing/proxy/proxy.service.ts:899`, exceto `typesafe/jev-router`). Não envia `User-Agent`/`X-TypeSafe-SDK` próprios.
- Codec System One: valida `choice` 1..255 e `score` 1..10 (`packages/backend/src/routing/decisions/decision-dialects/systemone.codec.ts:263`, `:296`); lê e repassa `TypeSafe-Danger-Zone-Images` e `-Long-Context` (`:341`, `:611-617`).
- Ingresso drop-in: `POST /v1/systemone`, `POST /typesafe/v1/systemone` e `GET /typesafe/v1/models` (`packages/backend/src/routing/decisions/decisions.controller.ts:42-50`); middleware de corpo com gzip/x-gzip/zstd, teto 32 MiB e `x-typesafe-request-id` próprio (`packages/backend/src/common/middleware/systemone-body.middleware.ts:197-214`, montado em `packages/backend/src/main.ts:250-257`). `GET /v1/models` responde no formato TypeSafe quando o chamador é um SDK TypeSafe (`packages/backend/src/routing/proxy/proxy.controller.ts:209`, `:330`; `decision-proxy.service.ts:413`). Classificação do SDK por `X-TypeSafe-SDK`/`User-Agent` em `packages/backend/src/routing/proxy/caller-classifier.ts:49-103`.
- Erros: `extractDecisionUpstreamErrorMessage` lê `detail` string, array Pydantic ou objeto (só `detail.code`, não `detail.error_type`) (`packages/backend/src/routing/decisions/decision-error-mapper.ts:80-127`); 401 rotaciona e esfria, 403 não (`:274`, `:287`); 429 rotaciona e esfria; 529 só retenta (`:302`, `:318`). Uma retentativa com espera ≤ 1 s (`packages/backend/src/routing/decisions/decision-proxy.service.ts:1026-1050`).
- Descoberta: `GET https://api.typesafe.ai/v1/models` com Bearer (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1668`); `parseTypeSafe` (`:1431`) fixa `jev-1.14.0`, `jev-1.13.0`, `jev-latest`, `jev-preview` (`:1423`) com contexto 65 536, US$ 4,2e-8/token de entrada, saída 0, entrada texto+imagem, e acrescenta nomes vivos extras.
- Preços de decisão: `DECISION_PRICE_SEEDS.typesafe` a US$ 0,042/1M, saída 0 (`packages/backend/src/model-prices/provider-price-seeds.ts:128`). Normalização de slugs `typesafe/…`, `~typesafe/…` (`packages/backend/src/routing/proxy/model-prefix.ts:7`).
- Dashboard: tile em `packages/frontend/src/services/providers.ts:630`; link da chave `https://console.typesafe.ai/keys` (`packages/frontend/src/services/provider-api-key-urls.ts:28`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/proxy.service.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/decisions/decision-dialects/systemone.codec.ts`
- `packages/backend/src/routing/decisions/decision-error-mapper.ts`
- `packages/backend/src/routing/decisions/decision-proxy.service.ts`
- `packages/backend/src/routing/decisions/decisions.controller.ts`
- `packages/backend/src/common/middleware/systemone-body.middleware.ts`
- `packages/backend/src/main.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-prices/provider-price-seeds.ts`
- `packages/frontend/src/services/providers.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | A TypeSafe respondeu 403 com `detail.error_type: "authentication_error"` para chave ausente (sonda 2026-12-07; a doc diz 401). O Thinker não lê `detail.error_type` e trata 403 como permissão, sem rotação nem cooldown (`decision-error-mapper.ts:102`, `:287`). Se chave revogada também der 403, a rota segue usando a chave morta. Sugestão: `error_type` vira `code`; `authentication_error` se trata como 401. | `backend-dev` | [#611](https://github.com/patrickbrandao/thinker/issues/611) | aberta |
| G2 | degradação | Timeout fixo de 3 s para a TypeSafe (`provider-endpoints.ts:903`), enquanto o SDK oficial usa 10 s por operação e a doc avisa que Jev fica mais lento com pedidos longos; pedidos long-context (até 262k) ou com imagens podem estourar. Sugestão: subir o timeout quando houver `TypeSafe-Danger-Zone-*` ou o corpo for grande. Não confirmado: precisa medir latência real. | `backend-dev` | sem issue (precisa de medição ao vivo) | aberta |
| G3 | oportunidade | Caminho de decisões não reconhece esgotamento de saldo: 402 cai no ramo genérico (502, sem cooldown) e `parseQuotaSignal` não é usado ali, ao contrário do chat. A TypeSafe não documenta 402, mas agregadores que servem Jev (OpenCode, OpenRouter) devolvem. | `backend-dev` | sem issue (monitoramento; ver relatório) | aberta |

## Histórico

- 2026-12-01: versão inicial do dossiê, fora do formato padrão (sem bookkeeping nem "Como o Thinker implementa hoje").
- 2026-12-07: revisão completa no formato padrão (OpenAPI 0.2.0, docs, SDK Python 0.7.6 e JS 0.7.0, sondas sem credencial). Corrigido: `jev-preview` aponta para `jev-1.14.0`; `GET /v1/models` exige chave e lista só aliases; `score` tem 1 a 10 níveis; limites de taxa em tokens/s e req/s por organização. Nova seção "Cotas, créditos e saldo". Registradas G1 (#611), G2 e G3.
- 2026-12-09: revisão periódica. Sem mudanças: OpenAPI 0.2.0 idêntica (só `/v1/models` e `/v1/systemone`), changelog ainda em Jev 1.14, models.md sem alteração, SDK Python 0.7.6 e JS 0.7.0 continuam os últimos. Código do Thinker sem mudança no caminho TypeSafe; G1 (#611) segue aberta (`decision-error-mapper.ts:102-107` ainda lê só `detail.code`; 403 sem rotação em `:287`).
