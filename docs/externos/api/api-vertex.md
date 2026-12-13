---
id: api-vertex
categoria: api
entidade: Google Vertex AI
agente: api-vertex
thinker_ids: [vertex]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09
---

# Google Vertex AI (acesso por API)

Especificação mantida pelo agente `api-vertex` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Desde 2026-04-22 o Google chama o Vertex AI de **Gemini Enterprise Agent Platform** ("Agent Platform"; a API virou "Agent Platform API"). Host `aiplatform.googleapis.com`, caminhos e ids de API não mudaram; as URLs antigas de docs redirecionam ([blog](https://cloud.google.com/blog/products/ai-machine-learning/introducing-gemini-enterprise-agent-platform), [release notes](https://docs.cloud.google.com/gemini-enterprise-agent-platform/release-notes)).
- O Thinker usa só o formato nativo Gemini (`generateContent` / `streamGenerateContent`) com a chave em `x-goog-api-key`. Dois modos: **express** (chave sozinha, URL global sem projeto) e **projeto** (`project/location` em `region`).
- Localização: além de `global` e das regiões, existem os multirregionais `us` e `eu` em hosts `aiplatform.{us|eu}.rep.googleapis.com`; o Thinker não os aceita (G5, #640). `gemini-4-neon` só existe em `global`, `us`, `eu`.
- Família Gemini 4 nova: `gemini-4-neon`, `-hydrogen`, `-carbon`, `-argon` (+ variantes `-cyber-permissive`). `gemini-3.6-flash` teve a retirada adiada para 2027-01-28 (G6, #645).
- Preço não-global é 10% maior que global (G7, #646).
- Cotas: nada de saldo/limite é consultável com a API key; Cloud Quotas, Cloud Monitoring e Billing Budgets exigem OAuth `cloud-platform` com IAM. Ver "Cotas, créditos e saldo".

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Generative AI docs | <https://cloud.google.com/vertex-ai/generative-ai/docs/overview> (redireciona para docs.cloud.google.com) | 2026-12-09 |
| Release notes (Agent Platform) | <https://docs.cloud.google.com/gemini-enterprise-agent-platform/release-notes> | entrada mais recente 2026-12-07 (lida 2026-12-09) |
| Express mode | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/express-mode/overview> | atualizada 2026-12-07 |
| API keys | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/api-keys> | atualizada 2026-12-07 |
| Localizações | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/locations> | lida 2026-12-09 (sem mudança) |
| Versões e aposentadoria | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions> | lida 2026-12-09 (último lançamento listado 2026-11-23) |
| Gemini 4 Neon | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/4-neon> | atualizada 2026-12-07 |
| Standard PayGo (tiers) | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/standard-paygo> | 2026-12-07 (sem data na página) |
| Priority PayGo | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/priority-paygo> | 2026-12-07 |
| Flex PayGo | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/flex-paygo> | 2026-12-07 (Preview) |
| Provisioned Throughput | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/use-provisioned-throughput> | 2026-12-07 |
| Erro 429 | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/error-code-429> | 2026-12-07 |
| Cotas e limites | <https://docs.cloud.google.com/vertex-ai/generative-ai/docs/quotas> | 2026-12-07 |
| REST `GenerateContentResponse` | <https://docs.cloud.google.com/vertex-ai/docs/reference/rest/v1/GenerateContentResponse> | 2026-12-07 |
| Cloud Quotas API | <https://docs.cloud.google.com/docs/quotas/reference/rest/v1/projects.locations.services.quotaInfos/list> | 2026-12-07 |
| Billing Budgets API | <https://docs.cloud.google.com/billing/docs/reference/budget/rest/v1/billingAccounts.budgets/list> | 2026-12-07 |
| Chaves de API do Google Cloud | <https://docs.cloud.google.com/docs/authentication/api-keys> | 2026-12-07 |
| Claude on Vertex | <https://cloud.google.com/vertex-ai/generative-ai/docs/partner-models/claude> | 2026-11-04 (página genérica; pertence a `api-anthropic`) |
| OpenAI-compatible API | <https://cloud.google.com/vertex-ai/generative-ai/docs/migrate/openai/overview> | 2026-11-04 |
| Pricing | <https://cloud.google.com/vertex-ai/generative-ai/pricing> | 2026-12-09 (extraído do HTML bruto; sem mudança) |
| CodexBar (terceiro, leitura de cota via Monitoring) | `steipete/CodexBar@fb5adb1` `Sources/CodexBarCore/Providers/VertexAI/VertexAIOAuth/VertexAIUsageFetcher.swift` | fb5adb1 (2026-12-07) |

Mapa de código-fonte: sem agente próprio (o Vertex não tem CLI/cliente oficial de código aberto além dos SDKs genéricos `google-genai`).

## Contrato

### Endpoints, localização e autenticação

| Modo | Base | Location no caminho | Fonte |
|---|---|---|---|
| Express | `https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:{generateContent\|streamGenerateContent}` | nenhuma | express-mode, 2026-12-07 |
| Global | `https://aiplatform.googleapis.com/v1/projects/{p}/locations/global/...` | `global` | locations, 2026-12-07 |
| Regional | `https://{loc}-aiplatform.googleapis.com/v1/projects/{p}/locations/{loc}/...` | ex.: `us-central1`, `europe-west4`, `me-central2` | locations, 2026-12-07 |
| Multirregional | `https://aiplatform.{us\|eu}.rep.googleapis.com/v1/projects/{p}/locations/{us\|eu}/...` | `us` ou `eu` | locations, 2026-12-07 |

- Formatos de host conferidos em 2026-12-09 (locations): só esses três; multirregiões documentadas são apenas `us` e `eu`. Regra para `vertex-deployment.ts`: `global` → `aiplatform.googleapis.com`; `us`/`eu` → `aiplatform.{loc}.rep.googleapis.com`; demais → `{loc}-aiplatform.googleapis.com`; o caminho sempre leva `/locations/{loc}`.
- Regiões listadas: `us-west1/4`, `us-central1`, `us-east1/4/5`, `us-south1`, `northamerica-northeast1`, `southamerica-east1`, `europe-west1/2/3/4/6/8/9`, `europe-north1`, `europe-central2`, `europe-southwest1`, `asia-south1`, `asia-southeast1`, `asia-east1/2`, `asia-northeast1/3`, `australia-southeast1`, `me-west1`, `me-central1/2`. Disponibilidade varia por modelo (Gemini 4 Neon: só `global`, `us`, `eu`).
- `global` tem a maior disponibilidade e menos 429; não garante residência de dados. Multirregional mantém o processamento dentro de EUA/UE. Flex PayGo só no `global`.
- Autenticação: `x-goog-api-key: <chave>` (ou query `key`). Express: chave gerada no cadastro (conta `@gmail.com`), sem `DATA_READ` em audit log. Modo projeto com chave "standard" ligada a uma service account (authorization key): age como a service account; só aceita restrição por IP; o Google a recomenda só para testes e ADC/OAuth para produção (api-keys, 2026-12-07; authentication/api-keys).
- Provisioned Throughput aceita chave de API no modo projeto (`.../projects/{p}/locations/{loc}/publishers/google/models/{m}:generateContent?key=...`) (use-provisioned-throughput, 2026-12-07).
- Formato da chave: não documentado ("string criptografada"). O Thinker exige prefixo `AQ.` (não confirmado pela doc).
- **OpenAI-compatível:** existe (Gemini 4 Neon lista "Chat Completions"), mas a página não dá base URL para express; o código do Thinker afirma `RESOURCE_PROJECT_INVALID` em express (não confirmado).
- **Mistral (parceiro):** `{base}/publishers/mistralai/models/{m}:rawPredict` e `:streamRawPredict`, corpo e resposta no formato de chat, com `model` no corpo sem o sufixo `@versão`; cota em `us-central1` e `europe-west4`. Token de acesso OAuth nos exemplos (partner-models/mistral, 2026-12-13).
- **Grok e modelos abertos (`-maas`):** `{base}/endpoints/openapi/chat/completions`, com `base` `https://aiplatform.googleapis.com/v1/projects/{p}/locations/global` no exemplo; `model` é `editora/modelo` (`openai/gpt-oss-120b-maas`); SSE termina em `[DONE]`. Cada modelo precisa ser habilitado no Model Garden. O prefixo `xai/` do Grok vem do models.dev, a página não o mostra (maas/call-open-model-apis e partner-models/grok, 2026-12-13).
- **Claude (parceiro):** rotas `rawPredict`/`streamRawPredict` não documentadas na página lida (não confirmado). Pertence a `api-anthropic`.

### Modelos

- Listagem: o Thinker usa models.dev (`google-vertex`) mais filtros; não há endpoint de listagem validado para chave de API (não confirmado).
- Express (2026-12-07): cota dinâmica `gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-3.1-pro-preview`, `gemini-3-flash-preview`; 10 RPM `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-image`, `gemini-2.5-flash-lite`. A tabela ainda lista os 2.5 de texto, já aposentados em 2026-10-20; o exemplo da própria página usa `gemini-3.8-flash`, fora da tabela (contradição da doc). Live não é suportado.
- GA 12+ meses (Model versions, 2026-12-07): `gemini-4-argon` (retirada 2027-10-13 ou depois), `gemini-3.8-live` (2027-09-25+), `gemini-3.8-flash` (2027-09-02+), `gemini-3.5-flash-lite` (2027-07-21+), `gemini-3.5-flash` (2027-05-19+), `gemini-3.1-flash-lite` (2027-05-07+), `gemini-3.1-flash-lite-image`, `gemini-3-pro-image`, `gemini-3.1-flash-image`, `gemini-omni-1.2-flash`; `gemini-2.5-flash-image` 2027-03-15; `gemini-live-2.5-flash-native-audio` 2026-12-13; `gemini-2.5-pro/flash/flash-lite` 2026-10-20 (já retirados).
- Disponibilidade curta (sem data de retirada): `gemini-4-neon` (2026-11-18), `gemini-4-neon-cyber-permissive`, `gemini-4-hydrogen` (2026-11-12), `gemini-4-carbon` (2026-11-10), `gemini-4-carbon-cyber-permissive`, `gemini-4-argon-cyber-permissive`, `gemini-3.8-flash-cyber`, `gemini-nano-banana-2.1`. `gemini-3.7-flash` e `gemini-3.6-flash`: retirada **2027-01-28** (a de 3.6 era 2026-11-19); substituto indicado: `gemini-4-hydrogen` (Model versions, lida 2026-12-09).
- Gemini 4 Neon: contexto 1.048.576 (entrada+saída compartilhados), saída até 1M (65.536 por segmento, "long decode" estende); thinking `LOW|MEDIUM|HIGH`(padrão)`|XHIGH`; `thinking_budget` ou `MINIMAL` → 400; temperatura/top_p/top_k fixos (ignorados); só cache implícito (mín. 4.096 tokens, cache durável ligado), cache explícito não suportado (página do modelo, 2026-12-07).

### Capacidades

- Thinking por nível (Gemini 3+/4) ou budget (2.5) via `generationConfig.thinkingConfig`; no compat via `reasoning_effort`.
- Ferramentas (function calling, grounding Search/Maps, code execution, URL context, computer use), visão/áudio/vídeo de entrada, saída estruturada.
- Cache: Gemini 4 só implícito; cache write cobrado a 1,25x da entrada a partir de 2027-01-12 (pricing).

### Streaming e uso

- `:streamGenerateContent?alt=sse` transmite incrementalmente; `:generateContent?alt=sse` responde um evento só (já tratado no Thinker).
- `usageMetadata` no Vertex: `promptTokenCount`, `candidatesTokenCount`, `totalTokenCount`, `toolUsePromptTokenCount`, `thoughtsTokenCount`, `cachedContentTokenCount`, `*TokensDetails` e **`trafficType`** (`ON_DEMAND`, `ON_DEMAND_PRIORITY`, `ON_DEMAND_FLEX`, `PROVISIONED_THROUGHPUT`) (REST v1, 2026-12-07).

### Preços

Pricing lido em 2026-12-07 (USD por 1M tokens; colunas entrada / cache read / cache write, global; **não-global = +10%**):

| Modelo | Entrada | Cache read | Cache write | Saída |
|---|---|---|---|---|
| `gemini-4-neon` (e Cyber) | 3,00 | 0,15 | 3,75 | 15,00 |
| `gemini-4-hydrogen` | 1,50 | 0,075 | 1,875 | 7,50 |
| `gemini-4-carbon` / `-argon` (desde 2026-12-01; antes promo 2,00/10,00) | 4,00 | 0,20 | n/a | 20,00 |
| `gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-3.6-flash` | 0,75 até 2026-12-31, 1,50 a partir de 2027-01-01 | 0,075 → 0,15 | n/l | 3,75 → 7,50 |

- A virada de 2027-01-01 dobra o preço dos Flash 3.6-3.8 (inclusive Priority: 1,35 → 2,70 entrada); o Thinker depende do models.dev refletir isso a tempo (pricing, lido 2026-12-09).
- Interactions API (não usada pelo Thinker): desde 2026-12-07, Preview de instruções de sistema e ferramentas alteradas no meio da conversa (`system_input`, `added_tools`/`removed_tools`) para Gemini 4 (release notes).
- Priority PayGo é mais caro (Neon: 5,40 entrada / 27,00 saída, ~1,8x); Batch/Deferred e Flex com 50% de desconto.
- Gemini 4: saída acima de 32K tokens é cobrada mesmo se a requisição falhar por timeout (desde 2026-11-13).
- Só respostas 200 são cobradas; 4xx/5xx não.
- Grounding com Google Search: 5.000 consultas/mês grátis (Gemini 3 e 4 somados), depois US$ 14 por 1.000.
- Express: 90 dias grátis para novos usuários sem billing; ativar billing remove o limite e a gratuidade.

### Limites e erros

- 429 no PayGo indica disputa de capacidade compartilhada, não cota fixa: tente de novo com backoff exponencial; prefira `global`. Mensagem `Resource exhausted, please try again later.`; com Provisioned Throughput `dedicated`: `Too many requests. Exceeded the Provisioned Throughput.` (error-code-429). PT padrão converte parte dos 429 em 5xx quando abaixo do contratado.
- Erro de autenticação (sonda 2026-12-07): 401 `UNAUTHENTICATED`, `ErrorInfo.reason` `CREDENTIALS_MISSING`, `metadata.service` `aiplatform.googleapis.com`. Chave inválida, billing desligado e fim do trial express: formato não verificado.

### Cotas, créditos e saldo

**Modelo de cobrança.** Pós-pago em fatura do Cloud Billing (USD), sem saldo pré-pago. Express sem billing: trial de 90 dias com cotas fixas (10 RPM nos modelos 2.5; "dinâmica" nos 3.x). Com billing, quatro formas de consumo:

| Opção | Seleção na requisição | Limite | Fonte |
|---|---|---|---|
| Standard PayGo (padrão) | nenhum header | Tier por gasto da organização em 30 dias rolantes: Tier 1 (US$ 10-250) 500K TPM Pro/Neon/Carbon/Argon e 2M TPM Flash/Lite/Hydrogen; Tier 2 (250-2.000) 1M/4M; Tier 3 (2.000-50.000) 2M/10M; Tier 4 (> 50.000) 10M/50M. TPM "burndown-adjusted", por modelo, no endpoint `global`; sem RPM. Acima do limiar o tráfego é servido se houver capacidade, senão 429 | standard-paygo |
| Priority PayGo | `X-Vertex-AI-LLM-Shared-Request-Type: priority` (+ `X-Vertex-AI-LLM-Request-Type: shared` para pular PT) | 10M TPM Pro / 50M TPM Flash por organização; excedente é rebaixado a Standard (`trafficType: ON_DEMAND`) | priority-paygo |
| Flex PayGo (Preview) | `X-Vertex-AI-LLM-Shared-Request-Type: flex`; `X-Server-Timeout` até 30 min | 3.000 QPM por modelo base por projeto; só `global`; sem Gemini 4 | flex-paygo |
| Provisioned Throughput | `X-Vertex-AI-LLM-Request-Type: dedicated` (só PT) ou `shared` (ignora PT); sem header: PT e excedente em PayGo | GSUs contratadas; excesso com `dedicated` → 429 | use-provisioned-throughput |

**Endpoints de consulta.** Nenhum aceita a credencial do Thinker (API key):

| Mecanismo | Endpoint | Credencial | O que devolve |
|---|---|---|---|
| Cloud Quotas | `GET https://cloudquotas.googleapis.com/v1/projects/{p}/locations/global/services/aiplatform.googleapis.com/quotaInfos` | OAuth `cloud-platform` + `cloudquotas.quotas.get` | Limites configurados por métrica/dimensão; não traz uso atual (não confirmado: schema `QuotaInfo` não lido) |
| Cloud Monitoring | `GET https://monitoring.googleapis.com/v3/projects/{p}/timeSeries?filter=metric.type="serviceruntime.googleapis.com/quota/allocation/usage" AND resource.type="consumer_quota" AND resource.label.service="aiplatform.googleapis.com"` (e `.../quota/limit`) | OAuth (gcloud ADC) | Séries de uso e limite por `quota_metric`/`limit_name`/location; usado pelo CodexBar (`VertexAIUsageFetcher.swift:58,70-78` @fb5adb1) (não confirmado na doc do Google) |
| Métricas de PT | Monitoring `aiplatform.googleapis.com/publisher/online_serving/{consumed_token_throughput,dedicated_gsu_limit,token_count,...}` em `PublisherModel`, label `request_type` `dedicated|spillover|shared` | OAuth + `monitoring.viewer` | Consumo de PT; Preview |
| Billing Budgets | `GET https://billingbudgets.googleapis.com/v1/billingAccounts/{id}/budgets` | OAuth `cloud-billing` ou `cloud-platform` + `billing.budgets.list` | Valor e limiares do orçamento; gasto atual não vem no recurso (não confirmado); gasto real só via export do Billing para BigQuery |
| Tier PayGo | só no console (Agent Platform Dashboard) | `roles/aiplatform.viewer` + `roles/billing.viewer` | Tier atual; sem API documentada |

As "authorization keys" (chave ligada a service account) são documentadas só para `aiplatform.googleapis.com` e `generativelanguage.googleapis.com` (authentication/api-keys); as APIs acima listam apenas escopos OAuth. Chamadas de leitura não custam nada, mas exigem service account ou OAuth de usuário, que o Thinker não guarda.

**Cabeçalhos de resposta.** Nenhum `x-ratelimit-*` documentado; a sonda de 2026-12-07 (401) não trouxe cabeçalho de limite. `retry-after` em 429: não verificado. Indicador passivo de consumo: `usageMetadata.trafficType` no corpo (inclusive no último chunk do stream).

**Erros de cota.** 429 `RESOURCE_EXHAUSTED` é contenção transitória (retry com backoff); não há "janela esgotada" com horário de reset no PayGo. Express com cota fixa: 429 após 10 RPM (corpo com `QuotaFailure`/`RetryInfo`: não confirmado). Billing desligado ou fim do trial: 403 `PERMISSION_DENIED` com `ErrorInfo.reason` `BILLING_DISABLED` é o padrão das APIs Google (não confirmado no Vertex). Não existe 402.

**Terceiros.** CodexBar (`vertexai`) usa token OAuth do `gcloud` (ADC) e Cloud Monitoring; o custo vem de logs locais do Claude Code, não do Google. LiteLLM e OmniRoute: sem leitura de cota do Vertex conhecida.

**Recomendação para o Thinker.**
- Com a API key: não há saldo, janela nem % a monitorar por polling. O que dá: (a) leitura passiva de `usageMetadata.trafficType` para saber se a resposta veio de PT (custo marginal zero) ou PayGo (G8); (b) contagem local de TPM por modelo contra o tier informado pelo usuário, só como indicativo (o limiar não é corte rígido); (c) cooldown curto em 429 (já feito); (d) tratar 403 `BILLING_DISABLED` como parada de cobrança (G9).
- Monitorar cota/gasto real exigiria guardar uma credencial de service account com `monitoring.viewer`/`billing.viewer`, um modo de autenticação novo (risco de segurança e escopo); não recomendado agora.

**O que o Thinker faz hoje.**
- Classificação por provedor (desde #668): `vertex` usa a mesma `googleRule` do `gemini` (`packages/backend/src/routing/proxy/quota-reset.ts:709-710`). Marca cota esgotada (escopo modelo) só com `ErrorInfo.reason` em `QUOTA_EXHAUSTED`/`INSUFFICIENT_G1_CREDITS_BALANCE` (`:295,332-333`); `MODEL_CAPACITY_EXHAUSTED` agora vai de propósito para o caminho de rate limit (`:329-331`). Também lê `quotaResetTimeStamp`/`quotaResetDelay`, `RetryInfo.retryDelay` e `QuotaFailure.violations[].quotaId` (`PerDay` → até meia-noite do Pacífico; `PerMinute` → breve) e a mensagem `monthly spending cap` (`:310-342`); essas regras foram escritas para a Gemini API e só disparam no Vertex se o corpo trouxer os mesmos detalhes (não confirmado). O 429 do PayGo sem detalhes cai no cooldown de rate limit: `retry-after` ou 15 s, máximo 5 min (`proxy-fallback.service.ts:207-208`), o certo para contenção.
- Snapshot/polling de cota (#669-#671, `packages/backend/src/quota/`): nenhum adaptador para `vertex`, coerente com a recomendação acima.
- 401/403/429 giram para outra chave do pool (`proxy-fallback.service.ts:216`); só 401 entra na `CredentialRejectionCooldown` de 5 min (`credential-rejection-cooldown.ts:2`); `proxy-fallback.service.ts:223`. Um 403 `BILLING_DISABLED` continua sem regra e seria tentado de novo a cada requisição (G9).
- Não envia headers de Priority/Flex/PT nem lê `trafficType`.

### Formato na rede

#### `POST /v1/publishers/google/models/{model}:generateContent` e `:streamGenerateContent` (express) e `/v1/projects/{p}/locations/{loc}/publishers/google/models/{model}:...` (diferenças em relação a Gemini generateContent)

Protocolo base: [api-gemini, Formato na rede](api-gemini.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Mesmo corpo (`contents`, `systemInstruction`, `tools`, `toolConfig`, `generationConfig`). Caminho com `publishers/google/models/` em vez de `models/`; versões `v1` e `v1beta1`. Headers opcionais de consumo `X-Vertex-AI-LLM-Request-Type`, `X-Vertex-AI-LLM-Shared-Request-Type`, `X-Server-Timeout`. Gemini 4: `thinkingConfig.thinkingBudget` ou nível `MINIMAL` → 400; amostragem ignorada | doc REST v1, priority/flex/PT, 4-neon (2026-12-07) | não verificado em produção |
| Resposta | Mesmo `candidates[]`; extras no topo: `createTime`, `responseId`, `modelVersion`. `finishReason` do Vertex inclui `MODEL_ARMOR`, `IMAGE_*`, `NO_IMAGE`, `MALFORMED_RESPONSE`, `CONTINUATION`, `TOO_MANY_TOOL_CALLS`, `UNEXPECTED_TOOL_CALL`, `SPII`; `blockReason` inclui `MODEL_ARMOR`, `JAILBREAK` | doc REST v1 `GenerateContentResponse` (2026-12-07) | não verificado em produção |
| Uso | `usageMetadata` igual ao base mais `trafficType` (`ON_DEMAND`, `ON_DEMAND_PRIORITY`, `ON_DEMAND_FLEX`, `PROVISIONED_THROUGHPUT`) e `toolUsePromptTokensDetails` | doc REST v1 (2026-12-07) | não verificado em produção |
| Stream | Sem diferenças conhecidas (`?alt=sse`, `data:`-only, uso no último chunk) | doc express-mode (2026-12-07) | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas | — | não verificado em produção |
| Raciocínio | Sem diferenças conhecidas (`thought`, `thoughtSignature`) | — | não verificado em produção |
| Erro | Envelope Google `{error:{code,message,status,details[]}}`. Sem credencial: 401 `UNAUTHENTICATED`, `details[0]` `ErrorInfo{reason:"CREDENTIALS_MISSING", domain:"googleapis.com", metadata:{service:"aiplatform.googleapis.com", method:"google.cloud.aiplatform.v1.PredictionService.GenerateContent"}}`, header `www-authenticate: Bearer realm="https://accounts.google.com/"`, sem cabeçalhos de rate limit (a Gemini API responde 403 no mesmo caso). 429: `RESOURCE_EXHAUSTED` com mensagem de PayGo ou PT | sonda; error-code-429 (2026-12-07) | sonda 2026-12-07: `POST https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.8-flash:generateContent` sem chave, corpo `"x"`, `maxOutputTokens:1` → 401 como descrito |

## Como o Thinker implementa hoje

- **Conta de serviço** (2026-12-13): a conexão aceita o JSON da chave no lugar da chave de API (`routing/cloud-credentials/`), trocado por um token OAuth. Só ela atende os parceiros, que com chave de API não são listados: Claude (`vertex-anthropic`, `rawPredict`/`streamRawPredict`, `anthropic_version: vertex-2023-10-16`), Mistral (`vertex-mistral`) e Grok e os abertos (`vertex-openapi`). A escolha é pelo id (`vertexEndpointKey`). Sem teste ao vivo.

- Express: base `https://aiplatform.googleapis.com/v1beta1`, headers `Content-Type` e `x-goog-api-key`, caminhos `/publishers/google/models/{model}:generateContent|streamGenerateContent`, `format: 'google'` (`packages/backend/src/routing/proxy/provider-endpoints.ts:638-648`). Rota OpenAI-compatível não usada (comentário em `:635-637`). O `?alt=sse` é anexado pelo `provider-client` para todo stream `google`.
- Modo projeto: `parseVertexDeployment(region)` aceita `project/location` com `PROJECT_ID` de 6-30 caracteres e `LOCATION` `global` ou `[a-z]+-[a-z]+\d+` (`packages/backend/src/routing/vertex-deployment.ts:15,21,33-39`); `getVertexBaseUrl` monta `aiplatform.googleapis.com` para `global` e `{loc}-aiplatform.googleapis.com` nos demais, com `/v1/projects/{p}/locations/{loc}` (`:50-55`). Multirregional `us`/`eu` é rejeitado (G5). Resolvido em `forward-endpoint-resolver.ts:132,162-165`. Valor malformado gravado cai em express; na criação, o controller valida e devolve 400 com `Vertex AI needs project/location (for example my-project/us-central1) or express` (`packages/backend/src/routing/provider.controller.ts:191-195`).
- UI: assistente com variantes `vertexExpress` e `vertexProject` (`packages/frontend/src/components/ProviderWizard.tsx:68-71`); regiões `express` e `project` com placeholder `my-project/us-central1` (`packages/frontend/src/services/providers.ts:236-243`); link de chave em `provider-api-key-urls.ts:5`.
- Chave: prefixo `AQ.`, mínimo 40 caracteres (`packages/shared/src/providers.ts:130-141`).
- Descoberta: filtro de não-chat (`provider-model-fetcher.service.ts:508-509`); aposentadorias por data (`:565-574`), com `gemini-3.6-flash` ainda em 2026-11-19 (`:572`, G6) e `gemini-3.7-flash` em 2027-01-28 (`:573`, correto). Catálogo e preços de models.dev `google-vertex` (`models-dev-sync.service.ts:34`), sem dimensão de localização (G7).
- Custo: cache-read sem preço no catálogo estimado a 10% da entrada para ids `vertex` (`packages/backend/src/common/utils/cost-calculator.ts:70`).
- Decisions: Vertex marcado como indisponível (`packages/shared/src/decision-capabilities.ts:359-365`).
- Cotas: ver "O que o Thinker faz hoje" em "Cotas, créditos e saldo".

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/routing/vertex-deployment.ts`
- `packages/backend/src/routing/provider.controller.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/credential-rejection-cooldown.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/common/utils/cost-calculator.ts`
- `packages/backend/src/quota/` (sem adaptador `vertex`)
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/components/ProviderWizard.tsx`
- `packages/frontend/src/services/provider-api-key-urls.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O vertex reutiliza o tradutor `format: 'google'`; valem para ele as lacunas do Gemini API: thinking não vira `thinkingConfig`, `functionResponse` sem id, `thoughtSignature` descartada, `finishReason` novos | providers | #421, #422, #423, #424 (mesma causa, `api-gemini`) | aberta (#421, #423 e #424 resolvidas; falta #422, que precisa de validação com chave) |
| G2 | degradação | `gemini-2.5-*` aposentados em 2026-10-20; Thinker não sinalizava ids aposentados | providers | #430 | resolvida (filtro de não-chat/aposentados na descoberta, wave 4 #459) |
| G3 | degradação | Sem UI para projeto/localização; express cobre poucos modelos | frontend-dev | #431 | resolvida (seletor express/projeto, wave 7 #462) |
| G4 | oportunidade | Claude em Vertex (rawPredict/streamRawPredict) e rota OpenAI-compatível não são usados; docs não esclarecem endpoints | providers | — | resolvida em parte em 2026-12-13 (Claude com conta de serviço; sem teste ao vivo). A rota OpenAI-compatível segue sem uso |
| G5 | degradação | Location multirregional `us`/`eu` (hosts `aiplatform.{us\|eu}.rep.googleapis.com`) rejeitada por `LOCATION` (`vertex-deployment.ts:21`) e pelo controller (`provider.controller.ts:193`); `getVertexBaseUrl` montaria host inexistente. Gemini 4 Neon só existe em `global`/`us`/`eu`, e multirregião é o único jeito de manter processamento na UE/EUA. Aceitar `us`/`eu` e mapear para `.rep` | providers | #640 | aberta |
| G6 | degradação | Retirada de `gemini-3.6-flash` adiada para 2027-01-28; `provider-model-fetcher.service.ts:572` ainda tem 2026-11-19 e esconde o modelo | providers | #645 | aberta |
| G7 | degradação | Preço não-global (regional e `us`/`eu`) é +10% sobre global; o Thinker usa um preço por modelo (models.dev) e subcota conexões em modo projeto fora de `global` | providers | #646 | aberta |
| G8 | oportunidade | `usageMetadata.trafficType` não é lido: tráfego `PROVISIONED_THROUGHPUT` é cobrado como PayGo no Thinker; `ON_DEMAND_PRIORITY`/`ON_DEMAND_FLEX` mudariam o preço se um dia os headers forem enviados. Registrar o campo e ajustar custo | providers | — | aberta |
| G9 | oportunidade | 403 `BILLING_DISABLED` (billing desligado, fim do trial express de 90 dias) não é tratado como parada de cobrança; a rota é tentada a cada requisição. Incluir regra para o `reason` na `googleRule` (`quota-reset.ts:295-342`), escopo conexão depois de confirmar o corpo com captura (não confirmado no Vertex) | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa: contrato de express e projeto, lista de modelos e datas de aposentadoria, lacunas G1-G4 (issues #430, #431). Preços e endpoints do Claude não extraídos das páginas.
- 2026-12-07: revisão completa + rodada de cotas. Renomeação para Gemini Enterprise Agent Platform; endpoints multirregionais `us`/`eu`; família Gemini 4 (Neon, Hydrogen, Carbon, Argon) e preços (extraídos do HTML bruto); retirada de `gemini-3.6-flash` adiada; tiers do Standard PayGo, Priority, Flex e PT com seus headers; `trafficType`; nova seção "Cotas, créditos e saldo" (nada consultável com API key). `### Formato na rede` escrito como deltas sobre o Gemini, com sonda 401. G2 e G3 marcadas resolvidas; novas G5-G9 (issues #640, #645, #646).
- 2026-12-09: revisão periódica. Nenhuma mudança de contrato na fonte desde 2026-12-07 (release notes, versões de modelo, localizações e preços conferidos). Detalhes: substituto do 3.6/3.7 Flash é `gemini-4-hydrogen`; cache read dos Flash 3.6-3.8 e virada de preço em 2027-01-01; Interactions API `system_input` (Preview). Código: `vertex` passou a usar a `googleRule` por provedor (#668); sem adaptador de polling de cota; G9 continua aberta. Lacunas G1, G4-G9 sem alteração de severidade.
