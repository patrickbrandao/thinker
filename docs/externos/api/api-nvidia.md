---
id: api-nvidia
categoria: api
entidade: NVIDIA NIM
agente: api-nvidia
thinker_ids: [nvidia]
revisado_em: 2026-12-09
versao_observada: integrate.api.nvidia.com 2026-12-09 (sonda /v1/models) + teste com chave 2026-11-30
---

# NVIDIA NIM (acesso por API)

Especificação mantida pelo agente `api-nvidia` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

Endpoints hospedados pela NVIDIA (API Catalog, build.nvidia.com) em `https://integrate.api.nvidia.com`, chave `nvapi-...` em `Authorization: Bearer`. **Só OpenAI Chat Completions é utilizável**: `/v1/messages` existe mas devolve `404 model not found` para todo modelo, e `/v1/responses` e `/v1/completions` não existem. Streaming, uso, ferramentas (inclusive paralelas) e embeddings seguem o formato OpenAI. O provedor `nvidia` do Thinker (formato `openai`) está correto; não há necessidade de tipo de provedor próprio. O acesso gratuito é para prototipação, pesquisa e testes, via Developer Program; uso em produção exige NVIDIA AI Enterprise ou self-host.

Em 2026-11-30 o mantenedor testou com uma chave temporária de teste (curl direto, sem gravação pelo Thinker). Esses itens aparecem como `teste com chave 2026-11-30` na coluna "Ao vivo".

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| NIM API docs (índice de modelos por provedor) | <https://docs.api.nvidia.com/nim/reference/llm-apis> | 2026-12-09 (`updatedAt` 2026-10-23, sem mudança; sem auth, limites nem erros; só índice de modelos) |
| Quickstart | <https://docs.api.nvidia.com/nim/docs/api-quickstart> | 2026-11-04 (o modelo do exemplo, `meta/llama-3.1-8b-instruct`, foi aposentado em 2026-08-26) |
| Visão do produto / termos | <https://docs.api.nvidia.com/nim/docs/product> | 2026-11-04 |
| Model catalog | <https://build.nvidia.com/models> | 2026-11-04 (109 modelos; a página mostra 100) |
| Referência NIM self-hosted (LLM) | <https://docs.nvidia.com/nim/large-language-models/latest/api-reference.html> | 2026-11-04 (só índice de tópicos acessível) |
| API hospedada (teste com chave; sonda) | `https://integrate.api.nvidia.com/v1/*` | teste com chave 2026-11-30; sonda `GET /v1/models` 2026-12-09 |
| NVIDIA NIM FAQ (fórum, post oficial) | <https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317> | 2026-12-07 (post de 2024-09-11; limites variam por modelo; ver na conta) |
| Resposta da equipe sobre fim dos créditos | <https://forums.developer.nvidia.com/t/cannot-find-the-amount-of-credits-left-on-nim-api/337051> | 2026-12-07 (resposta de 2025-06-24) |
| Aviso do fórum sobre aumento de limite | <https://forums.developer.nvidia.com/t/api-rate-limit-increase-is-not-granted-by-requesting-it-here/368420> | 2026-12-07 (2026-04-29 / 2026-05-13) |
| Agente/cliente oficial | — | sem agente próprio (NVIDIA não publica CLI/agente de código que consuma esta API) |

## Contrato

### Endpoints e protocolos

Testado em 2026-11-30 com chave:

| Rota | Resultado |
|---|---|
| `POST /v1/chat/completions` | 200, formato OpenAI |
| `GET /v1/models` | 200, formato OpenAI, **responde mesmo sem credencial** |
| `POST /v1/embeddings` | 200 com modelos de embedding (ex.: `nvidia/nemotron-3.5-embed-1b`, aceita `input_type`) |
| `POST /v1/messages` | 404 `{"error":{"message":"model not found","type":"not_found_error"},"type":"error"}` para todos os modelos testados, com `Authorization: Bearer` ou `x-api-key` + `anthropic-version`. A rota existe (envelope Anthropic), mas não serve nenhum modelo |
| `POST /v1/responses`, `/v1/completions`, `/v1/messages/count_tokens` | 404 `404 page not found` (texto puro) |

