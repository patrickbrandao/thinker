---
id: sub-gemini
categoria: assinatura
entidade: Sign in with Google (Gemini Code Assist)
agente: sub-gemini
thinker_ids: [gemini]
revisado_em: 2026-12-09
versao_observada: gemini-cli v0.73.0 (2026-12-08; v0.74.0-preview.0 sem mudança em code_assist); docs do repositório no mesmo tag; docs.cloud.google.com/gemini/docs/quotas (2026-12-09)
---

# Sign in with Google (Gemini Code Assist) (assinatura)

Especificação mantida pelo agente `sub-gemini` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- O Thinker usa o mesmo caminho do Gemini CLI: OAuth do Google (client público do gemini-cli) e a API interna `cloudcode-pa.googleapis.com/v1internal`, com o envelope `{ model, project, request }`. Endpoints, envelope, client OAuth e escopos conferem com o gemini-cli v0.73.0 (sem mudança relevante desde v0.66.0 em `oauth2.ts`, `server.ts`, `types.ts`; `setup.ts` só mudou a mensagem de inelegibilidade).
- **Risco principal:** os docs do Gemini CLI dizem que usar software de terceiros sobre esse OAuth viola os termos e pode suspender a conta (G1, aviso já no produto).
- **Cota:** limite diário de requisições por usuário (1.000 a 2.000 conforme o plano) e limite por minuto. Dá para ler o restante por modelo sem gastar inferência com `POST :retrieveUserQuota` (mesma credencial OAuth e o `project` do onboarding); o cliente oficial faz isso no início da sessão e após cada resposta (no máximo a cada 30 s). Não há cabeçalho de cota nas respostas.
- Lacunas abertas: G5 (identificação do cliente) e G8 (guardar tier e créditos do `loadCodeAssist`). G6 (consulta de cota) e G7 (erro de capacidade) foram resolvidas no Thinker v0.50.1 e v0.48.5.
- Confiança: alta para endpoints, auth, envelope, cota e classificação de erros (código do cliente oficial); média para formato real dos buckets e valores de reset (precisa de captura).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Gemini CLI repository (code_assist) | <https://github.com/google-gemini/gemini-cli>. Mapa do código: [fontes/gemini-cli.md](../fontes/gemini-cli.md) | tag v0.73.0 (2026-12-08); v0.74.0-preview.0 e nightly 20261209 sem commits em `code_assist`, `models.ts`, `googleQuotaErrors.ts`, `billing`; `packages/core/src/code_assist/*`, `config/config.ts`, `config/models.ts`, `utils/googleQuotaErrors.ts`, `billing/billing.ts`, `cli/src/ui/components/ModelQuotaDisplay.tsx` |
| Quotas and pricing | <https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/quota-and-pricing.md> (o caminho antigo `docs/quota-and-pricing.md` não existe mais) | v0.73.0 (sem mudança desde v0.72.1) |
| Termos e privacidade / FAQ do Gemini CLI | `docs/resources/tos-privacy.md` e `docs/resources/faq.md` no mesmo repositório | v0.73.0 (sem mudança) |
| Gemini Code Assist quotas | <https://docs.cloud.google.com/gemini/docs/quotas> (destino do redirect de `developers.google.com/gemini-code-assist/resources/quotas`) | lido 2026-12-09, sem data na página; sem mudança (Standard 1.500, Enterprise 2.000, limite por minuto sem número) |
| Gemini Code Assist docs | <https://developers.google.com/gemini-code-assist/docs/overview> | lido 2026-12-07; só descreve as edições Standard e Enterprise |

## Contrato

### Planos

Fonte: `docs/resources/quota-and-pricing.md`, v0.73.0; edições Standard/Enterprise confirmadas em docs.cloud.google.com/gemini/docs/quotas (2026-12-09).

| Plano (login com Google) | Requisições por usuário por dia |
|---|---|
| Gemini Code Assist for individuals (free) | 1.000 |
| Google AI Pro | 1.500 |
| Google AI Ultra | 2.000 |
| Code Assist Standard (Google Cloud) | 1.500 |
| Code Assist Enterprise / Workspace AI Ultra | 2.000 |

