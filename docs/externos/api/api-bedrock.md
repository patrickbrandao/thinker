---
id: api-bedrock
categoria: api
entidade: AWS Bedrock
agente: api-bedrock
thinker_ids: [bedrock]
revisado_em: 2026-12-09
versao_observada: docs 2026-12-09
---

# AWS Bedrock (acesso por API)

Especificação mantida pelo agente `api-bedrock` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Bedrock tem **dois endpoints de inferência**: `bedrock-runtime` (recomendado pela AWS) e `bedrock-mantle`. Os dois aceitam Chat Completions, Responses e Anthropic Messages; só o Runtime tem Converse/InvokeModel, perfis de inferência entre regiões (CRIS), Guardrails, busca na web na Responses; só o Mantle tem `GET /v1/models`, `background=true`, ferramentas server-side, Projects/Workspaces.
- **Chave de API do Bedrock** (bearer) funciona nos dois endpoints de inferência e no plano de controle `bedrock.<região>`, e **só** em ações do Bedrock: não serve para Service Quotas, CloudWatch nem Cost Explorer (que exigem SigV4 com credenciais IAM).
- **Cotas**: pós-pago (fatura AWS), sem saldo nem créditos consultáveis pela chave. Limites por minuto (TPM, às vezes RPM) por modelo e região, mais um teto diário de tokens no Runtime. Nenhuma API de consulta aceita a chave; o Mantle expõe (via CORS) nomes de cabeçalhos de cota não documentados (`x-amzn-usage-reservation-*`, `x-amzn-gateway-limit-*`).
- Os modelos GPT fechados da OpenAI só aceitam perfil CRIS (`us.`/`global.`) no Runtime; no Mantle usam o ID base.
- Perfis CRIS geográficos agora incluem `ca.`, `au.` e `jp.` (Sonnet 5.5), além de `us.`, `eu.`, `apac.`, `in.`, `us-gov.` e `global.`. Amazon Ergo-1.0 (2026-12-01) é só Runtime e só CRIS.
- Lacunas abertas: G3 (#400), G4, G5, G7, G8, G9 (#694), G10 (#696). Confiança alta nos documentos; formato de erro sem credencial confirmado por sonda; cabeçalhos de cota e mensagens de 429 dependem de captura.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| User guide | <https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html> | docs 2026-11-04 |
| Endpoints suportados | <https://docs.aws.amazon.com/bedrock/latest/userguide/endpoints.html> | docs 2026-11-04 |
| Disponibilidade por endpoint (modelos) | <https://docs.aws.amazon.com/bedrock/latest/userguide/models-endpoint-availability.html> | docs 2026-12-09 |
| Regiões por endpoint | <https://docs.aws.amazon.com/bedrock/latest/userguide/endpoints-region-availability.html> | docs 2026-11-04 |
| Chaves de API | <https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html>, `api-keys-reference.html`, `api-keys-supported.html`, `api-keys-how.html` | docs 2026-12-07 |
| Responses API (e Mantle) | <https://docs.aws.amazon.com/bedrock/latest/userguide/bedrock-mantle.html> | docs 2026-12-07 |
| Chat Completions | <https://docs.aws.amazon.com/bedrock/latest/userguide/inference-chat-completions.html> | docs 2026-11-04 |
| Messages API (Anthropic) | <https://docs.aws.amazon.com/bedrock/latest/userguide/inference-messages-api.html> | docs 2026-11-04 |
| Cross-Region inference | <https://docs.aws.amazon.com/bedrock/latest/userguide/cross-region-inference.html> | docs 2026-11-04 |
| Quotas Runtime / Mantle | <https://docs.aws.amazon.com/bedrock/latest/userguide/quotas-runtime.html> e `quotas-mantle.html` | docs 2026-12-07 |
| Contagem de tokens nas cotas | <https://docs.aws.amazon.com/bedrock/latest/userguide/quotas-token-burndown.html> | docs 2026-12-07 |
| Boas práticas de vazão e erros HTTP | <https://docs.aws.amazon.com/bedrock/latest/userguide/scaling-throughput-best-practices.html> | docs 2026-12-07 |
| Códigos de erro | <https://docs.aws.amazon.com/bedrock/latest/userguide/troubleshooting-api-error-codes.html> | docs 2026-12-07 |
| Métricas CloudWatch Runtime / Mantle | <https://docs.aws.amazon.com/bedrock/latest/userguide/monitoring-runtime-metrics.html> e `monitoring-mantle-metrics.html` | docs 2026-12-07 |
| Uso e custo | <https://docs.aws.amazon.com/bedrock/latest/userguide/cost-management.html> | docs 2026-12-07 |
| Tabela de cotas (valores padrão e códigos `L-…`) | <https://docs.aws.amazon.com/general/latest/gr/bedrock.html> | docs 2026-12-07 |
| API reference (InvokeModel: cabeçalhos e erros) | <https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_InvokeModel.html> | docs 2026-12-07 |
| Service Quotas API (`ServiceQuota`) | <https://docs.aws.amazon.com/servicequotas/2019-06-24/apireference/API_ServiceQuota.html> | docs 2026-12-07 |
| Preço do Cost Explorer | <https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/> | 2026-12-07 |
| Cartão de modelo (ex.: GPT-6 Sol) | <https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-sol.html> | docs 2026-11-04 |
| Pricing | <https://aws.amazon.com/bedrock/pricing/> | 2026-11-04 (não relida nesta rodada) |
| Document history (corte de novidades) | <https://docs.aws.amazon.com/bedrock/latest/userguide/doc-history.html> | entrada de 2026-12-08 |
| Perfis de inferência (lista por região) | <https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html> | docs 2026-12-09 |
| Cartão Claude Sonnet 5.5 (perfis `ca.`/`au.`/`jp.`) | <https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5-5.html> | docs 2026-12-09 |
| Cartão Amazon Ergo-1.0 | <https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html> | docs 2026-12-09 |
| Daybreak (OpenAI, preview) | <https://docs.aws.amazon.com/bedrock/latest/userguide/openai-daybreak.html> | docs 2026-12-09 |
| Watermarking | <https://docs.aws.amazon.com/bedrock/latest/userguide/watermarking.html> | docs 2026-12-09 |
| Supported models and regions | <https://docs.aws.amazon.com/bedrock/latest/userguide/models-supported.html> | substituída pelas tabelas de disponibilidade acima |

Mapa de fontes de agente próprio: **sem agente próprio** (a AWS não tem cliente/CLI oficial de inferência do Bedrock que o Thinker espelhe; os geradores de token `aws-bedrock-token-generator` só criam chaves de curta duração).

## Contrato

### Endpoints e protocolos

| Endpoint | Base URL | APIs | Observação |
|---|---|---|---|
| Runtime | `https://bedrock-runtime.{região}.amazonaws.com` | Converse, InvokeModel, Chat Completions, Responses, Messages | Todas as regiões do Bedrock (inclui GovCloud). Fonte: `endpoints.html`. |
| Mantle | `https://bedrock-mantle.{região}.api.aws` | Chat Completions, Responses, Messages | Subconjunto de regiões: us-east-1, us-east-2, us-west-2, eu-central-1, eu-north-1, eu-south-1, eu-west-1, eu-west-2, ap-northeast-1, ap-south-1, ap-southeast-2, ap-southeast-3, sa-east-1, us-gov-east-1, us-gov-west-1. |
| Plano de controle | `https://bedrock.{região}.amazonaws.com` | `ListFoundationModels`, `ListInferenceProfiles`, `GetInferenceProfile` | A chave de API vale para ações "Amazon Bedrock" e "Amazon Bedrock Runtime" (`api-keys-reference.html`), o que inclui o plano de controle. |

Caminhos:

| API | Runtime | Mantle |
|---|---|---|
| Chat Completions | `/openai/v1/chat/completions` | `/v1/chat/completions` na maioria dos modelos; **`/openai/v1/chat/completions`** em alguns (ex.: GPT-6 Sol) |
| Responses | `/openai/v1/responses` (+ `GET/DELETE /{id}`, `POST /{id}/cancel`) | `/v1/responses` ou `/openai/v1/responses`, conforme o modelo |
| Messages (Anthropic) | `/anthropic/v1/messages` com `x-api-key` e `anthropic-version: 2023-06-01` | `/anthropic/v1/messages` com os mesmos cabeçalhos |
| Contagem de tokens | não para modelos só-CRIS | `/anthropic/v1/messages/count_tokens`; GPT não suporta |

- O prefixo errado no Mantle é rejeitado com `model <id> isn't supported on this route`; cada cartão traz o prefixo correto em "Programmatic access" (`bedrock-mantle.html`, 2026-12-07).
- Autenticação: `Authorization: Bearer <chave>` (OpenAI-compatível) ou `x-api-key` (Messages). Variável oficial: `AWS_BEARER_TOKEN_BEDROCK`. O principal IAM precisa de `bedrock:InvokeModel` (Runtime, no alvo e no projeto `default` para Responses) ou `bedrock-mantle:CreateInference` (Mantle). O uso da chave é controlado por `bedrock:CallWithBearerToken` e `bedrock-mantle:CallWithBearerToken` (condição `bearerTokenType` = `SHORT_TERM`/`LONG_TERM`).
- Tipos de chave (`api-keys-how.html`, 2026-12-07): **curta** (até 12 h ou a sessão, herda as permissões do principal, só na região onde foi gerada; `@aws/bedrock-token-generator`, `aws-bedrock-token-generator`) e **longa** (credencial de serviço `iam:CreateServiceSpecificCredential` com `--service-name bedrock.amazonaws.com`, ligada a um usuário IAM com política como `AmazonBedrockLimitedAccess`; a AWS recomenda só para exploração). Para a longa, a doc atual não repete a restrição de região que existia em 2026-11-04 (não confirmado se mudou).
- **Escopo da chave**: só ações "Amazon Bedrock" e "Amazon Bedrock Runtime"; não vale para `InvokeModelWithBidirectionalStream`, Agents nem Data Automation (`api-keys-reference.html`). Por consequência, não autentica em Service Quotas, CloudWatch, Cost Explorer, Budgets ou CUR.
- **Regiões que aceitam chave de API** (`api-keys-supported.html`, 2026-12-07): ap-northeast-1/2/3, ap-south-1/2, ap-southeast-1/2, ca-central-1, eu-central-1/2, eu-north-1, eu-south-1/2, eu-west-1/2/3, sa-east-1, us-east-1, us-west-2, us-gov-east-1/west-1. A lista não inclui us-east-2, us-west-1, ap-southeast-3, ap-east-1, af-south-1, me-*, il-central-1 (a página pode estar defasada: us-east-2 hospeda Mantle; não confirmado).
- O prefixo da chave (`ABSK`, `bedrock-api-key-`) não aparece na doc (não confirmado).
- Cabeçalhos extras no Runtime: `X-Amzn-Bedrock-GuardrailIdentifier`, `X-Amzn-Bedrock-GuardrailVersion`, `X-Amzn-Bedrock-Trace`, `X-Amzn-Bedrock-Service-Tier` (`priority|default|flex|reserved`), `X-Amzn-Bedrock-Request-Metadata`, `X-Amzn-Bedrock-ProjectIdentifier` (InvokeModel); `OpenAI-Project` só `default`.
- `x-openai-watermark: true` liga a marca d'água em GPT (desligada por padrão) na Responses do Runtime **e do Mantle** e em Converse/InvokeModel; valor diferente de `true`/`false`, cabeçalho repetido ou modelo sem suporte dão 400; indisponível no GovCloud. Claude tem marca d'água sempre ligada, sem parâmetro (`watermarking.html`, 2026-12-09).

### Modelos

- **Listagem**: só o Mantle implementa `GET /v1/models` (formato OpenAI, bearer). O Runtime não tem `GET /openai/v1/models`; a descoberta usa `ListInferenceProfiles` e `ListFoundationModels` no plano de controle (`bedrock-mantle.html`, 2026-12-07).
- **IDs**: base `fornecedor.modelo[-versão:n]` (ex.: `openai.gpt-6-sol`, `anthropic.claude-sonnet-5`, `amazon.ergo-1.0` com ponto). Perfis CRIS: prefixo geográfico + ID base. Prefixos vistos nos cartões: `us.`, `ca.`, `eu.`, `au.`, `jp.`, `apac.`, `in.`, `global.`; GovCloud `us-gov.` (`model-card-anthropic-claude-sonnet-5-5.html`, 2026-12-09: `ca.` origem ca-central-1/ca-west-1, `au.` ap-southeast-2/4, `jp.` ap-northeast-1/3, este anunciado em 2026-12-07; `in.moonshotai.kimi-k3`). A AWS avisa para não deduzir as regiões de destino pelo prefixo: a lista vem de `ListInferenceProfiles`/`GetInferenceProfile` na região de origem, e perfis geográficos novos podem surgir (`inference-profiles-support.html`, 2026-12-09). Perfis de aplicação são rejeitados com 400 na Responses do Runtime.
- **GPT fechados da OpenAI** no Runtime: só perfil CRIS (`us.`/`global.`; `us-gov.` no GovCloud). No Mantle: ID base.
- **Disponibilidade por endpoint (docs 2026-12-07)**, o que importa ao roteamento:
  - Só Runtime: **Amazon Ergo-1.0** (só CRIS `us.`/`global.`), Claude Fable 5.2, Mythos 5.2, Mythos 5.1, Opus 4.1/4.5/4.6, Sonnet 4/4.5/4.6, Claude 3 Haiku; DeepSeek-R1; Llama; Mistral Large/Small/7B/Mixtral/Pixtral; Kimi K3 e **K3.1 Pro Highspeed**; Grok 4.7; GLM 5.3 e **5.4**; Palmyra X4/X5; Nova, Titan, Cohere, Stability, TwelveLabs.
  - Só Mantle: Claude Mythos 5; GPT-5.4, GPT-5.5, Daybreak Red GPT-5.6 Cyber, Daybreak Blue GPT-5.6 Sol; Grok 4.3; Gemma 4 (31B, 26B-A4B, E2B).
  - Ambos: Claude Haiku 5.5, Sonnet 5/5.5, Opus 4.7/4.8/5/5.5, Fable 5/5.1, Haiku 4.5; **GPT-6.2 Astra/Sol**, GPT-6.1 Sol, GPT-6 Astra/Sol/Luna, **Daybreak Red GPT-6 Cyber**, **Daybreak Blue GPT-6 Sol/Luna**, GPT-5.6 Sol/Terra/Luna, gpt-oss-120b/20b e Safeguard; DeepSeek V3.1/V3.2; MiniMax M2/M2.1/M2.5; Kimi K2 Thinking/K2.5; Qwen3 (vários); GLM 4.7/4.7 Flash/5; Mistral (Devstral 2, Magistral, Ministral, Large 3, Voxtral); Nemotron; Gemma 3; Grok 4.6; Palmyra Vision 7B.
  - Disponibilidade por endpoint não implica disponibilidade em toda região.
- **Daybreak (OpenAI, preview, 2026-12-08)**: `openai.gpt-daybreak-blue-5.6-sol`, `-blue-6-sol`, `-blue-6-luna` (programa Blue, pedido pela API de trusted access `openai-daybreak-blue`) e `openai.gpt-5.6-cyber`, `openai.gpt-6-cyber` (Red, via time de conta AWS). Mesmos endpoints e APIs dos GPT; uso só interno à organização (proibido expor a terceiros ou revender). Sem aprovação, o pedido falha com erro de acesso (formato não documentado). GPT-6 Cyber não tem ZDR: exige PSP ou retenção `aws_review` (`openai-daybreak.html`, 2026-12-09).
- **Aposentadoria**: cada cartão traz "EOL no sooner than" e período legado mínimo de 6 meses. Modelos Legacy/Deprecated não recebem aumento de quota (`quotas-runtime.html`).

### Capacidades

Exemplo detalhado (cartão GPT-6 Sol, docs 2026-11-04):

| Item | Valor |
|---|---|
| Contexto / saída máxima | 1.050.000 / 128.000 tokens |
| Entrada / saída | texto e imagem / texto |
| APIs no Runtime | Responses, Chat Completions, Converse, Invoke (Messages: não) |
| APIs no Mantle | Responses, Chat Completions |
| Raciocínio (`reasoning effort`) | `none`, `low`, `medium`, `high`, `xhigh`, `max`; padrão `medium`. Resumos na Responses. |
| Structured output | `response_format.type=json_schema` (Chat) ou `text.format` (Responses), só sem streaming |
| Prompt caching | implícito e explícito (`prompt_cache_options.mode=explicit`, `ttl=30m`, `prompt_cache_breakpoint`), prefixo mínimo 1.024 tokens, até 4 escritas; resposta traz `cached_tokens` e `cache_write_tokens` |
| Tier de serviço | só Standard |
| Outros | sem `document` no Converse nem imagem em `toolResult`; Guardrails só no Runtime; ferramentas server-side só no Mantle |

- GPT no Runtime rejeitam `max_tokens` (exigem `max_completion_tokens`); não está na doc pública (código do Thinker, `verifiedAt 2026-09-28`).
- Claude via Messages: extended/adaptive thinking, structured outputs, compaction, ferramentas, visão, cache de prompt suportados nos dois endpoints.
- Amazon Ergo-1.0 (cartão, 2026-12-09): contexto 1 M, saída 131.072; Responses, Chat Completions, Converse e Invoke no Runtime; ferramentas de cliente, busca na web server-side, structured outputs, cache implícito e explícito (TTL 30 min), resumo de raciocínio; `reasoning_effort` `low…max`, **`none` dá 400**; exemplo oficial usa `max_completion_tokens`. Tiers Standard, Flex e Batch ao mesmo preço.
- Claude Sonnet 5.5 no Runtime: só Messages, Converse e Invoke (sem Chat Completions nem Responses); `tool_choice` só `auto`/`none` (cartão, 2026-12-09). Detalhes de thinking ficam com [api-anthropic](api-anthropic.md).
- GPT OSS no Runtime: Chat Completions, Converse e Invoke, mas **não** Responses (usar Mantle) (`bedrock-mantle.html`, 2026-12-07).

### Streaming e uso

- Chat Completions: o Thinker pede `stream_options.include_usage`. Responses: eventos padrão da OpenAI; `store` padrão `true` com retenção de 30 dias; `store:false` não retém; modo de retenção `none` na conta rejeita `store=true` explícito (`bedrock-mantle.html`, 2026-12-07).
- Uso: `cached_tokens`, `cache_write_tokens` (OpenAI); campos de cache da Messages API (Claude).
- Respostas do Mantle em `stream:false` podem vir vazias para GPT-5.x segundo o código do Thinker; não confirmado na doc.

### Preços

Não relidos nesta rodada (última leitura 2026-11-04):

| Opção (GPT-6 Sol, USD/M tokens) | Entrada | Cache write | Cache read | Saída |
|---|---|---|---|---|
| Mantle in-Region / CRIS geo EUA (até 272 K) | 2,20 | 2,75 | 0,22 | 11,00 |
| CRIS global (até 272 K) | 2,00 | 2,50 | 0,20 | 10,00 |
| Mantle in-Region / CRIS geo EUA (> 272 K) | 4,40 | 5,50 | 0,44 | 16,50 |
| CRIS global (> 272 K) | 4,00 | 5,00 | 0,40 | 15,00 |

- Amazon Ergo-1.0 (cartão, 2026-12-09, USD/M): global 1,00 entrada / 3,00 saída / 0,03 cache lido / 1,25 cache write; US CRIS 1,10 / 3,30 / 0,033 / 1,375.
- A faixa longa vale para a requisição inteira acima de 272 K tokens de entrada. Requisições na faixa longa aparecem no CloudWatch com a dimensão `ContextWindow=1M` (`monitoring-runtime-metrics.html`, 2026-12-07).
- CRIS global ~10% mais barato que o geográfico; Priority +75%, Flex e Batch −50% (nem todo modelo). Preço por token igual no Runtime e no Mantle.

### Limites e erros

Detalhes de cota, consulta e cabeçalhos estão em [Cotas, créditos e saldo](#cotas-créditos-e-saldo). Erros (docs 2026-12-07):

| Status | Tipo | Significado | Retentar? |
|---|---|---|---|
| 429 | `ThrottlingException` | cota da conta (TPM, RPM ou teto diário) | sim, com backoff; para o teto diário, não antes do reset |
| 429 | `ModelNotReadyException` | modelo ainda não pronto (o SDK AWS tenta 5 vezes) | sim |
| 400 | `ServiceQuotaExceededException` | "excede a quota de serviço da conta", reenviar depois | mais tarde |
| 503 | `ServiceUnavailableException` | capacidade; **não** é cota da conta | sim, backoff |
| 529 | `overloaded_error` (APIs de modelo, ex. Messages) | capacidade; pode trazer `Retry-After` | sim |
| 424 | `ModelErrorException` | erro do modelo (`originalStatusCode`) | depende |
| 408 | `ModelTimeoutException` | tempo de processamento excedido | talvez |
| 403 | `AccessDeniedException`, `MPAgreementBeingCreated`, acordo de Marketplace pendente/falho | permissão / assinatura do Marketplace em processamento (tentar após 15 min) | não (ou após 15 min) |
| 404 | `FTUFormNotFilled` | formulário de caso de uso da Anthropic não enviado | não |
| 404 | `ResourceNotFoundException` | ID de modelo/perfil inexistente | não |
| 400 | `ValidationException` | entrada inválida (inclui `document` no GPT-6 Sol via Converse, Fable 5/5.1 sem modo de retenção `aws_review`) | não |

- Outros conhecidos: `model <id> isn't supported on this route` (prefixo errado no Mantle), 400 em `background=true` no Runtime, 400 em perfil de aplicação, 404 único para resposta inexistente/de outra conta, 403 de entitlement para modelo não ativado.
- Chat Completions do Runtime nos perfis GPT (`gpt-6-luna`, `-sol`, `-astra`, `gpt-5.6-luna`) rejeita function tools junto de `reasoning_effort` diferente de `none` (400 "use /v1/responses or set reasoning_effort to 'none'"); GPT-6 Astra rejeita `none`. A Responses do Runtime aceita tools + esforço e envia frames SSE sem linha `event:`. Fonte: testes ao vivo do upstream (mnfst/llm-gateway#3110, 2026-11-03).
- Claude Fable 5 e 5.1 exigem modo de retenção `aws_review` (ou o legado `provider_data_share`); com `default`, `400 ValidationException` (mnfst/llm-gateway#3111).
- A doc recomenda backoff exponencial com jitter, honrar `Retry-After` quando vier, e no máximo ~6 tentativas (`scaling-throughput-best-practices.html`).

### Cotas, créditos e saldo

**1. Modelo de cobrança e limite.** Pós-pago na fatura AWS (on-demand por token; modelos de terceiros podem passar por acordo do AWS Marketplace). Não há saldo pré-pago, créditos consultáveis nem plano com janelas; créditos promocionais AWS são aplicados na fatura e não aparecem em nenhuma API do Bedrock. Os limites são cotas de vazão por conta e região (`quotas-runtime.html`, `quotas-mantle.html`, 2026-12-07):

| Endpoint | Cota | Escopo | Valores padrão publicados (exemplos) |
|---|---|---|---|
| Runtime | `On-demand InvokeModel tokens per minute for <modelo>` / `Cross-Region …` / `Global cross-region …` | modelo + região; entrada + saída somadas, saída multiplicada pela taxa de queima | Claude Opus 5.5: 15 M (in-Region), 30 M (CRIS e global); Sonnet 5.5: 6 M (CRIS); GPT-6 Sol: 2 M (CRIS e global) |
| Runtime | `InvokeModel requests per minute for <modelo>` | só alguns modelos (Opus 4.7/4.8 não têm) | ex.: Sonnet 4.5 V1 10.000 RPM, 1M de contexto 1.000 |
| Runtime | `Cross-Model Max Tokens Per Day` | conta + região, todos os modelos; estimado pelo preço on-demand | 700.000.000, não ajustável |
| Mantle | `[bedrock-mantle endpoint] Input tokens per minute for <modelo>` e `Output tokens per minute …` | modelo + região; sem RPM; cache lido não conta | Opus 5.5: 20 M entrada / 2 M saída; GPT-6 Sol: 1 M / 100 K; Fable 5: 2 M entrada |

- Contabilidade do Runtime (`quotas-token-burndown.html`): no início desconta `entrada + max_tokens`; ao final ajusta para `InputTokenCount + CacheWriteInputTokenCount + OutputTokenCount × taxa`; cache lido não conta. Taxas de saída: Claude 4.8 15×; Opus 5.5, Sonnet 5, Opus 5, Fable 5.1, Fable 5.2 10×; Mythos 5/5.1/5.2 2,5×; Fable 5 e Claude ≤ 4.7 5×; GPT-5.6 Sol/Terra/Luna 10×; demais 1× (salvo o cartão do modelo).
- Mantle: a admissão confere `entrada + max_tokens` contra a cota de entrada (429 se exceder); a saída é contada durante a geração e, **se a cota de saída esgota no meio, a geração para e a resposta volta com finish reason de corte** (sem 429). Modelos do Mantle sem cota publicada ainda têm limite interno não exposto.
- Valores reais variam por conta e uso histórico; aumento do Runtime pelo Service Quotas (só "Adjustable = Yes"); do Mantle, por caso de suporte (o console mostra, mas não processa). A tabela geral usa o código de serviço `bedrock` para as duas famílias (URLs `servicequotas/.../services/bedrock/quotas/L-…`).
- Janela: "por minuto" e "por dia"; a doc não diz se o dia é UTC ou janela deslizante, nem publica horário de reset (não confirmado).

**2. Endpoints de consulta.** Nenhum aceita a chave de API do Bedrock; todos exigem SigV4 com credencial IAM (access key/secret ou role) e permissões próprias.

| Mecanismo | Endpoint | Autenticação | Resposta | Custo / frequência |
|---|---|---|---|---|
| Service Quotas | `servicequotas.{região}.amazonaws.com`, `ListServiceQuotas` / `GetServiceQuota` (`ServiceCode=bedrock`, `QuotaCode=L-…`), `ListAWSDefaultServiceQuotas` | SigV4, `servicequotas:Get*`/`List*` | `ServiceQuota{QuotaName, QuotaCode, Value (double), Unit, Adjustable, GlobalQuota, Period, UsageMetric{namespace, nome, dimensões}, QuotaAppliedAtLevel}` | sem custo; só o **limite**, não o consumo. Se as cotas do Bedrock trazem `UsageMetric` preenchido: não confirmado |
| CloudWatch Runtime | `monitoring.{região}.amazonaws.com`, `GetMetricData`, namespace `AWS/Bedrock`, dimensão `ModelId` (e `ModelId+ContextWindow`) | SigV4, `cloudwatch:GetMetricData` | `Invocations`, `InvocationThrottles`, `InvocationClientErrors`, `InvocationServerErrors`, `InputTokenCount`, `OutputTokenCount`, `CacheReadInputTokenCount`, `CacheWriteInputTokenCount`, `EstimatedTPMQuotaUsage` (aproximação; a doc diz para não usar como único indicador), `InvocationLatency`, `TimeToFirstToken`, `LegacyModelInvocations` | cobrado pelo CloudWatch por métrica consultada; granularidade de minuto, com atraso |
| CloudWatch Mantle | mesmo host, namespace `AWS/BedrockMantle`, dimensões `Project`, `Model` | SigV4 | `Inferences`, `InferenceClientErrors` (não conta 429), `TotalInputTokens`, `TotalOutputTokens`, `InputTokens`, `OutputTokens` (por inferência) | idem; sem métrica de cota nem de latência |
| Cost Explorer | `ce.us-east-1.amazonaws.com`, `GetCostAndUsage` (serviço Amazon Bedrock; atribuição por principal IAM, perfis de aplicação, Projects/Workspaces) | SigV4, `ce:GetCostAndUsage` | custo em USD agregado por tipo de uso por dia | US$ 0,01 por chamada; granularidade horária paga à parte; não é tempo real |
| Plano de controle Bedrock | `bedrock.{região}`, `ListFoundationModels`/`ListInferenceProfiles` | **chave de API aceita** | catálogo, sem cota nem uso | grátis |

- Não existe endpoint de saldo, uso ou cota no Runtime ou no Mantle (nada como `/v1/usage` ou `/organization/costs`) nos docs lidos.

**3. Cabeçalhos de resposta.**
- InvokeModel devolve `X-Amzn-Bedrock-PerformanceConfig-Latency` e `X-Amzn-Bedrock-Service-Tier`, mais `x-amzn-RequestId` (`API_runtime_InvokeModel.html`). Nenhum cabeçalho de cota restante é documentado para o Runtime.
- Mantle: o `access-control-expose-headers` de toda resposta (sonda 2026-12-07, ver "Formato na rede") lista `x-amzn-usage-reservation-quota`, `x-amzn-usage-reservation-remaining-quota`, `x-amzn-usage-reservation-spillover`, `x-amzn-gateway-limit-name`, `-unit`, `x-amzn-gateway-limit`, `-remaining`, `-used-percent`, `-refill`, `-reset-at`, `retry-after`, `retry-after-ms`, `x-should-retry`, `x-amzn-gateway-retries`, `-retries-effective`, `-retry-reason`, `x-amzn-gateway-circuit`, `-provider`, `-refusal`, e ainda `x-codex-primary-*` e `anthropic-ratelimit-unified-*`. **Não documentados**; a lista só prova que o CORS os expõe, não que venham em respostas 200 ou 429, nem a semântica (não confirmado). Os nomes sugerem reserva de cota (entrada + `max_tokens`) e limite do gateway com reset.
- `Retry-After` é citado pela AWS só para 529 e de forma genérica ("se vier, honre").

**4. Erros de cota.**
- Limite por minuto e teto diário: ambos `429 ThrottlingException` no Runtime. Mensagens vistas pela comunidade (não confirmado): `Too many requests, please wait before trying again.`, `Too many tokens, please wait before trying again.` e `Too many tokens per day, please wait before trying again.` (re:Post). Nenhum horário de reset no corpo.
- `400 ServiceQuotaExceededException`: quota da conta excedida, "reenviar mais tarde".
- Mantle: 429 na admissão; o corpo e o `code` exatos não são documentados (formato OpenAI/Anthropic esperado, não confirmado); estouro da cota de saída corta a geração sem erro.
- Capacidade, não cota: 503 `ServiceUnavailableException` e 529 `overloaded_error`.
- Saldo zerado não existe (pós-pago). Conta suspensa ou pagamento inválido aparece como 403 de acordo do Marketplace (`INVALID_PAYMENT_INSTRUMENT` em relatos, não confirmado).

**5. Terceiros.** Nenhum leitor de cota do Bedrock encontrado com a chave de API. O próprio texto da AWS para gateways ("Attribution behind an LLM gateway", `cost-management.html`) recomenda assumir role por usuário ou usar request metadata, sempre com credenciais IAM. LiteLLM documenta limites ITPM/OTPM separados no proxy próprio, não lidos do Bedrock (não confirmado como leitura de cota).

**6. Recomendação para o Thinker.**
- Com a chave de API guardada hoje, **não dá para consultar** cota, uso ou custo: a chave só vale para ações do Bedrock. O que dá para fazer: (a) contagem local (o Thinker já registra tokens e custo por requisição) e, se o usuário informar os TPM/TPD da conta, mostrar % por minuto/dia localmente aplicando as taxas de queima; (b) leitura passiva dos cabeçalhos `x-amzn-usage-reservation-*`/`x-amzn-gateway-limit-*` do Mantle se uma captura provar que vêm em 200/429 (G7); (c) inferir esgotamento pelo erro (G6).
- Service Quotas e CloudWatch exigiriam guardar uma segunda credencial (IAM access key/secret ou role) com `servicequotas:Get*` e `cloudwatch:GetMetricData` e assinar SigV4 (G8). Cost Explorer custa US$ 0,01 por chamada e tem atraso de horas: só faz sentido para um painel de custo diário, não para roteamento.
- Riscos: guardar credencial IAM aumenta a superfície (preferir política mínima só-leitura); `EstimatedTPMQuotaUsage` é aproximado; cabeçalhos do Mantle não documentados podem mudar; consultas ao CloudWatch e ao Cost Explorer são cobradas.

**7. O que o Thinker faz hoje.**
- `packages/backend/src/routing/proxy/quota-reset.ts:589-593`: `bedrockRule` reconhece o teto diário (escopo conexão) e `ServiceQuotaExceededException` (escopo modelo); outros 429 do Bedrock viram cooldown curto de rate limit.
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts:1062-1101`: 429 sem sinal de cota usa `retry-after` ou 15 s (`:205`), teto 5 min (`:206`); 402 e cota esgotada, 1 h (`:213`) até 24 h (`:212`) (linhas da revisão de 2026-12-07; o arquivo mudou em `e6e5667a`).
- Nenhum cabeçalho do Bedrock é lido; nenhuma consulta ao Service Quotas, CloudWatch ou Cost Explorer; o painel de uso é a contagem local (`packages/backend/src/analytics/`, limites em `packages/backend/src/notifications/services/notification-rules.service.ts`).

### Formato na rede

Os três protocolos servidos seguem as seções canônicas ([Chat Completions e Responses](api-openai.md#formato-na-rede), [Messages](api-anthropic.md#formato-na-rede)). Abaixo só as diferenças.

#### POST /openai/v1/chat/completions (Runtime) e /v1/chat/completions ou /openai/v1/chat/completions (Mantle) (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = perfil CRIS no Runtime para GPT fechados, ID base no Mantle. GPT no Runtime exigem `max_completion_tokens` (rejeitam `max_tokens`). `service_tier` só `default` em GPT. Cache explícito opcional: `prompt_cache_options{mode:"explicit", ttl:"30m"}`, `prompt_cache_breakpoint`. | doc `model-card-openai-gpt-6-sol.html` (2026-11-04); `max_completion_tokens`: código Thinker `bedrock-runtime-capabilities.ts` (verificado pelo mantenedor 2026-09-28) | não verificado em produção |
| Resposta | sem diferenças conhecidas | doc `inference-chat-completions.html` (2026-11-04) | não verificado em produção |
| Uso | `prompt_tokens_details.cached_tokens` e `cache_write_tokens` | doc cartão GPT-6 Sol (2026-11-04) | não verificado em produção |
| Stream | sem diferenças conhecidas; o Thinker pede `stream_options.include_usage` | doc (2026-11-04) | não verificado em produção |
| Ferramentas | Runtime, perfis GPT: function tools + `reasoning_effort` ≠ `none` dá 400 ("use /v1/responses or set reasoning_effort to 'none'"); GPT-6 Astra rejeita `none` | mnfst/llm-gateway#3110 (testes ao vivo do upstream, 2026-11-03) | não verificado em produção |
| Raciocínio | `reasoning_effort` `none…max` (GPT-6 Sol); Amazon Ergo-1.0 aceita `low…max` e rejeita `none` com 400 | doc cartão GPT-6 Sol (2026-11-04); doc cartão Ergo-1.0 (2026-12-09) | não verificado em produção |
| Erro | Runtime sem credencial: 401 `{"error":{"message":"Authorization header is missing","type":"permission_denied_error","param":null,"code":"access_denied"}}`, cabeçalhos `x-amzn-requestid` e `x-request-id` (UUID). Mantle sem credencial: 401 `{"error":{"code":"invalid_api_key","message":"Missing 'authorization' or 'x-api-key' header","param":null,"type":"permission_denied_error"}}`, `x-amzn-requestid`/`x-request-id` com prefixo `req_`, `access-control-expose-headers` com os cabeçalhos de cota listados em "Cotas". Prefixo errado no Mantle: `model <id> isn't supported on this route`. Erro de cota (429): corpo não documentado. | doc `bedrock-mantle.html` (2026-12-07) | sonda 2026-12-07: POST sem credencial, `{"model":"x","max_tokens":1,...}`, em `bedrock-runtime.us-east-1` e `bedrock-mantle.us-east-1`; status e corpos acima |

#### POST /openai/v1/responses (Runtime) e /v1/responses ou /openai/v1/responses (Mantle) (diferenças em relação a OpenAI Responses)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Cabeçalho opcional `x-openai-watermark: true` (GPT; Runtime e Mantle; outro valor ou repetido → 400). Runtime: `model` obrigatório mesmo com `previous_response_id`; `background=true` → 400; perfil de aplicação → 400; `OpenAI-Project` só `default`; ferramentas server-side só no Mantle (exceto busca na web no Runtime); `store` padrão `true` (30 dias) | doc `bedrock-mantle.html` (2026-12-07); doc `watermarking.html` (2026-12-09) | não verificado em produção |
| Resposta | sem diferenças conhecidas | doc (2026-12-07) | não verificado em produção |
| Uso | idem Chat (cached / cache write) | doc cartão (2026-11-04) | não verificado em produção |
| Stream | Runtime envia frames SSE sem linha `event:` (o nome só em `data.type`) | mnfst/llm-gateway#3110 (2026-11-03) | não verificado em produção |
| Ferramentas | tools + esforço aceitos no Runtime (`reasoning.summary: auto`) | mnfst/llm-gateway#3110 | não verificado em produção |
| Raciocínio | resumos de raciocínio | doc cartão (2026-11-04) | não verificado em produção |
| Erro | 404 único para resposta inexistente/de outra conta/não armazenada; demais como Chat | doc (2026-12-07) | não verificado em produção |

#### POST /anthropic/v1/messages (Runtime e Mantle) (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = perfil CRIS (`us.anthropic.…`) no Runtime ou ID base no Mantle; autenticação `x-api-key` ou `Authorization: Bearer` com a chave do Bedrock; `anthropic-version: 2023-06-01`. Recursos e betas: ver [api-anthropic](api-anthropic.md#formato-na-rede). | doc `inference-messages-api.html` (2026-11-04) | não verificado em produção |
| Resposta / Uso / Stream / Ferramentas / Raciocínio | sem diferenças conhecidas | doc (2026-11-04) | não verificado em produção |
| Erro | Runtime sem credencial: **403** `{"type":"error","error":{"type":"permission_error","message":"Authorization header is missing"}}` (a Anthropic usa 401 `authentication_error`), sem `request_id` no corpo, só `x-amzn-requestid`. Mantle sem credencial: 401 `{"type":"error","request_id":"req_…","error":{"type":"authentication_error","message":"Missing 'authorization' or 'x-api-key' header"}}`. Capacidade: 529 `overloaded_error` com `Retry-After` opcional. | doc `troubleshooting-api-error-codes.html` (2026-12-07) | sonda 2026-12-07: POST sem credencial em `bedrock-runtime.us-east-1` e `bedrock-mantle.us-east-1` `/anthropic/v1/messages`; status e corpos acima |

#### GET /v1/models (Mantle)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | formato OpenAI (`{object:"list", data:[{id,…}]}`) | doc `bedrock-mantle.html` (2026-12-07) | sonda 2026-12-07: sem credencial → 401 com o mesmo corpo `invalid_api_key` do Chat |

## Como o Thinker implementa hoje

- **Chave de acesso da AWS** (2026-12-13): a conexão aceita access key e segredo (token de sessão e role opcionais) no lugar da chave de API e assina com SigV4 nos mesmos endpoints (`routing/cloud-credentials/`): serviço `bedrock-mantle` no Mantle e `bedrock` no Runtime e no plano de controle. Assinatura conferida só com os vetores de teste da AWS.

Estado conferido contra `main` em `ee8669e6` (2026-12-09):

- **Provedor**: `id: 'bedrock'`, nome "AWS Bedrock", aliases `aws-bedrock`/`amazon-bedrock`, placeholder `ABSK...`, tamanho mínimo 100 (`packages/shared/src/providers.ts:118-129`).
- **Seis chaves de endpoint** (`packages/backend/src/routing/proxy/provider-endpoints.ts:313-370`):

| Chave | Host | Caminho | Formato |
|---|---|---|---|
| `bedrock` | Mantle | `/v1/chat/completions`, ou `/openai/v1/chat/completions` para GPT só-Mantle (`:316`) | OpenAI, bearer, `stream_options.include_usage` |
| `bedrock-responses` | Mantle | `/openai/v1/responses` se `openai.gpt-[5-9]…`, senão `/v1/responses` (`:163`) | Responses |
| `bedrock-anthropic` | Mantle | `/anthropic/v1/messages` | Anthropic, `x-api-key`, `anthropic-version: 2023-06-01` |
| `bedrock-runtime` | Runtime | `/openai/v1/chat/completions` | OpenAI + `prompt_cache_key` |
| `bedrock-runtime-responses` | Runtime | `/openai/v1/responses` | Responses |
| `bedrock-runtime-anthropic` | Runtime | `/anthropic/v1/messages` | Anthropic |

- **Escolha do endpoint** (`resolveBedrockEndpointKey`, `provider-endpoints.ts:172-191`): perfil CRIS de Claude verificado → Runtime Messages; perfil CRIS catalogado → Runtime na API pedida; demais IDs → Mantle (OpenAI → Responses, Anthropic → Messages, resto → Chat).
- **Região** (`packages/backend/src/routing/bedrock-region.ts`): padrão `us-east-1`; 13 regiões do Mantle mais regiões só-Runtime e GovCloud (`:7-36`); fora das 13, o Mantle cai em us-east-1 (`:68-71`). Hosts: Mantle `bedrock-mantle.<r>.api.aws`, Runtime `bedrock-runtime.<r>.amazonaws.com`, controle `bedrock.<r>.amazonaws.com` (`:85-95`). Detecta região só em chave legada `bedrock-api-key-` (`X-Amz-Credential`); `ABSK` não detecta (`:119-134`). URLs por conta editáveis (ADR 0012, commit `1d01902d`).
- **Prefixo CRIS** reconhecido: `global|us|eu|apac|in` (`bedrock-region.ts:77`); o comentário em `:73-76` deixa `jp.`, `au.` e `us-gov.` de fora de propósito (G9). A descoberta só mantém perfis cujo ID base está no catálogo Runtime ou na lista Claude (`provider-model-fetcher.service.ts:255-265`, `isBedrockRuntimeProfile`).
- **Catálogo Runtime** (`packages/backend/src/routing/bedrock-runtime-capabilities.ts:36-73`, verificado 2026-09-28): `moonshotai.kimi-k3`, `openai.gpt-6-astra` (`rejectsReasoningNone`), `gpt-6-sol`, `gpt-6-luna`, `gpt-5.6-luna`. Claude em Runtime Messages (`:89-105`): Sonnet 5/5.5, Opus 4.7/4.8/5/5.5, Haiku 4.5, Haiku 5.5 (só 403), Fable 5/5.1.
- **Chat via Responses** (`bedrockRuntimeChatNeedsResponses`, `bedrock-runtime-capabilities.ts:135-145`): GPT catalogado com function tools e esforço ≠ `none` (ou Astra com tools) vai para `bedrock-runtime-responses`; `THINKER_BEDROCK_RUNTIME_CHAT_VIA_RESPONSES=false` desliga.
- **Descoberta** (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:1652, 1809-1811, 1834-1851, 1937-1947`): `GET <mantle>/v1/models` com bearer, mais `GET <controle>/inference-profiles?type=SYSTEM_DEFINED&maxResults=1000`; bloqueio `voxtral-` (`:535`).
- **Preço/metadados**: sem entradas próprias; models.dev `amazon-bedrock` (`packages/backend/src/database/models-dev-sync.service.ts:39, 581`).
- **Cache**: `cache_write_tokens` lido; `prompt_cache_options`/`prompt_cache_breakpoint` não encaminhados de forma dedicada.
- **Cotas**: ver item 7 de "Cotas, créditos e saldo" (`quota-reset.ts`, `proxy-fallback.service.ts:205-213, 1062-1101`).
- **UI**: subtítulo "Claude, GPT, Kimi, MiniMax, Nova via Amazon Bedrock" (`packages/frontend/src/services/providers.ts:224`).

Pontos no código:

- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/forward-endpoint-resolver.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/bedrock-region.ts`
- `packages/backend/src/routing/bedrock-runtime-capabilities.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/model-discovery/model-discovery.service.ts`
- `packages/backend/src/model-discovery/known-model-prices.ts`
- `packages/backend/src/database/models-dev-sync.service.ts`
- `packages/backend/src/routing/model.controller.ts`
- `packages/frontend/src/services/provider-utils.ts`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`

Outros arquivos que citam `bedrock`: `routing/proxy/anthropic-adapter.ts`, `routing/proxy/anthropic-beta.ts`, `routing/provider.controller.ts`, `routing/routing-core/provider.service.ts`, `model-discovery/model-capabilities.ts`, `routing/vertex-deployment.ts`.
- Cota e cooldown (`packages/backend/src/routing/proxy/quota-reset.ts:589-593`, regra `bedrockRule` registrada em `:727`, commit `e6e5667a`, v0.48.5): `too many tokens per day` esfria a conexão (`bedrock_tokens_per_day`) e `ServiceQuotaExceededException` o modelo (`bedrock_service_quota`).


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Chat Completions no Mantle usava sempre `/v1`; GPT só-Mantle respondem em `/openai/v1`. | providers | [#398](https://github.com/patrickbrandao/thinker/issues/398) | resolvida (`/openai/v1/chat/completions` para GPT só-Mantle; validar com chave) |
| G2 | degradação | Regiões restritas às 13 do Mantle. | backend-dev | [#399](https://github.com/patrickbrandao/thinker/issues/399) | resolvida (regiões só-Runtime e GovCloud aceitas) |
| G3 | oportunidade | Catálogo Runtime (5 modelos) e Claude Messages (10) defasados: faltam GPT-6.1/6.2 Sol, GPT-6.2 Astra, GPT-6 Cyber, Daybreak Blue 6 Sol/Luna, GPT-5.6 Sol/Terra, Kimi K3.1 Pro Highspeed, Grok 4.6/4.7, GLM 5.3/5.4, Claude Fable 5.2, Mythos 5.1/5.2. Exige verificação ao vivo. `bedrock-runtime-capabilities.ts`. | providers | [#400](https://github.com/patrickbrandao/thinker/issues/400) | aberta (comentário com a lista de 2026-12-07) |
| G4 | oportunidade | Cache de prompt explícito da AWS (`prompt_cache_options`, `prompt_cache_breakpoint`, TTL `30m`) não é exposto. | providers | — | aberta |
| G5 | oportunidade | Preço dos perfis CRIS não é diferenciado (geo EUA e Mantle +10% sobre global; faixa > 272 K). Depende do models.dev. | providers | — | aberta |
| G6 | degradação | O teto diário `Cross-Model Max Tokens Per Day` (429 `ThrottlingException`, mensagem de comunidade `Too many tokens per day…`) e o 400 `ServiceQuotaExceededException` não são reconhecidos como cota esgotada: o 429 vira cooldown de 15 s e a rota é retentada o dia inteiro; o 400 não gera cooldown. `quota-reset.ts:23-24`, `proxy-fallback.service.ts:1068`. Sugestão: casar `too many tokens per day` e `ServiceQuotaExceededException` como `exhausted` (cooldown padrão de 1 h, reset não publicado), após confirmar o texto com captura. | backend-dev | [#610](https://github.com/patrickbrandao/thinker/issues/610) | resolvida em `e6e5667a` (v0.48.5): `bedrockRule` em `quota-reset.ts:589-593`; texto do 429 ainda depende de captura |
| G7 | oportunidade | O Mantle expõe via CORS cabeçalhos não documentados de cota (`x-amzn-usage-reservation-quota`, `-remaining-quota`, `x-amzn-gateway-limit-*`, `-reset-at`, `retry-after-ms`, `x-should-retry`); o Thinker não lê nenhum. Se uma captura provar que vêm em 200/429, ler `-reset-at`/`retry-after-ms` para o cooldown e `remaining` para um indicador de vazão. | backend-dev | — | aberta (depende de captura) |
| G8 | oportunidade | Monitorar limites e consumo reais (Service Quotas `ServiceCode=bedrock`, CloudWatch `AWS/Bedrock` e `AWS/BedrockMantle`, Cost Explorer) exige credencial IAM com SigV4; a chave de API não serve. Seria preciso um campo opcional de credencial só-leitura por conta. | backend-dev | — | aberta |
| G9 | degradação | Prefixos CRIS `jp.`, `au.`, `ca.` e `us-gov.` não são reconhecidos (`bedrock-region.ts:77`): a descoberta descarta esses perfis e um pedido manual cai no Mantle, que não serve CRIS. Afeta Sonnet 5.5 em Tóquio/Osaka, Sydney/Melbourne, Canadá e o GovCloud. Sugestão: aceitar esses prefixos (ou um padrão genérico de geografia) e atualizar o comentário `:73-76`. | providers | [#694](https://github.com/patrickbrandao/thinker/issues/694) | aberta |
| G10 | oportunidade | Amazon Ergo-1.0 (`amazon.ergo-1.0`, só `us.`/`global.` no Runtime, Chat Completions e Responses, `none` → 400, US$ 1/3 por M) não está no catálogo Runtime (`bedrock-runtime-capabilities.ts:36-73`): fica fora da descoberta e um pedido manual vai ao Mantle. | providers | [#696](https://github.com/patrickbrandao/thinker/issues/696) | aberta |

Pendente para conferência humana com chave real: G1, G3, G6 (texto do 429), G7, G10 (Chat com tools + esforço no Ergo), `ABSK` como prefixo, e se `GET /inference-profiles` aceita a chave em todas as regiões.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-04: primeira revisão completa (docs AWS lidos em 2026-11-04). Lacunas G1 a G5, issues #398 a #400. Prioridade para o dono de `api-anthropic`: perfis `anthropic.*` em Runtime/Mantle e `count_tokens` ficaram fora deste escopo (ver issue #371 do harness `anthropic-sdk`).
- 2026-11-12: agente `providers` (issue #497): rota Chat→Responses para GPT com tools + raciocínio no Runtime e perfis Fable 5/5.1, a partir de mnfst/llm-gateway#3110 e #3111.
- 2026-12-07: revisão com foco em cotas (docs relidos em 2026-12-07). Nova subseção "Cotas, créditos e saldo"; escopo da chave de API (só ações Bedrock; lista de regiões); métricas CloudWatch Runtime/Mantle; taxas de queima novas (Claude 4.8 15×, Mythos 2,5×, GPT-5.6 10×); erros 529 `overloaded_error`, `ServiceQuotaExceededException`, `FTUFormNotFilled`; modelos novos (GPT-6.2, Fable 5.2, Mythos 5.2, Kimi K3.1, GLM 5.4). "Formato na rede" escrito com sondas sem credencial (Runtime e Mantle). G1 e G2 marcadas resolvidas; G6 (#610), G7, G8 abertas; comentário em #400.
- 2026-12-09: revisão periódica (corte 2026-12-07; Document history até 2026-12-08). Novidades: perfis `jp.` (Sonnet 5.5, 2026-12-07), `au.` e `ca.` registrados; Amazon Ergo-1.0 (só Runtime/CRIS); Daybreak em preview com regras de acesso; `x-openai-watermark` vale também no Mantle e em Converse/Invoke. G6 marcada resolvida (`e6e5667a`, v0.48.5); novas G9 (#694) e G10 (#696). Preços gerais não relidos.
