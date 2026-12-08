---
id: sub-byteplus
categoria: assinatura
entidade: BytePlus ModelArk Coding Plan
agente: sub-byteplus
thinker_ids: [byteplus]
revisado_em: 2026-12-07
versao_observada: docs 2026-11-30 (Subscription overview, lida pelo espelho ai.byteplus.com) + Ark CLI 1.0.77
---

# BytePlus ModelArk Coding Plan (assinatura)

Especificação mantida pelo agente `sub-byteplus` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Plano de assinatura mensal/trimestral (USD) da BytePlus para ferramentas de código: Lite e Pro (Pro cerca de 5x o Lite), mais um plano Team com chave por assento. Cotas contadas em **requisições** (cada chamada de modelo conta uma), em três janelas: 5 h móvel, semanal (segunda 00:00) e mensal (dia da assinatura).
- Chave de API colada, enviada como Bearer. O Coding Plan pessoal usa o **pool comum de chaves** do ModelArk; quem decide se o consumo sai da cota é a URL base (`/api/coding...`). Em `/api/v3` a mesma chave gera cobrança avulsa.
- Dois protocolos no mesmo host: OpenAI em `/api/coding/v3` e Anthropic em `/api/coding`. O Thinker usa os dois.
- Termos: a cota "não vale para chamadas de API" e uso fora de ferramentas de código com IA pode ser tratado como abuso (suspensão do plano ou da conta).
- Cota restante existe numa API de **plano de controle** (`GetCodingPlanUsage`, percentual por janela e horário de reset), assinada com AK/SK ou STS do SSO; a API key do plano não serve. Cota esgotada chega como 429 `QuotaExceeded` com o horário de reset na mensagem, que o Thinker hoje trata como rate limit de 15 s (G4, #641).
- Confiança: média-alta. As páginas de docs.byteplus.com são SPA, mas o espelho `ai.byteplus.com/ark/region:ap-southeast-1/docs/<slug>` é legível. As fontes de cota vêm das skills públicas do Ark CLI oficial e do binário dele (strings).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Página do plano | <https://www.byteplus.com/en/activity/codingplan> | lida em 2026-12-07 (preços não carregam sem JS) |
| Subscription overview (espelho legível) | <https://ai.byteplus.com/ark/region:ap-southeast-1/docs/coding-plan-personal-plan-overview> | "Last updated" 2026-11-30 (data vista em docs.byteplus.com), lida em 2026-12-07 |
| Quick start (espelho) | <https://ai.byteplus.com/ark/region:ap-southeast-1/docs/coding-plan-personal-get-started> | lida em 2026-12-07 |
| FAQ (espelho) | <https://ai.byteplus.com/ark/region:ap-southeast-1/docs/coding-plan-personal-faq> | lida em 2026-12-07 |
| Anúncio de descontinuação (espelho) | <https://ai.byteplus.com/ark/region:ap-southeast-1/docs/coding-plan-personal-model-deprecation> | lida em 2026-12-07 |
| Códigos de erro ModelArk (espelho) | <https://ai.byteplus.com/ark/region:ap-southeast-1/docs/error-codes> | lida em 2026-12-07 |
| Release notes do plano | `/docs/modelark/coding-plan-personal-release-notes` | espelho devolve 404; docs.byteplus.com é SPA |
| Ark CLI oficial (skills + binário) | <https://github.com/byteplus-sdk/ark-cli>, npm `@byteplus/ark-cli` | 1.0.77 (npm), repo `de66129` (2026-12-03); [mapa de fontes](../fontes/ark-cli.md) |
| CodexBar `DoubaoUsageFetcher.swift` (terceiro, Volcengine) | <https://github.com/steipete/CodexBar> | commit `55e7561` (2026-12-06) |
| Relatos de 429 do Coding Plan Volcengine (terceiros) | openclaw/openclaw#58442, yetone/magpie#3251 | 2026-03 e 2026-10 |
| pi-byteplus-modelark (terceiro) | <https://pi.dev/packages/pi-byteplus-modelark> | 1.2.5 (2026-11-03; não relido) |

Dica: use sempre o espelho `ai.byteplus.com/ark/region:ap-southeast-1/docs/<slug>`; o slug é o mesmo de docs.byteplus.com.

## Contrato

### Planos

- Lite e Pro, cobrança em USD, mensal ou trimestral; validade em meses de calendário a partir da compra (Subscription overview, 2026-12-07). Preços não aparecem sem JS; o Ark CLI os devolve via `arkcli plans buy --estimate` (skill `arkcli-pricing`).
- Cotas estimadas em requisições (Subscription overview, 2026-11-30):

  | Janela | Lite | Pro |
  |---|---|---|
  | 5 h (móvel, a partir da primeira requisição) | ~1.900 | ~9.500 |
  | Semana (reinicia segunda 00:00:00) | ~12.000 | ~60.000 |
  | Mês de assinatura (00:00:00 do dia da assinatura) | ~24.000 | ~120.000 |

  O FAQ ainda traz números antigos (Lite 1.200 / 9.000 / 18.000; Pro 6.000 / 45.000 / 90.000, medidos com `dola-seed-2.0-lite` no Claude Code); vale a Subscription overview, mais recente. Um prompt gera de 5 a 30+ chamadas; o modelo de embedding também consome; DeepSeek-V4-Pro consome mais rápido. Fuso das janelas: o Ark CLI informa resets em UTC+08:00.
- Esgotada uma janela, só volta no próximo ciclo; não consome saldo da conta nem outros pacotes.
- Modelos (Quick start, 2026-12-07): `ark-code-latest` (Auto; o modelo de destino é escolhido no console e muda em 3 a 5 min), `dola-seed-2.0-pro`, `dola-seed-2.0-lite`, `dola-seed-2.0-code`, `glm-5.3-flash`, `glm-5.2`, `deepseek-v4.1-flash`, `deepseek-v4-flash`, `deepseek-v4-pro`. GLM-5.2, GLM-5.3-Flash e a família DeepSeek-V4 aceitam contexto de 1M. Disponibilidade varia por região; vale a lista do console.
- Descontinuados em 23/09: GLM-5.1, Kimi-K2.5, GPT-OSS-120B, ByteDance-Seed-Code. No host BytePlus, `ark-code-latest` é o único alias "latest" aceito (`glm-latest`, `kimi-latest` etc. são da Volcengine) (anúncio de descontinuação).
- Team: chave por assento (`GetSeatInfo.Result.ApiKey`), fora do escopo do Thinker. Existe também um "Agent Plan" (pontos AFP, inferência em `/api/plan/v3`), produto separado, não tratado aqui (Ark CLI 1.0.77, string `/api/plan/v3`).

### Autenticação

- Chave de API do ModelArk criada em `https://ai.byteplus.com/ark/region:ap-southeast-1/apiKey` (Quick start). O Coding Plan pessoal usa o pool comum de chaves (`ListApiKeys` + `GetRawApiKey`); só o Team tem chave própria (Ark CLI, `skills/arkcli-auth/references/auth-modes.md`). A afirmação antiga "chave exclusiva do plano" vale só para o Team.
- `Authorization: Bearer <key>`; Claude Code via `ANTHROPIC_AUTH_TOKEN`. Sem OAuth nem refresh. Rotação pessoal invalida a chave antiga na hora (`arkcli plans personal rotate-apikey`).

### Endpoints

| Protocolo | Base URL | Caminho | Quem usa |
|---|---|---|---|
| OpenAI Chat Completions | `https://ark.ap-southeast.bytepluses.com/api/coding/v3` | `/chat/completions`, `/models` | Codex, Cline, Cursor, OpenCode, OpenClaw |
| Anthropic Messages | `https://ark.ap-southeast.bytepluses.com/api/coding` | `/v1/messages` | Claude Code |

- Não usar `https://ark.ap-southeast.bytepluses.com/api/v3`: não consome a cota e gera cobrança (Quick start).
- Exemplo oficial do Claude Code define `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` e, para desligar thinking, `CLAUDE_CODE_EXTRA_BODY={"thinking":{"type":"disabled"}}` (Quick start).
- Listagem `GET /api/coding/v3/models` (OpenAI `data[].id`); o catálogo de controle equivalente é `ListCodingPlanVirtualModelID` (Ark CLI `arkcli-resources-list.md:21`), com `direct_models[].model_name` e `context_window`.

### Identificação do cliente

- Nenhum user agent, cabeçalho ou versão exigidos na doc. O Ark CLI é um configurador (`arkcli helper`), não um cliente de inferência a espelhar.

### Clientes permitidos e termos

- Ferramentas listadas (Subscription overview e menu das docs): Claude Code, Codex, OpenCode, OpenClaw, Hermes Agent, TRAE/TraeCode, WorkBuddy, ZCode, DeepSeek Harness, Roo Code, Cline, Cursor, Kilo Code e "outras ferramentas". A cota é compartilhada entre elas.
- A cota "não vale para chamadas de API"; usar a URL base e a chave fora de ferramentas de código com IA "pode ser identificado como abuso", com risco de desativação do plano ou suspensão da conta (Subscription overview e FAQ). O plano é para desenvolvedor individual.
- Gateway: não há proibição explícita. O próprio Ark CLI instala um gateway local (loopback, macOS) entre o Claude Code Desktop e o plano (`claude-code-desktop.md:30-34`), o que indica que proxy na frente de um harness de código é tolerado. Tráfego que não seja de ferramenta de código (chat genérico, automações, "decisões") é o risco.

### Cotas, créditos e saldo

**Modelo:** assinatura pré-paga com três janelas de requisições (tabela acima). Sem saldo em moeda, sem RPM/TPM publicado para o plano, sem tier grátis. Além das janelas, valem os limites gerais do ModelArk (`AccountRateLimitExceeded`, `RequestBurstTooFast`, `ServerOverloaded`).

**Endpoints de consulta**

| Mecanismo | Endpoint | Credencial | Resposta | Doc? |
|---|---|---|---|---|
| Uso do plano pessoal | RPC `GetCodingPlanUsage`, caminho `/open/GetCodingPlanUsage` no Ark CLI; host provável `open.byteplusapi.com` (`?Action=GetCodingPlanUsage&Version=2024-01-01`, serviço `ark`, região `ap-southeast-1`) ou o BFF `arkbff-ap-southeast1.console.byteplus.com` (não confirmado qual) | plano de controle: AK/SK permanente da conta (assinatura estilo Volcengine/BytePlus OpenAPI) ou STS do SSO. **A API key não assina pedidos de controle** | `Result{Status, UpdateTimestamp (ms), QuotaUsage[{Level: session\|weekly\|monthly, Percent 0-100 usado, ResetTimestamp (s)}]}`; sem `used`/`total`; `QuotaUsage` vazio = sem assinatura ativa | não documentado na doc pública; descrito nas skills do CLI oficial (`arkcli-usage-plan.md:121-134,154`) e presente no binário 1.0.77 |
| Assento Team | `GetSeatInfoUsage`, `ListSeatInfoUsages` | idem | idem por assento | idem |
| Plano que a conta tem | `ListSubscribeTrade` (`BizInfo` = tier) | idem | `Status` Effective/Pending/Expired | idem |
| Console | página Activation Management / Coding Plan management | login no console | uso das 3 janelas | doc (Subscription overview, FAQ) |

- É leitura em tempo real do mesmo backend do console ("1:1"), não conta como uso de inferência. Frequência: nada publicado; o CLI faz uma chamada por comando. O formato de campo `PascalCase` e a forma de `Result` vêm do equivalente Volcengine lido pelo CodexBar (`open.volcengineapi.com`, mesma `Version=2024-01-01`) e das skills; o host BytePlus exato não foi confirmado.
- `usage stats` (tokens por endpoint, atraso de 5 a 30 min) e `billing` não refletem a cota do plano.

**Cabeçalhos da inferência:** nenhum documentado. A sonda sem credencial não trouxe `x-ratelimit-*`. O CodexBar lê `x-ratelimit-limit-requests`, `x-ratelimit-remaining-requests` e `x-ratelimit-reset-requests` numa chamada de 1 token ao endpoint Volcengine `/api/coding/v3` (não confirmado na BytePlus; e essa sonda gasta cota).

**Erros de cota** (doc de erros, 2026-12-07; corpo e reset da Volcengine como pista):

| Caso | HTTP | Código | Como saber o reset |
|---|---|---|---|
| Janela 5 h / semanal / mensal esgotada | 429 | `QuotaExceeded` (doc BytePlus); na Volcengine `AccountQuotaExceeded`, `type: TooManyRequests` | na mensagem: `You have exceeded the <5-hour\|weekly\|monthly> usage quota. It will reset at YYYY-MM-DD HH:MM:SS +0800 CST.` (formato Volcengine, não confirmado na BytePlus). Sem `Retry-After` (relato magpie#3251) |
| Fila de tarefas cheia | 429 | `QuotaExceeded`, mensagem `The request has exceeded the quota.` | curto, tratar como rate limit |
| Assinatura ausente ou expirada | 400 (tipo Forbidden) | `InvalidSubscription` | renovar |
| Modelo fora do plano | 404 | `UnsupportedModel`; OpenClaw relata `The model or endpoint xxx does not exist or you do not have access to it` | n/a |
| Rate limit comum | 429 | `AccountRateLimitExceeded`, `RequestBurstTooFast`, `ServerOverloaded` | backoff |
| Conta em débito (só afeta `/api/v3`) | 403 | `AccountOverdueError` | n/a |

**Terceiros:** CodexBar (Volcengine: AK/SK + `GetCodingPlanUsage`, ou `arkcli usage plan` como subprocesso, ou sonda de 1 token com cabeçalhos), cc-switch (`coding_plan.rs`, Volcengine via `open.volcengineapi.com`), magpie (`volcengine_usage.go`). Nenhum suporta o host BytePlus (não confirmado).

**Recomendação para o Thinker**

1. Agora, sem credencial nova: inferência a partir de erros. Reconhecer o 429 de janela esgotada e esfriar a rota até o reset lido da mensagem (G4, #641). Contagem local de requisições por janela (5 h móvel, semana de segunda em UTC+8, mês do dia da assinatura) dá uma estimativa grosseira, já que o limite é aproximado e o Auto escolhe modelos de custo diferente.
2. Medidor real (percentual e reset por janela) só com `GetCodingPlanUsage`, o que exige que o usuário cadastre um **AK/SK da conta BytePlus** (credencial de nuvem de alto privilégio; recomendar um usuário IAM com política só de leitura do Ark). Riscos: endpoint não documentado e host não confirmado; AK/SK vazado expõe a conta toda. Polling a cada poucos minutos é seguro (não gasta cota).
3. Não sondar com inferência de 1 token: gasta cota e os cabeçalhos não estão confirmados na BytePlus.

**O que o Thinker já faz:** cooldown de cota por corpo de erro (`packages/backend/src/routing/proxy/quota-reset.ts:23-24,117-134`) e por 402, com padrão de 1 h e máximo de 24 h (`packages/backend/src/routing/proxy/proxy-fallback.service.ts:205-213,1062-1101`); nada específico da BytePlus casa ali, então o 429 vira cooldown de 15 s. Não há medidor de uso nem slot `usage` para `byteplus` (`packages/shared/src/provider-urls.ts:254`).

### Formato na rede

Mesmo backend do ModelArk: as diferenças de campos (`thinking`, `reasoning_content`, `encrypted_content`, uso, stream) estão em [`api-byteplus` → Formato na rede](../api/api-byteplus.md#formato-na-rede) e valem aqui com o prefixo `/api/coding`. Abaixo só o que é próprio do plano ou foi verificado nos caminhos do plano.

#### POST /api/coding/v3/chat/completions (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model` = id do plano (lista acima) ou `ark-code-latest`; papel `developer` rejeitado com 400 `The parameter messages.role specified in the request are not valid: invalid value: developer, supported values are: system, assistant, user, tool.`; demais campos como em `api-byteplus` | doc FAQ (2026-12-07) | não verificado em produção |
| Resposta | como `api-byteplus` (`reasoning_content`) | doc chat-api via `api-byteplus` (2026-12-07) | não verificado em produção |
| Uso | como `api-byteplus`; cada chamada conta 1 requisição na cota, independente de tokens | doc Subscription overview (2026-12-07) | não verificado em produção |
| Stream | como `api-byteplus` (`data:`-only SSE, `[DONE]`) | doc via `api-byteplus` | não verificado em produção |
| Ferramentas | como `api-byteplus` | doc via `api-byteplus` | não verificado em produção |
| Raciocínio | como `api-byteplus` | doc via `api-byteplus` | não verificado em produção |
| Erro | `{"error":{"code","message","param","type"}}`, `type` = classe HTTP, cabeçalhos `x-error-code` e `x-request-id`, request id repetido na mensagem; cota esgotada: 429 `QuotaExceeded` com reset na mensagem; sem `retry-after` | doc error-codes (2026-12-07) | sonda 2026-12-07: POST sem credencial `{model:"ark-code-latest",max_tokens:1}` → 401 `{"error":{"code":"AuthenticationError","message":"the API key or AK/SK in the request is missing or invalid. request id: <id>","param":"","type":"Unauthorized"}}`, `x-error-code: AuthN_MissOrInvalidAuthorizationHeader`, `x-request-id`, `server: istio-envoy`, sem `x-ratelimit-*` |

#### GET /api/coding/v3/models

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | OpenAI `{data:[{id,...}]}`; também lista geradores de imagem/vídeo (Seedream/Seedance) | Thinker `provider-model-fetcher.service.ts:533` (suposição do Thinker) | sonda 2026-12-07: GET sem credencial → 401 com o mesmo corpo `AuthenticationError` |

#### POST /api/coding/v1/messages (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Bearer (não `x-api-key`); `thinking.type` `enabled\|disabled` aceito (exemplo oficial desliga com `disabled`); demais como `api-byteplus` `/api/compatible/v1/messages` | doc Quick start (2026-12-07) | não verificado em produção |
| Resposta / Stream / Ferramentas / Raciocínio | como `api-byteplus` (`thinking` com `signature`) | doc via `api-byteplus` | não verificado em produção |
| Uso | `cache_creation_input_tokens` sempre 0 (via `api-byteplus`) | doc via `api-byteplus` | não verificado em produção |
| Erro | corpo no formato ModelArk/OpenAI, **não** no formato Anthropic (`{type:"error",error:{...}}`) | sonda | sonda 2026-12-07: POST sem credencial com `anthropic-version: 2023-06-01` → 401 com o mesmo corpo `AuthenticationError` e cabeçalhos do bloco OpenAI |

## Como o Thinker implementa hoje

- Registro: id `byteplus`, aliases `byteplus-plan`, `byteplus plan`, `modelark`, `modelark-coding-plan`; chave obrigatória, sem prefixo, mínimo 10 caracteres (`packages/shared/src/providers.ts:143-153`).
- Assinatura por token colado, rótulo "ModelArk Coding Plan", `maxContextWindow` 256000 para todo o plano, sem prompt caching nem batching (`packages/shared/src/subscription/configs.ts:50-75`).
- `knownModels` (correspondência exata, só fallback): ark-code-latest, dola-seed-2.0-pro/lite/code, glm-5.3-flash, bytedance-seed-code, glm-5.1, glm-4.7, deepseek-v3.2, deepseek-v4-flash, deepseek-v4-pro, kimi-k2.5, gpt-oss-120b (`packages/shared/src/subscription/configs.ts:55-69`). Faltam `glm-5.2` e `deepseek-v4.1-flash`; quatro estão descontinuados (G5).
- Base `https://ark.ap-southeast.bytepluses.com/api/coding` (`packages/backend/src/routing/proxy/provider-endpoints.ts:228`). Endpoint `byteplus` (OpenAI): `/v3/chat/completions`, Bearer (`provider-endpoints.ts:374-380`). Endpoint `byteplus-anthropic`: `/v1/messages`, Bearer + `anthropic-version`, `skipSubscriptionIdentity` (`provider-endpoints.ts:381-387`, cabeçalhos em `:207`).
- Em assinatura, `byteplus` vira `byteplus-anthropic` (`packages/backend/src/routing/proxy/provider-hooks.ts:20`); sem beta flags da Anthropic (`packages/backend/src/routing/proxy/anthropic-beta.ts:98`). Slots de URL `bothBasic` (`packages/shared/src/provider-urls.ts:254`; comentário em `packages/backend/src/routing/provider-urls/provider-url-defaults.ts:197`).
- Descoberta: `GET .../api/coding/v3/models` com Bearer, sem filtro de lista conhecida, só removendo geradores de mídia (`packages/backend/src/model-discovery/provider-model-fetcher.service.ts:83,409-410,533,1498-1501`). Streaming em `packages/backend/src/model-discovery/model-capabilities.ts:16`.
- Decisões: assinatura BytePlus vetada até para emulação por termos de uso (`packages/shared/src/decision-capabilities.ts:152,500-507`), coerente com os termos atuais.
- Frontend: subtítulo "Ark Code, Seed Code, DeepSeek, GLM, Kimi", somente assinatura, credencial api-key, sem `termsWarning` (`packages/frontend/src/services/providers.ts:242-255`); link da chave `https://console.byteplus.com/ark/region:ark+ap-southeast-1/apiKey` (`packages/frontend/src/services/provider-api-key-urls.ts:45`).
- Cota: nada específico. 429 sem `Retry-After` e sem padrão reconhecido vira cooldown de 15 s (`packages/backend/src/routing/proxy/quota-reset.ts:23-24`, `packages/backend/src/routing/proxy/proxy-fallback.service.ts:205,1062-1101`). Sem medidor de uso.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/shared/src/providers.ts`
- `packages/shared/src/provider-urls.ts`
- `packages/shared/src/decision-capabilities.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/provider-urls/provider-url-defaults.ts`
- `packages/backend/src/model-discovery/model-capabilities.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/frontend/src/components/ProviderIcon.tsx`
- `packages/frontend/src/services/providers.ts`
- `packages/frontend/src/services/provider-api-key-urls.ts`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): 429 `QuotaExceeded` com "reset at ... +0800" esfria a conexão até esse horário; "The request has exceeded the quota." continua limite curto (G4 resolvida).


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Lista de modelos desatualizada e filtro exato escondendo os novos. | `providers` | [#329](https://github.com/patrickbrandao/thinker/issues/329) | resolvida em a09a4f36 (descoberta sem filtro) |
| G2 | oportunidade | Medidor de cota: `GetCodingPlanUsage` devolve percentual e reset das janelas session/weekly/monthly, mas exige AK/SK da conta (ou STS do SSO), não a API key. Opcional: campo AK/SK (IAM só leitura) e polling; confirmar host com captura. Sem isso, só contagem local. | `providers` | (sem issue) | aberta |
| G3 | oportunidade | `maxContextWindow` fixo em 256000, mas GLM-5.2, GLM-5.3-Flash e a família DeepSeek-V4 aceitam 1M (Subscription overview). Usar contexto por modelo (o catálogo de controle traz `context_window`; `/models` talvez também). | `providers` | (sem issue) | aberta |
| G4 | degradação | 429 `QuotaExceeded`/`AccountQuotaExceeded` de janela esgotada (reset na mensagem, sem `Retry-After`) não casa em `quota-reset.ts:23-24`; a rota esfria só 15 s e volta a falhar até o reset. Reconhecer o código + "usage quota", ler `YYYY-MM-DD HH:MM:SS +HHMM`; tratar `InvalidSubscription` como parada longa. | `backend-dev` | [#641](https://github.com/patrickbrandao/thinker/issues/641) | aberta |
| G5 | degradação | `knownModels` (fallback) tem 4 descontinuados (glm-5.1, kimi-k2.5, gpt-oss-120b, bytedance-seed-code) e glm-4.7/deepseek-v3.2 fora da doc; faltam `glm-5.2` e `deepseek-v4.1-flash`. | `providers` | [#643](https://github.com/patrickbrandao/thinker/issues/643) | aberta |
| G6 | oportunidade | Termos dizem que uso fora de ferramentas de código pode levar a suspensão; o card BytePlus não tem `termsWarning` como Gemini, Qwen, MiMo, GLM e Grok (`packages/frontend/src/services/providers.ts:242-255`). | `frontend-dev` | (sem issue) | aberta |

## Histórico

- 2026-11-03: primeira revisão completa. Página do plano lida; docs.byteplus.com é SPA. Abertas G1 (#329), G2, G3.
- 2026-12-07: espelho legível `ai.byteplus.com/.../docs/<slug>` descoberto; Subscription overview (2026-11-30), Quick start, FAQ, descontinuação e erros lidos. Cotas confirmadas em fonte primária (números novos), lista de modelos atual (glm-5.2, deepseek-v4.1-flash), descontinuação de 23/09 confirmada, termos de uso lidos. Chave pessoal vem do pool comum (corrige "chave exclusiva"). Rodada de cotas: `GetCodingPlanUsage` achado nas skills e no binário do Ark CLI 1.0.77 (mapa em `docs/externos/fontes/ark-cli.md`); 429 `QuotaExceeded` com reset. Formato na rede escrito com sondas sem credencial nos três caminhos do plano. G1 resolvida; abertas G4 (#641), G5 (#643), G6; G2 e G3 atualizadas.