- Há também limite por usuário por minuto, sem valor publicado, e a disponibilidade depende da demanda. Planos não listados (Google AI Plus, Workspace AI Standard/Plus, AI Expanded) não são suportados.
- Ao esgotar a cota diária, nenhuma requisição passa até o reset (docs.cloud.google.com); a página não diz o fuso nem se a janela é fixa ou móvel. O reset real vem em `resetTime` (cota) e em `quotaResetTimeStamp` (erro), ver abaixo.
- Ids de tier no cliente: `free-tier`, `standard-tier`, `legacy-tier` (`types.ts:150-154`; o próprio código diz que é um subconjunto). Ids de AI Pro/Ultra não aparecem no repositório (não confirmado). Tier efetivo: `paidTier.id ?? currentTier.id ?? 'standard-tier'`; nome exibido: `paidTier.name ?? currentTier.name` (`setup.ts:224-228`).

### Onboarding e detecção de tier

Fonte: `code_assist/setup.ts` e `server.ts`, v0.73.0.

1. Projeto do operador: `GOOGLE_CLOUD_PROJECT` ou, na falta dele, `GOOGLE_CLOUD_PROJECT_ID` (o fallback ficou consistente em todo o cliente em v0.73.0, PR #30493); valor só numérico é rejeitado. Resultado cacheado 30 s por cliente/projeto.
2. `POST :loadCodeAssist` com `{ cloudaicompanionProject?, metadata: { ideType:'IDE_UNSPECIFIED', platform:'PLATFORM_UNSPECIFIED', pluginType:'GEMINI', duetProject? } }`. Resposta: `currentTier`, `paidTier`, `allowedTiers[]`, `ineligibleTiers[]`, `cloudaicompanionProject`. `GeminiUserTier` traz `id`, `name`, `description`, `userDefinedCloudaicompanionProject`, `isDefault`, `privacyNotice`, `hasAcceptedTos`, `hasOnboardedPreviously`, `availableCredits[]`.
3. Se não há `currentTier` e um `ineligibleTiers[]` tem `reasonCode: VALIDATION_REQUIRED` com `validationUrl`, o usuário precisa validar a conta no navegador; o cliente repete até 3 vezes.
4. Com `currentTier`: usa `cloudaicompanionProject` da resposta ou o do operador; sem nenhum dos dois, falha com os `reasonMessage` de `ineligibleTiers` (desde v0.73.0 seguidos de uma dica fixa para contas Google Cloud/Enterprise definirem `GOOGLE_CLOUD_PROJECT`) ou pede `GOOGLE_CLOUD_PROJECT`. Para o Thinker: conta inelegível no free tier quase sempre significa conta Workspace/Cloud que precisa de projeto próprio. **Não chama `onboardUser`** nesse caso.
5. Sem `currentTier`: escolhe o tier `isDefault` de `allowedTiers` (se nenhum, `legacy-tier` com projeto do usuário) e chama `POST :onboardUser` `{ tierId, cloudaicompanionProject, metadata }`. free-tier vai **sem** projeto (com projeto dá `Precondition Failed`). Sondagem a cada 5 s em `GET /v1internal/<operation name>` até `done`, **sem limite de tentativas**; projeto em `response.cloudaicompanionProject.id`.
6. Casos especiais: erro com `ErrorInfo.reason = SECURITY_POLICY_VIOLATED` (VPC-SC) vira `currentTier: standard-tier`; 403 com o projeto padrão `cloudshell-gca` pede projeto próprio (`server.ts:267-294`).
7. `IneligibleTierReasonCode`: `DASHER_USER`, `INELIGIBLE_ACCOUNT`, `NON_USER_ACCOUNT`, `RESTRICTED_AGE`, `RESTRICTED_NETWORK`, `UNKNOWN`, `UNKNOWN_LOCATION`, `UNSUPPORTED_LOCATION`, `VALIDATION_REQUIRED`.
8. `loadCodeAssist` com `mode: 'HEALTH_CHECK'` é usado só para atualizar `paidTier.availableCredits` (`server.ts:296-313`).

### Autenticação

Fonte: `packages/core/src/code_assist/oauth2.ts`, v0.73.0 (sem mudança desde v0.66.0).

- Client OAuth "Desktop app" público: id `681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com`; secret embutido no código (o próprio cliente diz que não é segredo).
- Escopos: `cloud-platform`, `userinfo.email`, `userinfo.profile`.
- Fluxo loopback: `redirect_uri = http://127.0.0.1:<porta livre>/oauth2callback`, `access_type=offline`, `state`, sem `prompt=consent` e sem PKCE. Fluxo por código manual: `redirect_uri = https://codeassist.google.com/authcode` com PKCE S256.
- Endpoints Google padrão (via `google-auth-library`): `accounts.google.com/o/oauth2/v2/auth` e `oauth2.googleapis.com/token`. Access token de cerca de 1 h (padrão do Google, não confirmado no código); refresh pelo `refresh_token`.

### Endpoints

Fonte: `code_assist/server.ts`, `converter.ts`, v0.73.0 (sem mudança desde v0.72.1). Base `https://cloudcode-pa.googleapis.com` (`CODE_ASSIST_ENDPOINT`, sobrescrevível por env), versão `v1internal`, URL `/v1internal:<método>`.

| Método | Uso |
|---|---|
| `POST :loadCodeAssist` | tier, projeto e créditos (ver Onboarding) |
| `POST :onboardUser` + `GET /v1internal/<operation>` | onboarding (operação longa) |
| `POST :generateContent` / `:streamGenerateContent?alt=sse` | chat; ver "Formato na rede" |
| `POST :countTokens` | `{ request: { model: 'models/<id>', contents } }` -> `{ totalTokens }` |
| `POST :retrieveUserQuota` | cota restante por modelo; ver "Cotas, créditos e saldo" |
| `POST :listExperiments`, `:recordCodeAssistMetrics`, `:fetchAdminControls`, `GET :getCodeAssistGlobalUserSetting`, `POST :setCodeAssistGlobalUserSetting` | flags, telemetria e preferências; não necessários para um gateway |

- Não há listagem de modelos no Code Assist; o cliente tem a lista embutida. (`fetchAvailableModels` é citado por plugins de terceiros para o Antigravity, não aparece no gemini-cli; não confirmado.)
- O cliente repete 3 vezes em 429, 499 e 5xx nas chamadas não streaming (`server.ts:431-440`); o stream não tem retry de transporte.

### Modelos aceitos pelo cliente oficial

Fonte: `packages/core/src/config/models.ts`, v0.73.0 (ids iguais aos de v0.66.0).

- Pro: `gemini-2.5-pro` (padrão), `gemini-3-pro-preview`, `gemini-3.1-pro-preview`, `gemini-3.1-pro-preview-customtools`.
- Flash: `gemini-3.5-flash` (base), `gemini-3-flash` (legado CCPA), `gemini-3-flash-preview`, `gemini-3.8-flash` (último, atrás de experimento).
- Flash Lite: `gemini-3.1-flash-lite` (base), `gemini-3.5-flash-lite` (atrás de experimento).
- Gemma: `gemma-4-31b-it`, `gemma-4-26b-a4b-it`.
- `getBackendModelMappings` (`models.ts:144-164`): sem o experimento "latest flash", `gemini-3.5-flash` vai ao backend como `gemini-3-flash`; com ele, `gemini-3.5-flash` e `gemini-3-flash` viram `gemini-3.8-flash`, e `gemini-3.1-flash-lite` vira `gemini-3.5-flash-lite`. A mesma normalização é aplicada aos `modelId` dos buckets de cota (`config.ts:2349-2365`).
- Créditos de overage (Google One AI) só valem para `gemini-3-pro-preview`, `gemini-3.1-pro-preview` e `gemini-3-flash-preview` (`billing.ts:33-37`).

### Identificação do cliente

Fonte: `core/contentGenerator.ts:245-281`, v0.73.0 (a mudança de v0.73.0 nesse arquivo é só no caminho Vertex: projeto por `GOOGLE_CLOUD_PROJECT_ID`).

- User-Agent: `GeminiCLI/<versão>/<modelo> (<plataforma>; <arch>; <surface>)` (prefixo `GeminiCLI-<cliente>` com nome de cliente). Em IDE VS Code: `CloudCodeVSCode/<versão> (aidev_client; os_type=...; os_version=...; arch=...; host_path=...; proxy_client=geminicli)`.
- Extras só por `GEMINI_CLI_CUSTOM_HEADERS`. Autorização: `Authorization: Bearer <access token>`.
- Sem bloqueio de versão visível no código; o uso do User-Agent pelo backend não é público (não confirmado). Cliente que o Thinker espelha: Gemini CLI v0.73.0.

### Clientes permitidos e termos

Fonte: `docs/resources/tos-privacy.md:11-13` e `docs/resources/faq.md:11-18`, v0.73.0 (sem mudança).

- Acessar o Gemini Code Assist por software de terceiros (exemplo: OpenClaw com o OAuth do Gemini CLI) viola os termos e pode levar à suspensão ou encerramento da conta. O FAQ cita Claude Code, OpenClaw e OpenCode e indica chave do Vertex AI ou do AI Studio como caminho suportado.
- Para o Thinker: tráfego por este OAuth é de terceiros (G1, resolvida com aviso). Consultar `retrieveUserQuota` com o mesmo OAuth está no mesmo enquadramento.

### Erros

Fonte: `utils/googleQuotaErrors.ts:229-470` e fixtures em `googleQuotaErrors.test.ts`, v0.73.0 (sem mudança desde v0.72.1). Corpo no padrão `google.rpc` (`error.details[]`). Domínios Code Assist: `cloudcode-pa.googleapis.com` e variantes staging/autopush.

| Situação | Sinal | Tratamento do cliente oficial |
|---|---|---|
| Limite por minuto | 429, `ErrorInfo.reason = RATE_LIMIT_EXCEEDED` com `RetryInfo.retryDelay`; ou `QuotaFailure.violations[].quotaId` / `ErrorInfo.metadata.quota_limit` contendo `PerMinute` | repetível com o atraso (60 s quando só há `PerMinute`); **sem atraso ou atraso > 300 s vira terminal** |
| Cota diária esgotada | 429, `reason = QUOTA_EXHAUSTED`, `metadata: { model, quotaResetDelay, quotaResetTimeStamp (ISO UTC), uiMessage }`, `RetryInfo.retryDelay`; mensagem "You have exhausted your capacity on this model. Your quota will reset after …". Também `quotaId` com `PerDay`/`Daily` | terminal; oferece trocar de modelo, usar créditos ou esperar |
| Limite zero | 429/499/503 com `limit: 0` na mensagem | terminal |
| Teto de gasto | 400/429/499 com "spending cap"/"spend cap" | terminal (novo desde v0.66.0) |
| Capacidade do modelo | 429 ou 503, `reason = MODEL_CAPACITY_EXHAUSTED` / `MODEL_CAPACITY_EXCEEDED`, `metadata.model`, às vezes `RetryInfo` curto (fixture: `9s`); mensagem "No capacity available for model … on the server" | terminal para a requisição; dispara fallback para outro modelo. Não é cota do usuário |
| Créditos | `reason = INSUFFICIENT_G1_CREDITS_BALANCE` | terminal |
| Validação de conta | 403, `reason = VALIDATION_REQUIRED` (domínio cloudcode), link em `Help` ou `metadata.validation_link`/`validation_url` | usuário valida no navegador |
| Modelo inexistente | 404 | `ModelNotFoundError` |
| 503 genérico | 503 com detalhes | repetível |
| Sem credencial | 401 `UNAUTHENTICATED`, `reason = CREDENTIALS_MISSING`, `WWW-Authenticate: Bearer realm="https://accounts.google.com/"` | n/d (sonda 2026-12-07) |
| Projeto exigido / inelegível | `loadCodeAssist` sem projeto ou com `ineligibleTiers[].reasonMessage` | `ProjectIdRequiredError` ou `IneligibleTierError` (motivos + dica de `GOOGLE_CLOUD_PROJECT`, v0.73.0) |

### Cotas, créditos e saldo

**1. Modelo de limite.** Plano de preço fixo com cota diária de requisições por usuário (tabela de Planos) e limite por minuto sem valor publicado. A cota é contada por modelo: `retrieveUserQuota` devolve um bucket por `modelId`, e o cliente agrupa por família (pro, flash, flash-lite) para exibir. Sem saldo em moeda. Nos planos Google AI Pro/Ultra existe um saldo de **créditos Google One AI** (`GOOGLE_ONE_AI`) para overage nos modelos preview elegíveis, usado só se a requisição levar `enabled_credit_types`.

**2. Endpoints de consulta** (não documentados publicamente; usados pelo cliente oficial):

- `POST https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota` (`server.ts:367-374`, v0.73.0). Credencial: o mesmo Bearer OAuth da inferência, sem escopo extra. Corpo `{ project: <cloudaicompanionProject>, userAgent? }` (o cliente envia só `project`, `config.ts:2336-2338`). Resposta `{ buckets: [{ modelId, remainingAmount?, remainingFraction?, resetTime?, tokenType? }] }`: `remainingAmount` é inteiro em string (int64), `remainingFraction` de 0 a 1, `resetTime` timestamp ISO (presumivelmente UTC; não confirmado), `tokenType` sem valores conhecidos no código (não confirmado). O cliente deriva o limite como `remainingAmount / remainingFraction`; sem `remainingAmount` usa escala de 100 (`config.ts:2367-2380`). A presença de um bucket de modelo preview liga o acesso a preview (`config.ts:2393-2397`).
- Frequência do cliente oficial: no início da sessão (`config.ts:1634-1636`), depois de cada resposta se o último dado tem mais de 30 s (`loggingContentGenerator.ts:432-434`, `:585-587`; `config.ts:2409-2417`), e nos comandos `/stats` e `/model`. Não há indício de que a chamada consuma cota; ela não executa modelo (não confirmado com conta real).
- `POST :loadCodeAssist` com `mode: 'HEALTH_CHECK'` e `metadata.duetProject`: devolve `paidTier.availableCredits: [{ creditType: 'GOOGLE_ONE_AI', creditAmount: '<int64>' }]` (`server.ts:296-313`). Também revela o tier (`paidTier.id/name`).
- Exibição: `ModelQuotaDisplay.tsx:108-180` mostra por família a menor `remainingFraction` como % usado e "Resets: <resetTime>".

**3. Cabeçalhos de resposta.** Nenhum. O cliente não lê cabeçalho de cota (grep por `ratelimit`/`x-goog` em `packages/core/src` só acha `x-goog-api-key`); a sonda de 2026-12-07 não mostrou `retry-after` nem request-id. Na inferência, o que traz saldo é o **corpo**: `consumedCredits[]` e `remainingCredits[]` (créditos G1) em cada resposta ou chunk, e `traceId`.

**4. Erros de cota.** Ver tabela "Erros". Janela diária esgotada: `QUOTA_EXHAUSTED` com `quotaResetTimeStamp` (instante absoluto) e `RetryInfo.retryDelay`. Créditos zerados: `INSUFFICIENT_G1_CREDITS_BALANCE`. Rate limit comum: `RATE_LIMIT_EXCEEDED` com `RetryInfo`. Capacidade do servidor (não é do usuário): `MODEL_CAPACITY_EXHAUSTED`/`_EXCEEDED`.

**5. Terceiros.** CodexBar (provider Gemini) chama o mesmo `retrieveUserQuota` com o projeto do `loadCodeAssist` e calcula `percentLeft = remainingFraction * 100` pela menor fração por modelo (<https://www.mintlify.com/steipete/codexbar/providers/gemini>, não confirmado; o comportamento bate com o código oficial). Plugins de quota do OpenCode (`opencode-mystatus`, `opencode-antigravity-quota`) usam `fetchAvailableModels`/Antigravity, outro cliente (não confirmado).

**6. Recomendação para o Thinker.**

- Monitorável: % restante e horário de reset **por modelo**, e o tier/nome do plano; créditos G1 só em contas pagas.
- Mecanismo: polling de `retrieveUserQuota` com o Bearer e o `project` já guardados em `blob.u`, sob demanda no dashboard e/ou depois de respostas com intervalo mínimo de 30 s a alguns minutos (o cliente oficial usa 30 s); guardar tier e créditos lidos uma vez de `loadCodeAssist` no onboarding/refresh. Complementar com leitura passiva de `quotaResetTimeStamp` nos 429 para o cooldown.
- Credencial: a mesma da inferência; nenhuma chave extra.
- Riscos: endpoint interno não documentado (`v1internal`), pode mudar sem aviso; o uso já é tráfego de terceiros pelos termos (G1), e consultas frequentes aumentam a assinatura do gateway; `remainingAmount` pode faltar (só fração); os `modelId` dos buckets usam ids do backend (`gemini-3-flash` em vez de `gemini-3.5-flash`), é preciso normalizar como o cliente faz.

**7. O que o Thinker já faz** (conferido em `main` ee8669e6, 2026-12-09).

- Erros: `quota-reset.ts:295` trata `QUOTA_EXHAUSTED` e `INSUFFICIENT_G1_CREDITS_BALANCE` como cota esgotada do modelo, com reset por `metadata.quotaResetTimeStamp`, depois `quotaResetDelay`, depois `RetryInfo` (`:314-315`, `:333`); `MODEL_CAPACITY_EXHAUSTED` fica no caminho comum de limite curto (`:330-332`); teto de gasto mensal esfria a conexão até o mês seguinte e `PerDay` até a meia-noite do Pacífico (`:336-339`).
- Consulta: `geminiCodeAssistAdapter` (`quota/poll/client-adapters.ts:434-489`, ADR 0017) chama `retrieveUserQuota` com `{project}` do blob, intervalo mínimo 60 s, e cria uma janela diária por `modelId` (a de menor fração quando há vários), com limite derivado como o cliente oficial. Não normaliza os `modelId` do backend (`gemini-3-flash` aparece com esse nome, não como `gemini-3.5-flash`).
- Não guarda tier nem créditos G1 (G8) e não lê `consumedCredits`/`remainingCredits`.

### Formato na rede

Superfície própria: o Code Assist envolve o protocolo Gemini `generateContent` num envelope. O conteúdo de `request` e de `response` segue a [seção canônica do api-gemini](../api/api-gemini.md#formato-na-rede); abaixo, o envelope completo e as diferenças conhecidas do conteúdo. Fonte `sdk` = `google-gemini/gemini-cli@v0.73.0` (arquivos de `code_assist` iguais aos de v0.72.1, exceto a mensagem de `setup.ts`).

#### `POST /v1internal:generateContent` e `POST /v1internal:streamGenerateContent?alt=sse` (envelope Code Assist sobre Gemini generateContent)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{ model, project, user_prompt_id?, request: { contents, systemInstruction?, cachedContent?, tools?, toolConfig?, labels?, safetySettings?, generationConfig?, session_id? }, enabled_credit_types? }`. O modelo vai no envelope (id do backend, ver mapeamento), não no caminho. `session_id` fica **dentro** de `request`; `user_prompt_id` e `enabled_credit_types: ['GOOGLE_ONE_AI']` no topo. `generationConfig` com os campos do Vertex (`temperature`, `topP`, `topK`, `candidateCount`, `maxOutputTokens`, `stopSequences`, `responseMimeType`, `responseJsonSchema`, `responseSchema`, `thinkingConfig`, etc.); `serviceTier` e `store` da API pública não aparecem no tipo | sdk `packages/core/src/code_assist/converter.ts:33-76`, `:129-143`, `:163-176` | não verificado em produção |
| Resposta | `{ response: <GenerateContentResponse sem responseId>, traceId?, consumedCredits?: [{creditType, creditAmount}], remainingCredits?: [...] }`. O cliente usa `traceId` como `responseId`. `response` pode faltar (cliente trata como zero candidatos) | sdk `converter.ts:78-91`, `:145-160` | não verificado em produção |
| Uso | `response.usageMetadata` como no canônico. O cliente recalcula `totalTokenCount = max(prompt + candidates + toolUsePrompt + thoughts, totalTokenCount)`, o que sugere que o total do backend pode omitir parcelas (não confirmado) | sdk `converter.ts:315-350` | não verificado em produção |
| Stream | SSE só com `data:`; cada evento é um envelope inteiro (`{response, traceId, …}`), linhas `data:` consecutivas são unidas com `\n` até a linha em branco; outras linhas são ignoradas. **Sem terminador** (`[DONE]` não existe): termina com o fechamento; o cliente esvazia o buffer se o último evento não tiver linha em branco final. JSON inválido num evento é descartado. `consumedCredits`/`remainingCredits` podem vir em qualquer chunk | sdk `server.ts:470-535`, `:140-181` | não verificado em produção |
| Ferramentas | Iguais ao canônico (dentro de `request.tools`/`toolConfig` e nas partes de `contents`) | sdk `converter.ts:41-51` | não verificado em produção |
| Raciocínio | Igual ao canônico (`thinkingConfig`, partes `thought`, `thoughtSignature`) | sdk `converter.ts:53-76` | não verificado em produção |
| Erro | Corpo `google.rpc.Status` `{error:{code, message, status, details[]}}`; `ErrorInfo.domain = cloudcode-pa.googleapis.com` nos erros de cota; ver tabela "Erros". Sem credencial: 401 com `WWW-Authenticate: Bearer realm="https://accounts.google.com/"`, sem request-id nem `retry-after`. Erro depois do HTTP 200 no stream: não descrito | sdk `utils/googleQuotaErrors.ts`; sonda | sonda 2026-12-07: `POST /v1internal:generateContent` sem credencial, corpo `{"model":"gemini-2.5-flash","request":{"contents":[{"role":"user","parts":[{"text":"x"}]}]}}` → HTTP 401, `content-type: application/json; charset=UTF-8`, `server: ESF`, corpo `{"error":{"code":401,"message":"Request is missing required authentication credential…","status":"UNAUTHENTICATED","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"CREDENTIALS_MISSING","domain":"googleapis.com","metadata":{"method":"google.internal.cloud.code.v1internal.PredictionService.GenerateContent","service":"cloudcode-pa.googleapis.com"}}]}}` |

#### `POST /v1internal:retrieveUserQuota` (própria)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{ project, userAgent? }` | sdk `code_assist/types.ts:250-253` | não verificado em produção |
| Resposta | `{ buckets?: [{ modelId?, remainingAmount? (string int64), remainingFraction? (0-1), resetTime? (timestamp), tokenType? }] }` | sdk `types.ts:255-265`, `config/config.ts:2330-2407` | não verificado em produção |
| Erro | `google.rpc.Status`; o cliente ignora falhas | sdk `config.ts:2402-2405` | não verificado em produção |

#### `POST /v1internal:loadCodeAssist` (própria)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{ cloudaicompanionProject?, metadata: { ideType, platform, pluginType, duetProject?, pluginVersion?, ideVersion?, ideName?, updateChannel? }, mode?: MODE_UNSPECIFIED\|FULL_ELIGIBILITY_CHECK\|HEALTH_CHECK }` | sdk `types.ts:10-76` | não verificado em produção |
| Resposta | `{ currentTier?, paidTier?, allowedTiers?[], ineligibleTiers?[], cloudaicompanionProject? }` com `GeminiUserTier` e `IneligibleTier` como na seção Onboarding | sdk `types.ts:82-124` | não verificado em produção |

## Como o Thinker implementa hoje

Conferido contra `main` (commit ee8669e6) em 2026-12-09.

- **Auth:** OAuth em popup com loopback na porta 1455, PKCE S256, `access_type=offline` e `prompt=consent` (`gemini-oauth.service.ts:48-56`). Client id/secret iguais aos do gemini-cli, montados em runtime (`:20-25`), sobrescrevíveis por `GEMINI_OAUTH_CLIENT_ID` / `GEMINI_OAUTH_CLIENT_SECRET`. URLs em `GEMINI_OAUTH_URLS` (`provider-url-constants.ts`).
- **Onboarding:** `enrichBlob` chama `CodeAssistClientService.onboard` e guarda só o projeto em `blob.u` (`gemini-oauth.service.ts:66-69`); o `tierId` retornado é descartado. `loadCodeAssist` com metadata fixo `{ideType: IDE_UNSPECIFIED, platform: PLATFORM_UNSPECIFIED, pluginType: GEMINI, pluginVersion: '0.1.0'}`, sem `duetProject` nem projeto do operador (`codeassist-client.service.ts:35-40`, `:69-72`). Retorna direto se há projeto **e** `currentTier`; senão chama `onboardUser` com o tier `isDefault` (ou o primeiro), sem projeto, e sonda a cada 5 s até 12 vezes (`:73-112`). Não trata `paidTier`, `ineligibleTiers`, `VALIDATION_REQUIRED`, VPC-SC nem `currentTier` sem projeto (onde o cliente oficial não onboarda). Decisão do mantenedor: só free-tier é suportado (G3).
- **Refresh:** `unwrapToken` renova e preserva `u` (`redirect-pkce-oauth.base.ts`, `oauth-credentials.ts`).
- **Inferência:** endpoint `gemini-subscription`, base `https://cloudcode-pa.googleapis.com`, cabeçalhos `Content-Type` e `Authorization: Bearer`, caminhos `/v1internal:generateContent` e `:streamGenerateContent` (`provider-endpoints.ts:656-666`). Envelope `{ model, project, request }` em `provider-client.ts:901-906`; desembrulho em `codeassist-envelope.ts:14-51` e `proxy-response-handler.ts:604`, `:785`; protocolo `google_code_assist` (`provider-client.ts:143`). Não envia `user_prompt_id`, `session_id`, `enabled_credit_types` nem User-Agent do gemini-cli (G5). Não lê `consumedCredits`/`remainingCredits`.
- **Modelos:** sem listagem upstream; lista fixa em `packages/shared/src/subscription/configs.ts:310-334`: `gemini-3.5-flash`, `gemini-3-flash`, `gemini-3.1-flash-lite`, `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`.
- **Erros e cotas:** ver item 7 de "Cotas, créditos e saldo": cooldown até o reset informado no corpo do erro (G7 resolvida) e consulta de `retrieveUserQuota` no painel de cota (G6 resolvida).
- **Documentação do usuário:** aviso de termos no modal de conexão e na doc (G1).

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts` (classificação dos erros de cota do Code Assist, `:295-339`)
- `packages/backend/src/quota/poll/client-adapters.ts` (`geminiCodeAssistAdapter`, `:434-489`)
- `packages/backend/src/routing/proxy/stream-protocol.ts`
- `packages/backend/src/routing/proxy/oauth-credentials.ts`
- `packages/backend/src/routing/oauth/gemini/` (`gemini-oauth.service.ts`, `gemini-oauth.controller.ts`, `codeassist-client.service.ts`, `codeassist-envelope.ts`)
- `packages/backend/src/routing/oauth/core/redirect-pkce-oauth.base.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`
- `packages/backend/src/live-session/live-stream-normalizer.ts`, `live-conversation.ts` (protocolo `google_code_assist`)
- `packages/backend/src/playground/playground-stream.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Termos do Google proíbem tráfego de terceiros pelo OAuth do Gemini CLI, com risco de suspensão; Thinker não avisava | frontend-dev, docs-ptbr | [#324](https://github.com/patrickbrandao/thinker/issues/324) | resolvida (aviso de termos fixo no modal de conexão e na doc) |
| G2 | degradação | Lista de modelos desatualizada e sem `gemini-3-flash` | providers | [#325](https://github.com/patrickbrandao/thinker/issues/325) | resolvida (lista de modelos atualizada) |
| G3 | degradação | Onboarding só cobre free-tier: ignora `paidTier`, `ineligibleTiers`, `VALIDATION_REQUIRED`, projeto do operador, VPC-SC (`codeassist-client.service.ts:69-112`) | providers | [#326](https://github.com/patrickbrandao/thinker/issues/326) | fechada: documentado que só o free tier funciona (decisão do mantenedor) |
| G4 | degradação | 429 `QUOTA_EXHAUSTED` recebia cooldown de 15 s | providers | [#327](https://github.com/patrickbrandao/thinker/issues/327) | resolvida (cooldown até o reset lido do corpo do erro) |
| G5 | oportunidade | Enviar `user_prompt_id`, `session_id` (dentro de `request`) e User-Agent no estilo do gemini-cli; hoje só Bearer e `Content-Type`, `pluginVersion` fixo `0.1.0` (`provider-endpoints.ts:656-666`, `codeassist-client.service.ts:35-40`) | providers | (sem issue) | aberta |
| G6 | oportunidade | Ler a cota restante por modelo com `:retrieveUserQuota` (`{project}` → buckets `remainingFraction`/`resetTime`) e mostrar no dashboard; normalizar `modelId` como `config.ts:2349-2365` | backend-dev, frontend-dev | (sem issue, por decisão da rodada 2026-12-07) | resolvida em v0.50.1 (b58f9364, `client-adapters.ts:434-489`); resta normalizar `modelId` do backend, cosmético |
| G7 | degradação | `MODEL_CAPACITY_EXHAUSTED` (capacidade do servidor, não cota do usuário) está no conjunto de "cota esgotada"; sem `RetryInfo` o modelo fica 1 h fora da rota (`quota-reset.ts:27-31`, `proxy-fallback.service.ts:1096-1100`). O cliente oficial só troca de modelo naquela requisição. Sugestão: cooldown curto (RetryInfo ou ~60 s); para `QUOTA_EXHAUSTED`, preferir `metadata.quotaResetTimeStamp` | providers, backend-dev | [#600](https://github.com/patrickbrandao/thinker/issues/600) | resolvida em v0.48.5 (e6e5667a, `quota-reset.ts:295-333`) |
| G8 | oportunidade | Guardar tier (`paidTier.id/name ?? currentTier`) e `paidTier.availableCredits` do `loadCodeAssist` no blob para exibir plano e créditos G1; hoje o tier é descartado (`gemini-oauth.service.ts:66-69`) | providers, frontend-dev | (sem issue) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra gemini-cli v0.66.0. Registradas G1 a G6; issues #324 a #327.
- 2026-12-07: revisão contra gemini-cli v0.72.1 (dd310c7b1f60). Sem mudança em OAuth, onboarding e tipos; stream SSE agora esvazia o último evento sem linha em branco; uso recalcula `totalTokenCount`; erros novos: teto de gasto e `RATE_LIMIT_EXCEEDED` sem atraso como terminal; 404 vira `ModelNotFoundError`. Detalhado onboarding/tier, adicionada a seção "Cotas, créditos e saldo" (`retrieveUserQuota`, `HEALTH_CHECK`, `quotaResetTimeStamp`) e escrito "Formato na rede" (doc+sonda). Fonte de cotas do Code Assist agora em docs.cloud.google.com. Novas G7 (#600) e G8. Criado o mapa [fontes/gemini-cli.md](../fontes/gemini-cli.md).
- 2026-12-09: revisão contra gemini-cli v0.73.0 (v0.74.0-preview.0 sem mudança em `code_assist`). Única mudança no escopo: `IneligibleTierError` passa a anexar dica de `GOOGLE_CLOUD_PROJECT` e o fallback `GOOGLE_CLOUD_PROJECT_ID` ficou consistente. Página de cotas do Code Assist sem mudança. G6 resolvida (v0.50.1) e G7 resolvida (v0.48.5, #600 fechada). Abertas: G5 e G8.
