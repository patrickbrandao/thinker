---
id: sub-kiro
categoria: assinatura
entidade: Kiro
agente: sub-kiro
thinker_ids: [kiro]
revisado_em: 2026-12-07
versao_observada: Kiro CLI 3.8.2 (binário, build 5a66405, 2026-12-03); docs kiro.dev 2026-12-07; código aberto de referência aws/amazon-q-developer-cli v1.19.7 (cf39ab6)
---

# Kiro (assinatura)

Especificação mantida pelo agente `sub-kiro` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Thinker usa o fluxo de código de dispositivo do AWS SSO OIDC e chama o CodeWhisperer legado em `q.us-east-1.amazonaws.com` (`x-amz-target`, awsJson 1.0). Esse host ainda responde (sonda 2026-12-07).
- **Mudança de hosts no cliente oficial**: o Kiro CLI 3.8.2 e o Kiro IDE usam três famílias de host: `runtime.<região>.kiro.dev` (KRS, inferência), `management.<região>.kiro.dev` (plano de controle: GetUsageLimits, ListAvailableModels, GetProfile) e o legado `q.<região>.amazonaws.com`. Qual delas cada operação usa no CLI não é visível no binário fechado `(não confirmado)`; no IDE, o plano de controle vai para `management` `(não confirmado, engenharia reversa de terceiros)`.
- **Cotas**: créditos mensais por plano, com reset no início do mês civil em UTC. A operação `GetUsageLimits` devolve uso, limite, bônus/add-on, excedente e data de reset com a mesma credencial OAuth da inferência; o Kiro CLI a usa no `/usage`. O Thinker não a chama (G6).
- Lacuna aberta com issue: erro de cota mensal (`MONTHLY_REQUEST_COUNT` / `OVERAGE_REQUEST_LIMIT_EXCEEDED`) não vira cooldown de cota (G5, #637).
- Oportunidades: `KIRO_API_KEY`, custo em créditos via `meteringEvent` e `rateMultiplier`, aviso de risco de suspensão, migração para os hosts `kiro.dev`.
- Confiança: alta para planos, cobrança, OIDC e formas Smithy (código aberto); média para o que vem do binário 3.8.2 (só strings); baixa para headers exigidos hoje e uso por gateway.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Kiro docs | <https://kiro.dev/docs/> | 2026-12-07 |
| Pricing | <https://kiro.dev/pricing/> | 2026-12-07 |
| Billing (créditos, reset, add-on) | <https://kiro.dev/docs/billing/>, `/related-questions/`, `/add-on-credits/`, `/proactive-usage-notifications/` | 2026-12-07 |
| Teto e pré-pagamento de excedente | <https://kiro.dev/blog/cap-prepay-overage/> | post de 2026-07-02 |
| Limites de uso (Enterprise, pooling) | <https://kiro.dev/docs/enterprise/credit-pooling/manage-usage-limits/> | 2026-12-07 |
| Modelos (multiplicadores) | <https://kiro.dev/docs/models/> | 2026-12-07 |
| Slash commands (`/usage`) | <https://kiro.dev/docs/reference/slash-commands/> | 2026-12-07 |
| Autenticação | <https://kiro.dev/docs/getting-started/authentication/> | 2026-11-03 |
| Modo headless / API key | <https://kiro.dev/docs/cli/headless/> | 2026-11-03 |
| Changelog do CLI | <https://kiro.dev/changelog/cli/> | 3.8.2 (2026-12-03) |
| Binário do Kiro CLI (fechado, strings) | <https://prod.download.cli.kiro.dev/stable/latest/manifest.json> | 3.8.2 (build 5a664058) |
| Código do cliente (antecessor, aberto) | <https://github.com/aws/amazon-q-developer-cli> | v1.19.7 (cf39ab6) |
| Mapa de fontes | [fontes/kiro.md](../fontes/kiro.md) | 2026-12-07 |
| Engenharia reversa do Kiro IDE 1.4.5 (terceiros) | <https://github.com/hj01857655/kiro-account-manager/tree/main/docs/Kiro-1.4.5/re> | 2026-12-07 (não confirmado) |
| Gateways de terceiros que leem a cota | Quorinex/Kiro-Go `proxy/kiro_api.go`; jwadow/kiro-gateway PR #100 | 2026-12-07 (não confirmado) |
| Issues do Kiro (suspensões) | <https://github.com/kirodotdev/Kiro/issues> | 2026-11-03 (não confirmado) |

## Contrato

### Planos

Fonte: <https://kiro.dev/pricing/> e <https://kiro.dev/docs/billing/> (2026-12-07).

| Plano | Preço/mês | Créditos/mês | Add-on |
|---|---|---|---|
| Free | $0 | 50 | não |
| Pro | $20 | 1.000 | sim |
| Pro+ | $40 | 2.000 | sim |
| Pro Max | $100 | 5.000 | sim |
| Power | $200 | 10.000 | sim |
| Teams/Enterprise (credit pooling) | $20/assento | 500/assento, em pool | admin compra; pool não usa excedente |

- Add-on: $0,04/crédito, pacotes de $5 (125) a $100, cobrados na hora, expiram em 12 meses. Consumo: plano primeiro, depois trial, depois add-on (o que expira antes primeiro). Sem créditos, o uso **pausa** até comprar add-on ou virar o mês (<https://kiro.dev/docs/billing/add-on-credits/>).
- Excedente pós-pago: para individuais foi substituído pelo saldo pré-pago de add-on; para contas IAM Identity Center/IdP externo existe excedente com teto definido no AWS Service Quotas (<https://kiro.dev/blog/cap-prepay-overage/>, 2026-07-02).
- Primeiro upgrade para Pro: resto do mês grátis + 500 créditos de trial (12 meses).
- Medição: 2 casas decimais, mínimo 0,01 crédito, contado depois da interação. Aviso proativo aos 80% do mês.
- Multiplicadores (<https://kiro.dev/docs/models/>): Auto 1,0x; Sonnet 4.x/5.x 1,3x; Opus 4.5-5 2,2x, Opus 5.5 2,0x; Haiku 4.5 0,4x; Haiku 5.5 0,06x (dobra acima de 100K); GPT-5.6 Sol 4,4x, Terra 2,2x, Luna 0,6x (dobram acima de 272K); Grok 4.7 2,7x (500K, dobra acima de 200K, experimental); Amazon Ergo 1,2x (experimental); Kimi K3 2,4x; DeepSeek 3.2 0,25x; MiniMax M2.5 0,25x, M2.1 0,15x; GLM-5 0,5x; Qwen3 Coder Next 0,05x. Só Enterprise: GPT 6 Luna 0,2x, GPT 6.2 Astra 7,2x, Fable 5.1/5.2 6x.
- Free: Auto, Sonnet 4.5, Sonnet 4.0 (EOL), DeepSeek 3.2, MiniMax M2.5/M2.1, GLM-5, Qwen3 Coder Next.

### Modelos e contexto

- Contexto 1M: GPT-5.6, GPT 6.x, Fable, Opus 4.6-5.5, Sonnet 4.6/5/5.5, Haiku 5.5, Kimi K3, Amazon Ergo. 500K: Grok 4.7. 256K: Qwen3 Coder Next. 200K: Opus 4.5, Sonnet 4.5/4.0, Haiku 4.5, MiniMax, GLM-5. 128K: DeepSeek 3.2.
- Sonnet 4.0 está EOL (2026-10-14); modelo removido falha sem fallback automático.
- Os ids de API vêm de `ListAvailableModels`; a resposta traz `modelId`, `modelName`, `description`, `rateMultiplier`, `rateUnit`, `tokenLimits {maxInputTokens, maxOutputTokens}`, `supportedInputTypes`, `supportsPromptCache` (sdk `amazon-q-developer-cli@v1.19.7` `crates/amzn-codewhisperer-client/src/types/_model.rs`; o 3.8.2 tem ainda `prompt_caching`, `available_origins`, `refusal_fallback_models` nas strings).

### Autenticação

- Métodos (<https://kiro.dev/docs/getting-started/authentication/>): GitHub, Google, AWS Builder ID, IAM Identity Center, IdP externo. Device flow funciona com Builder ID, Identity Center, Google e GitHub.
- AWS SSO OIDC (sdk `amazon-q-developer-cli@v1.19.7` `crates/chat-cli/src/auth/builder_id.rs:172,241,319`, `consts.rs:11,22`): `POST https://oidc.<região>.amazonaws.com/client/register`, `/device_authorization` com `startUrl` (padrão `https://view.awsapps.com/start`), `/token` (device code e refresh). Escopos `codewhisperer:completions|analysis|conversations`.
- Login social usa o serviço de auth próprio `https://prod.us-east-1.auth.desktop.kiro.dev` (string no binário 3.8.2; configurável por `api.kiroauth.service`). O 3.5.0 adicionou `auth.portalUrl` / política `AuthPortalUrl` (<https://kiro.dev/changelog/cli/>).
- **API key** `KIRO_API_KEY` (CLI 2.0+; Pro a Power; desligada por padrão em contas gerenciadas). Se houver login guardado, ele vence a env var (string no 3.8.2). Formato, header e endpoint não documentados `(não confirmado)`.
- O Kiro IDE e gateways de terceiros resolvem um `profileArn` (via `ListAvailableProfiles`/`GetProfile` ou resposta de refresh) e o mandam no corpo ou na query; o 3.8.2 tem o header `x-amzn-kiro-profile-arn`. Se Builder ID funciona sem `profileArn` hoje não está documentado `(não confirmado)`.

### Endpoints

| Serviço | Host (us-east-1) | Operações | Fonte | Ao vivo |
|---|---|---|---|---|
| CodeWhisperer legado | `https://q.us-east-1.amazonaws.com/` (também `q.eu-central-1`) | `GenerateAssistantResponse`, `ListAvailableModels`, `GetUsageLimits`, `ListAvailableProfiles` via `x-amz-target`; também REST `GET /getUsageLimits` | sdk v1.19.7 `crates/chat-cli/src/api_client/endpoints.rs:17-25`; binário 3.8.2 | sonda 2026-12-07: `GET /getUsageLimits` sem token → 400 `ValidationException` "Missing bearer token in the authorization header." |
| KRS (runtime) | `https://runtime.us-east-1.kiro.dev/` (também `eu-central-1`, GovCloud) | `GenerateAssistantResponse` (awsJson 1.0, `x-amz-target`) | binário 3.8.2 `crates/chat-cli-v2/src/api_client/endpoints.rs` | sonda 2026-12-07: POST sem token → 400 `{"__type":"com.amazon.kiro.runtimeservice#ValidationException","message":"Missing bearer token..."}` |
| CPS (plano de controle) | `https://management.us-east-1.kiro.dev/` | `GetUsageLimits`, `ListAvailableModels`, `GetProfile` (IDE: REST `GET /getUsageLimits`, `GET /ListAvailableModels`) | binário 3.8.2; IDE 1.4.5 `(não confirmado)` | sonda 2026-12-07: `GET /getUsageLimits` sem token → 403, `x-amzn-errortype: AccessDeniedException:...com.amazon.kiro.controlplane/` |

- Região: o cliente deriva a região do ARN do perfil (v1.19.7 `endpoints.rs:27-58`); us-east-1 é o padrão.

### Identificação do cliente

- Kiro CLI 3.8.2 (strings): User-Agent com `KiroCLI/3.8.2 KAS/<v>` e `md/appVersion-3.8.2 app/AmazonQ-For-CLI`; headers `x-amzn-kiro-agent-mode`, `x-amzn-kiro-profile-arn`, `x-amzn-kiro-attempt`, `x-amzn-kiro-fallback`. Kiro IDE 1.4.5 tem ainda `x-amzn-kiro-origin`, `-session-id`, `-conversation-id`, `-execution-id`, `-agent-name`, `-client-attribution` `(não confirmado)`.
- Valor `origin`: o enum Smithy tem `AI_EDITOR`, `CLI`, `KIRO_CONSOLE` etc.; o IDE usa `AI_EDITOR`. `KIRO_CLI` (que o Thinker manda) aparece só como prefixo de strings no binário `(não confirmado)`.
- Nenhum gate de versão documentado.

### Clientes permitidos e termos

- Nenhuma fonte primária trata de uso por gateway com o token OAuth. `KIRO_API_KEY` é o caminho oficial para automação.
- Relatos de contas "temporarily suspended" (kirodotdev/Kiro #4963, #6685, #9244, #11397, #12203) `(não confirmado)`. O erro correspondente é `AccessDeniedException` com `reason: TEMPORARILY_SUSPENDED` (enum em sdk v1.19.7 `_access_denied_exception_reason.rs`).

### Erros

| Situação | Forma | Fonte |
|---|---|---|
| Cota do mês esgotada | `{"__type":"ThrottlingException","message":"Maximum Request reached for this month.","reason":"MONTHLY_REQUEST_COUNT"}`; status 400 nos testes do cliente (429 também é tratado como throttling) | sdk v1.19.7 `api_client/mod.rs:542-560`, `:755-760`, `retry_classifier.rs:106-115`; 3.8.2 ainda tem o marcador em `chat-cli-v2/src/api_client/retry_classifier.rs` e a mensagem "The monthly usage limit has been reached" |
| Teto de excedente atingido | `ServiceQuotaExceededException` com `reason: OVERAGE_REQUEST_LIMIT_EXCEEDED` (também `MONTHLY_REQUEST_COUNT`, `CONVERSATION_LIMIT_EXCEEDED`) | sdk v1.19.7 `_service_quota_exceeded_exception_reason.rs` |
| Rate limit | 429 `ThrottlingException`; reasons `DAILY_REQUEST_COUNT`; IDE 1.4.5 tem também `CREDIT_CONSUMPTION_RATE_EXCEEDED`, `USER_REQUEST_RATE_EXCEEDED`, `SERVICE_REQUEST_RATE_EXCEEDED` `(não confirmado)` | sdk v1.19.7 `_throttling_exception_reason.rs` |
| Modelo sobrecarregado | `INSUFFICIENT_MODEL_CAPACITY` (429 ou 500) ou 500 "Encountered unexpectedly high load..."; não é cota | sdk v1.19.7 `api_client/mod.rs:534-551` |
| Contexto estourado | corpo contém "Input is too long." | idem `:533` |
| Conta suspensa | `AccessDeniedException`, `reason: TEMPORARILY_SUSPENDED` | enum v1.19.7 |
| Recurso não suportado | 403 `AccessDeniedException`, `reason: FEATURE_NOT_SUPPORTED` (o IDE silencia isso no GetUsageLimits) | IDE 1.4.5 `(não confirmado)` |
| Modelo inválido | `ValidationException`, `reason: INVALID_MODEL_ID` | enum v1.19.7 |
| Sem token | ver sondas na tabela de Endpoints | sonda 2026-12-07 |

### Cotas, créditos e saldo

1. **Modelo**: créditos mensais por plano (tabela Planos), consumidos com multiplicador por modelo, em frações de 0,01. Reset às 00:00 UTC do dia 1 de cada mês civil (<https://kiro.dev/docs/billing/related-questions/>). Depois do plano: trial, depois add-on pré-pago (individual) ou excedente com teto no Service Quotas (Identity Center). Teams: pool de 500/assento com limite por usuário/grupo/perfil definido no console. Sem janelas de 5 h ou semanais e sem RPM/TPM publicados.
2. **Endpoint de consulta: `GetUsageLimits`** (não documentado publicamente; operação do cliente oficial).
   - awsJson: `POST https://q.us-east-1.amazonaws.com/?origin=…&resourceType=…` com `x-amz-target: AmazonCodeWhispererService.GetUsageLimits`, `Content-Type: application/x-amz-json-1.0` e o mesmo corpo JSON `{profileArn?, origin?, resourceType?, isEmailRequired?}` (sdk v1.19.7 `crates/amzn-codewhisperer-client/src/operation/get_usage_limits.rs:194-252`). O Kiro CLI 3.8.2 tem o mesmo target e os campos `resource_type`/`is_email_required`.
   - REST (Kiro IDE e gateways de terceiros): `GET https://{management.us-east-1.kiro.dev | codewhisperer.us-east-1.amazonaws.com}/getUsageLimits?origin=AI_EDITOR&resourceType=AGENTIC_REQUEST&isEmailRequired=true&profileArn=…` `(não confirmado)`.
   - Credencial: `Authorization: Bearer <access token OAuth>`, a mesma da inferência; o IDE resolve `profileArn` antes (obrigatório para Identity Center, `(não confirmado)` para Builder ID/social). Não consome créditos.
   - Resposta (sdk v1.19.7 `_get_usage_limits_output.rs:5-21` e tipos): `nextDateReset` (timestamp; epoch em segundos no REST), `daysUntilReset`, `usageBreakdownList[]` com `resourceType` (`CREDIT`, `AGENTIC_REQUEST`, `VIBE`, `SPEC`), `displayName`, `currentUsage`/`currentUsageWithPrecision`, `usageLimit`/`usageLimitWithPrecision`, `currentOverages(WithPrecision)`, `overageCharges`, `overageRate`, `overageCap(WithPrecision)`, `currency` (`USD`), `unit`, `nextDateReset`, `freeTrialInfo {freeTrialStatus ACTIVE|EXPIRED, freeTrialExpiry, currentUsage(WithPrecision), usageLimit(WithPrecision)}`; `subscriptionInfo {type (Q_DEVELOPER_STANDALONE_FREE|PRO|PRO_PLUS|POWER…), subscriptionTitle, upgradeCapability, overageCapability}`; `overageConfiguration {overageStatus ENABLED|DISABLED}`; `userInfo {userId, email}` (só com `isEmailRequired`); `limits[]` legado (`type`, `currentUsage`, `totalUsageLimit`, `percentUsed`). O 3.8.2 acrescenta `bonuses[]` (`bonusType`, `displayName`, `currentUsage`, `usageLimit`, `expiresAt`, `daysUntilExpiry`, `status`), `overageCredits`, `addOnMetadata {add_on_total_limit, add_on_total_usage}` e `billingCycleReset` (strings de `chat-cli-v2/src/agent/acp/commands/usage.rs`).
   - Frequência: o IDE guarda em cache e, se a conta não tem o recurso (403 `FEATURE_NOT_SUPPORTED`), não tenta de novo por um tempo `(não confirmado)`. Como a medição atualiza depois da interação, consultar a cada poucos minutos basta.
3. **Cabeçalhos de resposta**: nenhum cabeçalho de cota documentado. O stream traz `meteringEvent {usage, unit}` (créditos gastos no pedido) e `metadataEvent.tokenUsage`. O IDE 1.4.5 conhece `x-amzn-kiro-ratelimit-retry-after` `(não confirmado)`; o CLI 3.8.2 lê `retry-after`/`x-amz-retry-after` (`chat-cli-v2/src/agent/rts/mod.rs`).
4. **Erros de cota**: ver Erros. `MONTHLY_REQUEST_COUNT` = créditos do mês acabaram (o CLI não repete e calcula o reset como dia 1 do mês seguinte, v1.19.7 `cli/chat/mod.rs:1094`); `OVERAGE_REQUEST_LIMIT_EXCEEDED` = teto de excedente; `ThrottlingException` sem esses reasons = rate limit comum; `INSUFFICIENT_MODEL_CAPACITY` = capacidade. O horário de reset não vem no erro: usar `nextDateReset` do GetUsageLimits ou 00:00 UTC do dia 1.
5. **Terceiros** (`não confirmado`): Quorinex/Kiro-Go (`proxy/kiro_api.go`, REST GET em `codewhisperer.us-east-1.amazonaws.com` regionalizado para `q.<região>`, lê `usageBreakdownList[0]`, `bonuses`, `freeTrialInfo` e trata `TEMPORARILY_SUSPENDED`); jwadow/kiro-gateway PR #100 (rota `/v1/usage` com `origin=AI_EDITOR`, `resourceType=AGENTIC_REQUEST`); CLIProxyAPIPlus `internal/auth/kiro/aws_auth.go`; kiro-account-manager (engenharia reversa do IDE 1.4.5).
6. **Recomendação**: dá para monitorar créditos usados/limite/%, trial, bônus/add-on, excedente e data de reset fazendo **polling de GetUsageLimits** com o token OAuth que o Thinker já guarda (o mesmo blob do device flow), via awsJson em `q.us-east-1.amazonaws.com` (mesmo host e formato que o Thinker já usa para `ListAvailableModels`), a cada 5-15 min e após um erro de cota. Complementar com leitura passiva do `meteringEvent` (créditos por pedido, para custo e contagem local entre consultas) e com o cooldown pelo erro `MONTHLY_REQUEST_COUNT` até o reset. Riscos: operação não documentada; pode exigir `profileArn` e `origin` válidos; tráfego fora do padrão do cliente oficial pode pesar no risco de suspensão; o cliente oficial está migrando para `management.*.kiro.dev`.
7. **O que o Thinker faz hoje**: não consulta uso; ignora `meteringEvent` (`packages/backend/src/routing/proxy/kiro-adapter.ts:35-42`); preço 0 (`kiro-adapter.ts:89-111`); `parseQuotaSignal` não reconhece os reasons do Kiro (`packages/backend/src/routing/proxy/quota-reset.ts:23-24,117-134`), então um 429 vira só cooldown de rate limit (15 s padrão, `proxy-fallback.service.ts:205-206,1062-1100`) e um 400 não vira cooldown; uma exceção dentro do stream 200 vira `Error` genérico (`kiro-adapter.ts:991-993`). Sem painel de uso para o Kiro (o slot de URL `usage` existe só para `opencode-go`, `packages/shared/src/provider-urls.ts:246`).

### Formato na rede

Protocolo próprio (não segue nenhum protocolo base): JSON awsJson 1.0 no pedido e AWS event stream binário na resposta.

#### POST / `AmazonCodeWhispererStreamingService.GenerateAssistantResponse` (Kiro/CodeWhisperer)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Headers `Authorization: Bearer`, `Content-Type: application/x-amz-json-1.0`, `x-amz-target`. Corpo `{conversationState:{conversationId?, history[], currentMessage:{userInputMessage}, chatTriggerType: MANUAL, agentContinuationId?, agentTaskType?}, profileArn?}`. `userInputMessage {content, userInputMessageContext?, origin?, images?, modelId?}`; histórico alterna `{userInputMessage}` e `{assistantResponseMessage:{messageId?, content, toolUses?}}`. Sem campo de system: o prompt de sistema vai como texto no conteúdo. Imagens em `images[]` | sdk `amazon-q-developer-cli@v1.19.7` `amzn-codewhisperer-streaming-client/src/types/_conversation_state.rs`, `_user_input_message.rs`, `_assistant_response_message.rs` | sonda 2026-12-07 (só erro sem token) |
| Resposta | Só stream (event stream); não há forma não-stream | sdk v1.19.7 `_chat_response_stream.rs` | não verificado em produção |
| Uso | `metadataEvent.tokenUsage {uncachedInputTokens, outputTokens, totalTokens, cacheReadInputTokens, cacheWriteInputTokens}` (nem sempre vem); `meteringEvent {usage (créditos, float), unit}`; `contextUsagePercentage` em alguns eventos | sdk v1.19.7 `_token_usage.rs`, `_metering_event.rs` | não verificado em produção |
| Stream | AWS event stream binário (prelude + headers `:event-type`, `:message-type` `event`/`exception`, payload JSON, CRC). Eventos: `assistantResponseEvent {content, modelId?}`, `reasoningContentEvent {text, signature?, redactedContent?}`, `toolUseEvent`, `metadataEvent`, `meteringEvent`, `codeReferenceEvent`, `citationEvent`, `followupPromptEvent`, `supplementaryWebLinksEvent`, `messageMetadataEvent`, `invalidStateEvent`, `intentsEvent`, `interactionComponentsEvent`, `toolResultEvent`. Sem terminador explícito: fim do corpo HTTP | sdk v1.19.7 `_chat_response_stream.rs:8-38` | não verificado em produção |
| Ferramentas | Definição em `userInputMessageContext.tools[]: {toolSpecification:{name, description, inputSchema:{json}}}`. Chamada: `toolUseEvent {toolUseId, name, input (fragmento string), stop?}`, fragmentos acumulam por `toolUseId` até `stop`. Várias chamadas no turno = vários `toolUseId` intercalados ou em sequência. Resultado: `userInputMessageContext.toolResults[]: {toolUseId, content[], status: success|error}`. Id gerado pelo servidor; prefixo não documentado. Sem `tool_choice` | sdk v1.19.7 `_tool_use_event.rs`, `_tool_result.rs`, `_tool_specification.rs` | não verificado em produção |
| Raciocínio | `reasoningContentEvent` com `text` e `signature` (ou `redactedContent`); no histórico volta em `assistantResponseMessage.reasoningContent`; o erro `THINKING_SIGNATURE_INVALID` existe (IDE 1.4.5, não confirmado) | sdk v1.19.7 `_reasoning_content_event.rs`, `_assistant_response_message.rs` | não verificado em produção |
| Erro | HTTP: corpo `{"__type":"<ns>#<Exception>","message","reason?"}` mais `x-amzn-requestid` e `x-amzn-errortype`; no stream: frame `:message-type: exception` com `:exception-type` e payload `{message}` | sdk v1.19.7; sonda 2026-12-07 (runtime e management sem token) | sonda 2026-12-07 |

#### POST / `AmazonCodeWhispererService.GetUsageLimits` (Kiro/CodeWhisperer)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Query `profileArn?`, `origin?`, `resourceType?`, `isEmailRequired?` e o mesmo objeto no corpo JSON | sdk v1.19.7 `operation/get_usage_limits.rs:194-252`, `protocol_serde/shape_get_usage_limits_input.rs` | não verificado em produção |
| Resposta | Ver "Cotas, créditos e saldo", item 2 | sdk v1.19.7 `_get_usage_limits_output.rs` | não verificado em produção |
| Erro | Sem token em `q.*`: 400 `ValidationException`; em `management.*`: 403 `AccessDeniedException` | — | sonda 2026-12-07 |

## Como o Thinker implementa hoje

- Provedor `kiro`, assinatura por código de dispositivo, sem chave (`packages/shared/src/providers.ts:294-305`) e `subscriptionAuthMode: 'device_code'` (`packages/shared/src/subscription/configs.ts:239-268`).
- Modelos conhecidos: `kiro/auto`, `claude-opus-5.5`, `claude-sonnet-5.5`, `claude-opus-5`, `claude-sonnet-5`, `claude-opus-4.8`, `claude-sonnet-4.5`, `claude-haiku-4.5`, `deepseek-3.2`, `minimax-m2.5`, `minimax-m2.1`, `glm-5`, `qwen3-coder-next`; contexto padrão 1M, 200K para Sonnet 4.5 e Haiku 4.5 (`configs.ts:243-264`).
- OIDC (`packages/backend/src/routing/oauth/kiro/kiro-oidc.ts:23-41`): região `us-east-1`, start URL `https://view.awsapps.com/start`, cliente público "Thinker", 5 escopos (inclui `taskassist` e `transformations`); URLs editáveis por conta (slots `oidc`, `start_url`, `inference`, `models`, `packages/shared/src/provider-urls.ts:226-231`; defaults em `packages/backend/src/routing/provider-urls/provider-url-defaults.ts:158-162`).
- Login e refresh em `kiro-oauth.service.ts` (device flow com `slow_down`, refresh 60 s antes de expirar, lock).
- Inferência: `KIRO_BASE_URL = https://q.us-east-1.amazonaws.com`, target `GenerateAssistantResponse` (`kiro-adapter.ts:12-14`); headers `Authorization`, `Content-Type`, `x-amz-target` (`kiro-adapter.ts:54-60`) e `x-amzn-kiro-agent-mode: SUPERVISED` (`kiro-adapter.ts:1187`). Sem User-Agent próprio e sem `profileArn`.
- Corpo: `conversationState` com `chatTriggerType: 'MANUAL'`, `agentMode`, `origin: KIRO_CLI` (`kiro-adapter.ts:226`, `674-676`). Despacho em `provider-endpoints.ts:725-730` e `provider-client.ts:478-510` (grava `wire_format: kiro_chat`).
- Stream: decodifica o event stream, mapeia texto, raciocínio e ferramentas para OpenAI; exceção no stream vira `Error` (`kiro-adapter.ts:987-1025`); `meteringEvent` ignorado (`:35-42`); `tokenUsage` lido se vier (`normalizeUsage`, `:840-870`), senão estima por caracteres.
- Descoberta de modelos: `ListAvailableModels` com `origin: 'KIRO_CLI'`, `maxResults: 100`, paginação (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:2377-2420`); `parseKiroModels` lê contexto, ignora `rateMultiplier` e grava preço 0 (`kiro-adapter.ts:89-111`).
- Cota: nenhuma consulta de uso; erro de cota tratado como descrito no item 7 de "Cotas, créditos e saldo".

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-inference.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/kiro-adapter.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/oauth/kiro/` (`kiro-oauth.service.ts`, `kiro-oauth.controller.ts`, `kiro-oidc.ts`)
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/proxy/oauth-credentials.ts`
- `packages/frontend/src/components/DeviceCodeDetailView.tsx`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): `MONTHLY_REQUEST_COUNT` e `OVERAGE_REQUEST_LIMIT_EXCEEDED` (429 ou 400) esfriam a conexão até o dia 1 00:00 UTC (G5 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/client-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GetUsageLimits` (`x-amz-target: AmazonCodeWhispererService.GetUsageLimits`, `origin=KIRO_CLI`), sem `profileArn`; uso do mês, trial e bônus. 403 ou 400 de acesso/validação marcam a consulta como indisponível. Rota não documentada, lida do cliente oficial: parser tolerante, formato de resposta ainda não capturado ao vivo. Sob demanda, periódica para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga. Nunca usa sonda de inferência.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `knownModels` desatualizado com Sonnet 4.0 (EOL) | providers | [#335](https://github.com/patrickbrandao/thinker/issues/335) | resolvida em a09a4f36 (#459) |
| G2 | oportunidade | Aceitar `KIRO_API_KEY` (Pro a Power) além do device flow. Falta confirmar endpoint e header | providers | — | aberta |
| G3 | oportunidade | Contabilizar créditos: ler `meteringEvent.usage` por pedido e `rateMultiplier`/`rateUnit` de `ListAvailableModels` (hoje preço 0 e evento ignorado, `kiro-adapter.ts:35-42,89-111`) | backend-dev | — | aberta |
| G4 | oportunidade | Avisar no cadastro sobre risco de suspensão (`TEMPORARILY_SUSPENDED`) e ausência de termos para gateway | frontend-dev | — | aberta |
| G5 | degradação | `MONTHLY_REQUEST_COUNT` / `OVERAGE_REQUEST_LIMIT_EXCEEDED` não são reconhecidos em `quota-reset.ts:23-24`; 429 vira cooldown de 15 s e 400 nenhum. Sugestão: tratar como cota esgotada com reset às 00:00 UTC do dia 1 | backend-dev | [#637](https://github.com/patrickbrandao/thinker/issues/637) | aberta |
| G6 | oportunidade | Monitorar saldo por `GetUsageLimits` (awsJson em `q.us-east-1`, mesmo token): uso/limite/%, trial, bônus, excedente, `nextDateReset` | backend-dev, frontend-dev | — | aberta |
| G7 | oportunidade | O cliente oficial usa `runtime.<região>.kiro.dev` e `management.<região>.kiro.dev`; o Thinker usa só `q.us-east-1.amazonaws.com`, sem `profileArn` e sem User-Agent. Acompanhar; se o host legado for desligado, vira quebra | providers | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa. Aberta a issue #335 (G1). G2-G4 como oportunidade.
- 2026-12-07: rodada de cotas. Binário do Kiro CLI 3.8.2 obtido e mapeado ([fontes/kiro.md](../fontes/kiro.md)); hosts `runtime`/`management` `.kiro.dev` registrados com sondas; `GetUsageLimits` documentado (forma Smithy v1.19.7 + campos do 3.8.2); cobrança atualizada (reset mensal UTC, add-on pré-pago, teto de excedente); `### Formato na rede` escrito. G1 resolvida; abertas G5 (#637), G6 e G7.