- Base URL única, sem regiões. Auth: `Authorization: Bearer nvapi-...` (confirmado).
- Alguns modelos são só container baixável (exigem NVIDIA AI Enterprise) e não rodam no endpoint hospedado.
- Cabeçalhos de resposta: `x-request-id`; nas inferências também `nvcf-reqid` e `nvcf-status: fulfilled`. Nenhum cabeçalho de rate limit observado (inferência 2026-11-30; `GET /v1/models` sem credencial em 2026-12-07 e 2026-12-09 trouxe só `date`, `content-type`, `vary: Origin, Authorization`, `x-request-id`).

### Modelos

- Listagem: `GET /v1/models` → `{object:"list", data:[{id, object:"model", created, owned_by}]}`. Em 2026-11-30 devolveu 30 ids; em 2026-12-07 (sonda sem credencial) 32. Novos: `perplexity-ai/pplx-decider-v1.3` (modelo de decisão; o NIM baixável expõe um endpoint de "decisions", não de chat, segundo o [NGC](https://catalog.ngc.nvidia.com/orgs/nim/perplexity-ai/containers/pplx-decider-v1.2/-); chat não confirmado), `thinkingmachines/inkling-2-small` (chat multimodal, contexto até 1M nas receitas NGC, não confirmado no hospedado) e `nvidia/nemotron-3.5-content-safety` (guard). Em 2026-12-09 (sonda) 33: novo `thinkingmachines/inkling-2-mini` (MoE 26,4B/3,4B ativos, entrada texto+imagem, saída texto, lançado em 2026-11-20 segundo [guia NIM](https://docs.nvidia.com/nim/large-language-models/get-started/advanced/get-started-inkling-2-mini); chat no hospedado não confirmado). `created` é um valor fixo e sem significado (`735790403`) em todos.
- Ids contêm `/` (`<org>/<modelo>`).
- A lista mistura chat com não-chat. Em 2026-11-30: chat (`nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/nemotron-3.5-bolt-e4b`, `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`, `moonshotai/kimi-k3.1-pro`, `z-ai/glm-5.3-flash`, `minimaxai/minimax-m3.1-flash`, `mistralai/mistral-large-4-1t-a52b`, `google/gemma-3-12b-it`, `google/gemma-3-4b-it`, `stepfun-ai/step-5-preview`, `poolside/laguna-xs-2.1`, `nvidia/cosmos-reason2-8b`), código (`bigcode/starcoder2-15b`, chat não testado), embeddings (`*embed*`, `snowflake/arctic-embed-l`, `nvidia/nvclip`), safety/guard, PII (`fastino/gliner2-pii`), detector, calibração (`nvidia/ising-calibration-1.5-31b`) e tradução (`nvidia/riva-translate-4b-instruct-v2`).
- Modelos aposentados continuam aceitos pela rota e respondem **HTTP 410** (ver "Limites e erros"). Ex.: `meta/llama-3.1-8b-instruct`, fim de vida em 2026-08-26.

### Capacidades

- **Reasoning**: Nemotron 3.5 e Kimi K3.1 raciocinam por padrão e devolvem o texto em `message.reasoning_content` (delta `reasoning_content` em stream). O raciocínio consome `max_tokens`: com limite baixo, `content: null` e `finish_reason: "length"`. `chat_template_kwargs: {"enable_thinking": false}` desliga o raciocínio no Nemotron (teste com chave 2026-11-30); outros modelos não testados.
- **Ferramentas**: `tools`, `tool_choice: "auto"` e chamadas paralelas funcionam no Nemotron 3.5 Lightning (teste com chave 2026-11-30).
- Visão, saída estruturada, contexto máximo: variam por modelo (não confirmado).
- Caching: `usage.prompt_tokens_details.cached_tokens` presente (0 nos testes); semântica de cobrança não documentada.

### Streaming e uso

- SSE só com `data:`, chunks `chat.completion.chunk`, terminador `data: [DONE]`.
- `stream_options.include_usage: true` é respeitado: chunk final com `choices: []` e `usage`.
- `usage`: `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens` (este conta dentro de `completion_tokens`).

### Preços

Os endpoints hospedados são gratuitos para membros do Developer Program, só para protótipo/pesquisa/testes. Não há tabela de preços por token pública. Licença AI Enterprise para self-host em produção: a partir de US$ 4.500 por GPU por ano (página do produto, 2026-11-04). O Thinker depende do models.dev (`nvidia`) para preço e capacidades.

### Limites e erros

- Chave inválida: não observado diretamente, porque a sonda sem chave caiu num modelo aposentado e devolveu 410 antes da checagem de auth (não confirmado: 401 esperado).
- **410 Gone** para modelo aposentado, corpo `application/problem+json`: `{type:"about:blank", title:"Gone", status:410, detail:"The model '<id>' has reached its end of life on <ISO date> and is no longer available."}`.
- **Latência/fila**: `z-ai/glm-5.3-flash` não respondeu em 120 s em duas tentativas seguidas (2026-11-30), sem status nem corpo. Outros modelos responderam em poucos segundos. Esperar filas longas no plano gratuito.
- Limites de taxa: ver "Cotas, créditos e saldo". 429 não provocado pelo mantenedor; corpo relatado pela comunidade `{"status":429,"title":"Too Many Requests"}` (não confirmado).
- **Conta sem acesso**: relatos de 403 `Authorization failed` em `/v1/chat/completions` com `/v1/models` em 200, e 404 `Not found for account` para modelos específicos (fórum, 2026-05 a 2026-09; não confirmado). Nenhum dos dois se resolve sozinho em minutos.

### Cotas, créditos e saldo

**1. Modelo de cobrança/limite.** Não há cobrança nem saldo no endpoint hospedado: é uma avaliação gratuita do Developer Program, só para protótipo/pesquisa/testes (FAQ oficial, 2024-09-11). O antigo sistema de créditos (1.000 na inscrição, até 5.000 com e-mail corporativo, expiração em 30 dias) foi **removido no início de 2025**, segundo a equipe NVIDIA ([fórum, 2025-06-24](https://forums.developer.nvidia.com/t/cannot-find-the-amount-of-credits-left-on-nim-api/337051)). Hoje só existe limite de taxa por minuto, que "varia por modelo e com o número de usuários concorrentes" e é exibido na página da conta em build.nvidia.com (FAQ). O valor padrão relatado é **40 RPM** por conta, sem forma oficial de aumento no tier gratuito ([fórum, 2026-04-29](https://forums.developer.nvidia.com/t/api-rate-limit-increase-is-not-granted-by-requesting-it-here/368420); número não publicado em doc, não confirmado). Sem janela diária/mensal, sem TPM publicado. Produção exige NVIDIA AI Enterprise (fora do escopo deste endpoint).

**2. Endpoints de consulta.** Nenhum. Não existe endpoint documentado nem conhecido que, com a chave `nvapi-`, devolva limite ou uso; o próprio limite só aparece na UI da conta (build.nvidia.com, menu do canto superior direito), sob login de sessão NVIDIA. Não há cliente oficial cujo código revele endpoint interno. `GET /v1/models` não traz limites.

**3. Cabeçalhos de inferência.** Nenhum `x-ratelimit-*` nem `retry-after` observado em respostas 200 (teste com chave 2026-11-30). Em 429 não há captura; relatos de comunidade não mostram cabeçalhos (não confirmado).

**4. Erros de cota/saldo.**

| Situação | Status / corpo | Reset | Fonte |
|---|---|---|---|
| Limite por minuto | 429 no estilo problem+json `{status:429, title:"Too Many Requests"}`, sem `retry-after` conhecido | implícito: janela de 1 min | fórum 2026-07 (não confirmado) |
| Créditos (legado, pré-2025) | 402 `{status:402, title:"Payment Required", detail:"Account '<id>': Cloud credits expired - Please contact NVIDIA representatives"}` | nenhum | fórum 2024-12 (não confirmado; sistema removido) |
| Conta/chave sem autorização | 403 `Authorization failed` | nenhum (regerar chave) | fórum 2026-05 (não confirmado) |
| Modelo fora da conta | 404 `Not found for account` | nenhum | fórum 2026-09 (não confirmado) |
| Modelo aposentado | 410 `problem+json` com `detail` e data de fim de vida | permanente | teste com chave 2026-11-30 |

Não há distinção entre "janela esgotada" e "rate limit": só existe o rate limit por minuto.

**5. Terceiros.** Nenhuma ferramenta conhecida (CodexBar, ccusage, plugins de quota do OpenCode, LiteLLM, OmniRoute) lê cota da NVIDIA; consistente com a ausência de endpoint.

**6. Recomendação para o Thinker.** Não há saldo nem janela para monitorar. O máximo possível é: (a) contagem local de requisições por minuto por chave, comparada a um teto configurável (padrão sugerido 40) para exibir uso e, opcionalmente, espaçar/desviar antes do 429; (b) leitura passiva do 429 como cooldown curto, que o Thinker já faz. Riscos: o teto real varia por modelo e carga, então a contagem local é só estimativa; nenhum risco de ToS na leitura, mas o tráfego via gateway de terceiros em produção contraria o uso "só protótipo" dos termos.

**7. O que o Thinker já faz.** Qualquer status ≥ 400 dispara fallback (`packages/backend/src/routing/proxy/fallback-status-codes.ts:1-3`). Um 429 gera cooldown da rota com `retry-after` ou, sem ele (caso NVIDIA), o padrão de 15 s, teto 5 min (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:207`, `:1062-1102`). Um 402 vira cooldown de cota de 1 h (`proxy-fallback.service.ts:1069-1077`, `:213`); o corpo NVIDIA "Cloud credits expired" não casa com `QUOTA_EXHAUSTED_RE`, mas o status 402 basta (`packages/backend/src/routing/proxy/quota-reset.ts:23-24`). 403/404/410 não geram cooldown e são tentados de novo a cada pedido. O playground repassa cabeçalhos `x-ratelimit-*`/`ratelimit-*` (`packages/backend/src/playground/playground-response-headers.ts:18`), irrelevante aqui. Não há painel de cota para `nvidia`.

### Formato na rede

#### POST /v1/chat/completions (diferenças em relação a [OpenAI Chat Completions](api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Campos OpenAI. Extra aceito: `chat_template_kwargs` (ex.: `{enable_thinking:false}`) | doc <https://docs.api.nvidia.com/nim/reference/llm-apis> (2026-11-04) | teste com chave 2026-11-30 |
| Resposta | `message` traz `refusal: null` e, em modelos de raciocínio, `reasoning_content` (string). `id` no formato `chatcmpl-<uuid>`; `logprobs: null` em cada choice | — | teste com chave 2026-11-30 |
| Uso | Igual ao OpenAI, com `prompt_tokens_details.cached_tokens` e `completion_tokens_details.reasoning_tokens` sempre presentes | — | teste com chave 2026-11-30 |
| Stream | `data:`-only SSE, `[DONE]`. Primeiro delta já traz `role` junto com o texto. Usage num chunk final com `choices: []` quando `include_usage` | — | teste com chave 2026-11-30 |
| Ferramentas | Ids `call-<uuid>` (hífen, não `call_`). Várias chamadas em `message.tool_calls[]` no mesmo turno. Com corte por `length`, a última chamada pode vir com `arguments: "{}"` | — | teste com chave 2026-11-30 |
| Raciocínio | `reasoning_content` em texto puro, sem assinatura; nada precisa ser reenviado | — | teste com chave 2026-11-30 |
| Erro | Modelo aposentado: 410 `application/problem+json` (`type`, `title`, `status`, `detail`), não o envelope `{error:{...}}` do OpenAI. Rota inexistente: 404 texto puro `404 page not found`. Rate limit: 429 `{status, title:"Too Many Requests"}` no mesmo estilo problem+json, sem `retry-after` conhecido | fórum NVIDIA 2026-07 para o 429 (não confirmado) | sonda 2026-11-30 (410 sem credencial), teste com chave 2026-11-30; 429 não verificado em produção |

#### POST /v1/messages (Anthropic Messages)

Não utilizável: 404 `not_found_error` para todos os modelos (teste com chave 2026-11-30). Não rotear tráfego Anthropic para cá.

## Como o Thinker implementa hoje

- Base `https://integrate.api.nvidia.com`, formato `openai`, cabeçalhos Bearer (`openaiHeaders`), path `/v1/chat/completions` e uso em stream via `openaiStreamUsage` (`packages/backend/src/routing/proxy/provider-endpoints.ts:246`, `:567-573`).
- Descoberta: `https://integrate.api.nvidia.com/v1/models`, Bearer, `parseOpenAIDedupedById` (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1574-1577`).
- Filtro de não-chat por regex: `flux|cosmos|detector|gliner|calibration|embed|retriever|parse|tts|translate|safety|guard|reward|nvclip|vila|neva` (`provider-model-fetcher.service.ts:527-528`). Contra a lista de 2026-12-09, deixa passar `bigcode/starcoder2-15b` e `perplexity-ai/pplx-decider-v1.3` (modelo de decisão) e remove `nvidia/cosmos-reason2-8b`, que é VLM de chat.
- Ids com `/` não são cortados (`packages/backend/src/routing/proxy/model-prefix.ts:40`).
- Chave: `keyPrefix` vazio, `minKeyLength: 20`, placeholder `nvapi-...`, aliases `nvidia-nim`, `nvidia nim`, `nvidianim`, `nim` (`packages/shared/src/providers.ts:379-389`). Link para gerar chave: `https://build.nvidia.com/settings/api-keys` (`packages/frontend/src/services/provider-api-key-urls.ts:20`).
- Preço/capacidades via models.dev (`packages/backend/src/database/models-dev-sync.service.ts:42`); streaming habilitado (`model-capabilities.ts:30`). Nenhum preço em `known-model-prices.ts`.
- Qualquer status ≥ 400 dispara fallback (`packages/backend/src/routing/proxy/fallback-status-codes.ts:2`), então o 410 de modelo aposentado cai para o próximo da rota. 429 sem `retry-after` gera cooldown de 15 s; 402 gera cooldown de 1 h (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:207-215`, `:1062-1102`).
- Nemotron via OpenRouter tem tratamento próprio, sem relação com este endpoint (`provider-client-converters.ts:167-176`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/model-prefix.ts`
- `packages/backend/src/routing/proxy/fallback-status-codes.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/routing/proxy/provider-client-converters.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts` (cooldown de 429/402)
- `packages/backend/src/routing/proxy/quota-reset.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | oportunidade | Verificar com chave real: cabeçalho de auth, forma do `/models`, limites de taxa, parâmetros rejeitados e uso em stream | providers | — | resolvida em 2026-11-30 (teste com chave; só o 429 segue sem verificação) |
| G2 | oportunidade | Filtro de não-chat não cobre ASR (`parakeet`, `asr`) | providers | — | descartada (a lista de 2026-11-30 não traz modelos ASR) |
| G3 | oportunidade | Filtro de não-chat: `cosmos` remove `nvidia/cosmos-reason2-8b` (VLM de chat); `bigcode/starcoder2-15b` e `perplexity-ai/pplx-decider-v1.3` (modelo de decisão, 2026-12-07) passam sem chat confirmado. Ajustar o regex (ex.: `cosmos-(?!reason)`, `decider`) se um desses incomodar | providers | — | aberta |
| G4 | oportunidade | Cota: não há endpoint nem cabeçalho de limite; só RPM por conta (~40, não publicado). O Thinker poderia contar requisições/min por chave `nvidia` localmente e mostrar uso contra um teto configurável, ou espaçar antes do 429. Hoje só reage ao 429 com cooldown de 15 s (`proxy-fallback.service.ts:207`, `:1095-1100`) | backend-dev | — (oportunidade de monitoramento; sem issue nesta rodada) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão (docs públicas). As páginas de referência não trazem auth, limites, parâmetros nem preços; contrato majoritariamente "(não confirmado)". Nenhuma issue aberta.
- 2026-11-30: teste com chave temporária do mantenedor (curl direto). Confirmado: Bearer, só Chat Completions utilizável (`/v1/messages` 404 para todo modelo; sem Responses), `/v1/models` público, stream com `include_usage`, ferramentas paralelas, `reasoning_content`, 410 `problem+json` para modelo aposentado, fila longa no GLM 5.3 Flash. G1 resolvida, G2 descartada, G3 aberta. "Formato na rede" preenchido.
- 2026-12-07: revisão + rodada de cotas. Sonda `GET /v1/models` sem credencial: 32 ids (novos `pplx-decider-v1.3`, `inkling-2-small`, `nemotron-3.5-content-safety`), sem cabeçalho de limite. Nova subseção "Cotas, créditos e saldo": créditos removidos em 2025 (equipe NVIDIA), só RPM por conta (~40, comunidade), sem endpoint de consulta nem cabeçalhos; erros 429/402/403/404 documentados a partir do fórum (não confirmados). G3 ampliada, G4 nova (oportunidade, sem issue). Sem agente próprio.
- 2026-12-09: revisão periódica (corte 2026-12-07). Sonda `GET /v1/models` sem credencial: 33 ids (novo `thinkingmachines/inkling-2-mini`, passa no filtro de não-chat), cabeçalhos inalterados, sem limite. Página de referência sem mudança (`updatedAt` 2026-10-23). Referências de linha do código atualizadas. Nenhuma lacuna nova; G3 e G4 seguem abertas, sem issue.
