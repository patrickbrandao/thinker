---
id: sub-opencode-go
categoria: assinatura
entidade: OpenCode Go
agente: sub-opencode-go
thinker_ids: [opencode-go]
revisado_em: 2026-12-07
versao_observada: opencode v2.4.5 (commit 891bb1b, docs em services/site); catálogo Go 2026-12-07
---

# OpenCode Go (assinatura)

Especificação mantida pelo agente `sub-opencode-go` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Plano mensal do OpenCode Console com modelos abertos e de parceiros: Go (US$ 10), Go Plus (US$ 40), Go Teams (US$ 20 por membro, mínimo de 2). Mesma lista de modelos e mesmos preços por token; muda só o limite mensal de cada modelo.
- Inferência em `https://opencode.ai/inference/go`, com os quatro protocolos (Chat Completions, Responses, Messages, Gemini) servindo qualquer modelo de texto (o Console traduz). Catálogo público em `GET /inference/go/v1/models` (36 modelos em 2026-12-07, agora com modelos de decisão e de embedding e o campo `go.monthly_usage` por plano).
- Credencial: token OAuth do Console (device code, `client_id` `opencode-cli`) ou chave de API do Console (`oc_sk_...`).
- **Cota:** uma única franquia em dólares, compartilhada por todos os modelos pagos, com três janelas (5 h = 20%, semanal = 50% e zera segunda 00:00 UTC, mensal = 100% e zera na renovação). Cada modelo converte gasto em franquia pelo seu limite mensal. O medidor documentado é `GET /inference/go/v1/usage` com a chave de API; o Thinker usa a rota antiga `/zen/go/v1/usage` e só com login OAuth.
- Toda resposta traz `usage.cost` e `usage.opencode.{billing_source, list_cost, allowance, tokens}`; o Thinker ignora esses campos e estima pelo preço de lista (G5).
- Sem `x-opencode-session` o Go recusa a requisição com 400 `MissingSessionID` antes mesmo de checar a chave (sonda 2026-12-07); o Thinker sempre envia o cabeçalho.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Página do plano OpenCode Go (fonte no repo: `services/site/src/docs/content/console/go.mdx`) | <https://opencode.ai/docs/go/> | lida em 2026-12-07 e no repo em `v2.4.5` |
| Doc da API de inferência, seção Cost (`console/api/inference.mdx`) | <https://opencode.ai/docs/console/api/inference> | 2026-12-07 / `v2.4.5` |
| Doc de harnesses, Base URLs e Sessions (`console/harnesses/index.mdx`) | <https://opencode.ai/docs/console/harnesses> | `v2.4.5` |
| Catálogo público do Go | <https://opencode.ai/inference/go/v1/models> | 2026-12-07, 36 modelos |
| OpenCode repository | <https://github.com/anomalyco/opencode> | tag `v2.4.5` (2026-12-04), commit `891bb1b` |
| Mapa de fontes do cliente OpenCode (dono: `sub-opencode`) | [`docs/externos/fontes/opencode.md`](../fontes/opencode.md) | ainda não escrito em 2026-12-07; este dossiê leu o repo direto |
| Skill opencode2-console-access (MCP thinker-routing) | <https://skills.langwizard.net/skills/opencode2-console-access> | derivada de `86ce19d` (2026-10-27); só o login, conferido em `v2.4.5` |
| Plugins de terceiros que leem a cota (pistas) | [pi-opencode-go-usage](https://pi.dev/packages/pi-opencode-go-usage), [dsh-opencode-go-usage](https://unpkg.com/dsh-opencode-go-usage@1.2.2/README.md), issue [opencode#16513](https://github.com/anomalyco/opencode/issues/16513) | 2026-12-07 (não confirmado) |
| ADR 0009 (interno) | [0009-opencode-catalogo-proprio-e-modelos-gratuitos.md](../../adr/0009-opencode-catalogo-proprio-e-modelos-gratuitos.md) | 2026-11-02 |

## Contrato

### Planos

Fonte: `go.mdx` em `anomalyco/opencode@v2.4.5` (= <https://opencode.ai/docs/go/>, 2026-12-07).

| Plano | Preço | Cobertura |
|---|---|---|
| Go | US$ 10/mês | O membro que assina e as chaves de API do workspace (inclui service accounts) |
| Go Plus | US$ 40/mês | Idem, limites maiores |
| Go Teams | US$ 20 por membro/mês, mínimo 2 membros | Cada membro tem franquia própria, US$ 5/mês acima do Go em cada modelo; service accounts não cobertas |

- Outros membros de um workspace Go/Go Plus usam modelos gratuitos ou o saldo do workspace. Upgrade para Go Teams credita a parte não usada.
- Pagamento pode sair do crédito do workspace; renovação tenta de novo nos dias 1, 3 e 7.
- Modelos (catálogo 2026-12-07): chat: deepseek-v4.1-flash, deepseek-v4-pro, glm-5.4, glm-5.3, glm-5.3-flash, grok-4.7, gpt-6-luna, gpt-5.6-luna, claude-haiku-5-5, gemini-4-argon, kimi-k3.1-pro, kimi-k3, mimo-v2.6-pro, mimo-v2.6-flash, minimax-m4, minimax-m3, minimax-m3.1-flash, qwen4-max, qwen3.8-max, qwen3.8-flash, qwen3.7-plus, muse-spark-1.3/1.2-contributor, hy4, hy4-flash, longcat-2.5, step-5; gratuitos: beam-contributor, iceman-contributor-free, subq-savant-1.4-free (`status: beta`); decisão: jev-1.14, gemini-decision-1, gpt-6-luna-decision; embedding: text-embedding-3-small, qwen3-embedding-8b, gemini-embedding-2. Saíram desde 2026-11-03: glm-5.2, kimi-k2.7-code, mimo-v2.5(-pro), longcat-2.0, step-5-preview, hy3, hy4-preview, beam-free.
- Preços especiais (no catálogo): contexto longo (`cost.text.*.overrides`), DeepSeek em dobro no pico (multiplicador `utc_days`/`utc_hours`), multiplicador por data (`when.date`).
- Privacidade: por padrão o workspace bloqueia endpoints pagos que treinam com os dados e só permite regiões Europa e EUA. DeepSeek e LongCat 2.5 exigem região Global; Muse Spark e Beam Contributor exigem permitir treino. O catálogo marca isso em `go.training`, `go.zdr`, `go.limited_regions`.

### Autenticação

1. **Chave de API do Console** (`oc_sk_...`, `console/harnesses/index.mdx`): `Authorization: Bearer <chave>` em todas as rotas documentadas. Pessoal do assinante ou de service account (Go, Go Plus); pessoal de qualquer membro (Go Teams).
2. **Login do Console (OAuth device code)**, o de `opencode` `/connect` (cliente `v2.4.5`, `packages/core/src/plugin/provider/opencode.ts`):
   - `POST https://opencode.ai/console/auth/device/code` `{"client_id":"opencode-cli","supports_org_scope":true}` → `device_code`, `user_code`, `verification_uri_complete`, `expires_in`, `interval`.
   - `POST .../auth/device/token` com `grant_type` device code; o corpo decide (`authorization_pending`, `slow_down` +5 s, `access_token`).
   - Sucesso: `access_token`, `refresh_token`, `expires_in`, `org_id` opcional. Sem `org_id`, o cliente lê `GET /api/user` e `GET /api/orgs` e escolhe a primeira organização por nome (`opencode.ts:820-850`).
   - Refresh `grant_type: refresh_token`, rotativo; 400 `invalid_grant` = sessão encerrada.
3. Servidor do Console: `https://opencode.ai/console` (`console.opencode.ai` é reescrito).

### Endpoints

Base `https://opencode.ai/inference/go` (`console/harnesses/index.mdx`). Todo protocolo serve todo modelo de texto pago e do Go; o Console encaminha ao endpoint nativo do modelo ou traduz.

| Protocolo | Caminho | Protocolo nativo no catálogo (`api.*`, `recommended_api`) |
|---|---|---|
| Chat Completions | `/openai/v1/chat/completions` | glm, kimi, deepseek, mimo, minimax-m3.1-flash e m4, longcat, step, hy4, gratuitos menos subq |
| Responses | `/openai/v1/responses` | grok-4.7, gpt-6/5.6-luna, muse-spark, subq-savant |
| Messages | `/anthropic/v1/messages` | claude-haiku-5-5, minimax-m3 e m4, qwen |
| Gemini | `/google/v1beta/models/<m>:generateContent` | gemini-4-argon (o catálogo também lista `interactions`, recomendado) |
| Decisão | `/systemone/v1/systemone`, `/openai/v1/decisions` | jev-1.14, gemini-decision-1, gpt-6-luna-decision |
| Embeddings | `/openai/v1/embeddings` | 3 modelos de embedding |
| Catálogo | `GET /v1/models` (público) | todos |
| Medidor | `GET /v1/usage` | ver "Cotas, créditos e saldo" |

- O cliente `v2.4.5` comprime o corpo com gzip (`content-encoding`) para `opencode-go` em host `opencode.ai` (`packages/core/src/model-resolver.ts:304-324`); opcional, `OPENCODE_DISABLE_GZIP` desliga.

### Identificação do cliente

- Regras da página do plano (`go.mdx` "Where can I use it"): tráfego típico de agente de código, **user agent próprio** (ex. `my-coding-agent/1.0`), e `x-opencode-session` estável por conversa. Requisições de decisão e embedding não precisam do cabeçalho. O Console também reconhece os cabeçalhos nativos de sessão de Claude Code, Codex, Hermes e Pi; OpenClaw envia `x-opencode-session`.
- Clientes validados: Hermes ≥ v0.21.6, Claude Code, Codex (preservar o cabeçalho ao passar por proxy), ZCode, Pi, jcode ≥ v0.81.6, OpenClaw (login no navegador ≥ 2026.11.7), Kilo Code CLI (PR #13752), MiMo Code ≥ v0.1.16. Problemáticos: DeepSeek Harness, GitHub Copilot Chat, Kimi Code.
- Cabeçalhos do cliente `v2.4.5` (`packages/core/src/session/model-request.ts:326-336`): `User-Agent: opencode/<canal>/<versão>/<app>`, `x-opencode-client`, `x-opencode-session` (afinidade), `x-opencode-session-id`, `x-opencode-parent-session-id`, `x-session-affinity`, `X-Session-Id`, `x-parent-session-id`, `x-opencode-project`. Versão atual do cliente: `2.4.5` (2026-12-04).

### Clientes permitidos e termos

- Desenhado para o OpenCode e agentes de código semelhantes; tráfego monitorado contra abuso. Nada sobre gateways. Risco de várias pessoas ou agentes atrás de um IP: não confirmado (ADR 0009).
- Limites, modelos e preços podem mudar.

### Erros

| Situação | Status | Corpo | Fonte |
|---|---|---|---|
| Sem `x-opencode-session` | 400 | `{"type":"error","error":{"type":"MissingSessionID","message":"Request is missing x-opencode-session ..."}}` | sonda 2026-12-07 (sem chave, recusado antes da autenticação) |
| Chave ausente/inválida | 401 | `{"type":"error","error":{"type":"AuthError","message":"Unauthorized"}}` | sonda 2026-12-07 no medidor |
| Chave sem Go | 403 | `error.type: "EntitlementError"`, "OpenCode Go subscription required." | `go.mdx` |
| Janela do Go esgotada | 429 | `{"type":"error","error":{"type":"GoUsageLimitError","message":"Go usage limit exceeded"},"metadata":{"workspace":"wrk_...","limitName":"5 hour"}}`; `limitName` ∈ 5 hour, weekly, monthly; o cliente também procura `resetsAt` no envelope e `retry-after` | cliente `v2.4.5`: `app/e2e/regression/composer.spec.ts:437-441`, `tui/src/util/usage-limits.ts:93-112`, `core/src/session/to-session-error.ts:58,124-131` |
| Orçamento do membro | 429 | `BudgetLimitError`, `metadata.coverage` (`models` = por modelo) | `to-session-error.ts:115-121` |
| Saldo do workspace (Extra Usage) zerado | 402 | `CreditLimitExceeded` (não confirmado no Go) | `ai/src/provider-error.ts:80-90`, `tui/src/component/usage.tsx:282` |

O cliente trata 402 e os códigos `gousagelimiterror`, `budgetlimiterror`, `freeusagelimiterror`, `creditlimitexceeded`, `insufficient_quota` como cota (não repete), e `retry-after` em segundos ou data (`ai/src/route/executor.ts:60-70`).

### Cotas, créditos e saldo

**Modelo de cobrança.** Assinatura pré-paga mensal com franquia em dólares (`go.mdx` "Usage limits"):

- Uma franquia compartilhada por todos os modelos pagos (no Go Teams, uma por membro). Cada modelo tem um "limite mensal" em dólares a preço de lista; gastar X num modelo de limite L consome X/L da franquia (ex.: US$ 1,50 num modelo de US$ 15 = 10%). Modelos de decisão e embedding: limite = preço do plano (10/40/15).
- Janelas: **5 h** = 20% da franquia, começa no primeiro uso; **semanal** = 50%, zera segunda 00:00 UTC; **mensal** = 100%, zera no início do período pago.
- Limites mensais por modelo no catálogo, `go.monthly_usage` `{go, go-plus, go-teams}` em US$ (2026-12-07): glm-5.3 200/400/205; deepseek-v4.1-flash e hy4-flash 100/200/105; glm-5.3-flash 60/180/65; minimax-m3, qwen3.7-plus, step-5 60/180/65; hy4, longcat-2.5 60/240/65; kimi-k3.1-pro, mimo-v2.6-flash, muse-spark 60/120/65; qwen3.8-flash 30/90/35; minimax-m3.1-flash 20/80/25; os demais pagos (gpt, grok, claude, gemini, glm-5.4, kimi-k3, qwen4/3.8-max, deepseek-v4-pro, mimo-pro, minimax-m4) 15/60/20; gratuitos `null`.
- Ao esgotar: bloqueio dos modelos pagos (gratuitos continuam), ou, com **Extra Usage** ligado e saldo no Console, cobrança pay-as-you-go. Go Teams começa com Extra Usage ligado.
- Sem limites de taxa (RPM/TPM) publicados.

**Endpoints de consulta.**

| Endpoint | Credencial | Resposta | Notas |
|---|---|---|---|
| `GET https://opencode.ai/inference/go/v1/usage` (documentado) | `Authorization: Bearer <chave de API>`; o cliente oficial manda o token OAuth mais `x-opencode-org-id` | `{"usage":{"rolling","weekly","monthly"}}`, cada um `{status:"ok"\|"rate-limited", percent: inteiro 0-100, resetsAt: ISO 8601 UTC}`; antes do primeiro uso `rolling.resetsAt` = agora + 5 h | 401 `AuthError`, 403 `EntitlementError`. CORS aceita `X-Opencode-Org-Id` e `X-Org-Id`; `cache-control: no-store`. Custo da chamada e frequência: não documentados |
| `GET https://opencode.ai/zen/go/v1/usage` (não documentado, ainda ativo) | o cliente `v2.4.5` usa OAuth + `x-opencode-org-id` (`core/src/usage-limits.ts:152-184`) | mesmo corpo | Mesmos cabeçalhos e 401 da rota nova (sonda 2026-12-07). Terceiros relatam que aceita a chave de API e que o valor fica 1 ponto abaixo do painel (não confirmado) |
| `GET {console}/api/policies/current-budgets` | token + `x-org-id` | orçamentos do membro (`limitDollars`, `spentDollars`, `resetsAt`) | 403 sem orçamentos. É do `sub-opencode`; o cliente ignora orçamentos `coverage: all` para `opencode-go` (`tui/src/util/usage-limits.ts:35-37`) |

- O cliente oficial consulta o medidor ao abrir o diálogo de uso e de novo após cada turno concluído (`app/src/usage/model.tsx:20-32`), com timeout de 15 s; mostra as três janelas como "X% usado, zera em" (`app/src/usage/go-meter.tsx`). Com chave de API sem `orgID` ele não mostra o medidor (`usage-limits.ts:42-43`), mas a doc diz que a chave basta na rota `/inference/go/v1/usage`.

**Uso por resposta** (`console/api/inference.mdx` "Cost"): em `usage` (OpenAI, Anthropic) ou `usageMetadata` (Gemini), no evento final do stream (`include_usage` no Chat Completions, `response.completed`, `message_delta`, último chunk Gemini):

- `cost`: US$ cobrados do saldo; **0 dentro da franquia do Go**, positivo quando o Extra Usage paga.
- `opencode.billing_source`: `free`, `balance`, `go`, `go-plus`, `byok` (revela o plano e se a franquia ou o saldo pagou).
- `opencode.list_cost`: US$ a preço de lista, com pico e contexto longo.
- `opencode.allowance`: quanto a requisição contou na franquia, "em dólares do limite mensal do plano". Interpretação (não confirmada): `list_cost × preço_do_plano / monthly_usage[plano]`, de modo que `allowance / preço_do_plano` = fração da franquia mensal.
- `opencode.tokens`: `input` (sem cache), `output` (com reasoning), `reasoning`, `cache_read`, `cache_write_5m`, `cache_write_1h`.
- O custo é conhecido antes de o medidor atualizar; se a franquia acabar no meio, a cobrança pode ser menor, nunca maior.

**Cabeçalhos de cota na inferência.** Nenhum documentado. As respostas observadas trazem só `x-opencode-log-id` e `server-timing`; `retry-after` aparece no 429 do pay-as-you-go (`api-opencode`, sonda 2026-11-30) e o cliente o lê, mas sua presença no `GoUsageLimitError` não foi vista.

**Erros de cota.** Janela esgotada: 429 `GoUsageLimitError` com `metadata.limitName` e, segundo o cliente, `resetsAt` no envelope (formato a confirmar); o horário exato também sai do medidor (`resetsAt` da janela `rate-limited`). Saldo do Extra Usage zerado: 402. Sem distinção de rate limit comum documentada.

**Terceiros.** Plugins do Pi (`pi-opencode-go-usage`, `pi-go-bars`, `gentle-opencode-go`) e `dsh-opencode-go-usage` leem `GET /zen/go/v1/usage` com a chave de API; versões antigas raspavam o painel com cookie (não confirmado). Nenhum lê cabeçalhos.

**Recomendação para o Thinker.**

1. Medidor: trocar o padrão para `https://opencode.ai/inference/go/v1/usage` e aceitá-lo também com chave de API colada (sem `x-opencode-org-id`); com OAuth, manter `x-opencode-org-id`. Consultar sob demanda e no máximo a cada poucos minutos (ou após uma requisição, como o cliente). Só leitura, sem custo documentado.
2. Leitura passiva por resposta: guardar `usage.opencode.allowance`, `billing_source` e `cost` (o primeiro mede franquia; `cost > 0` ou `billing_source: balance` indica Extra Usage em uso). Dá para acumular por janela localmente entre leituras do medidor.
3. Erro: ao ver `GoUsageLimitError`, resfriar **a conexão inteira** (todos os modelos pagos, não os gratuitos) até o `resetsAt` do corpo, ou da janela `rate-limited` do medidor, em vez de 1 h por modelo.
4. Previsão: `go.monthly_usage` do catálogo permite estimar o % da franquia que cada modelo consome e escolher o mais barato em franquia.

Riscos: a rota `/zen` não é documentada e pode sumir; a semântica exata de `allowance` precisa de captura; polling frequente pode ser visto como abuso (sem limite publicado).

**O que o Thinker já faz.** Ver "Como o Thinker implementa hoje", itens Medidor e Cota esgotada.

### Formato na rede

Os quatro protocolos seguem as bases, com o envelope de erro e o objeto de custo do Console; as diferenças de Chat Completions estão também no [`api-opencode`](../api/api-opencode.md#formato-na-rede), que serve o mesmo backend em `/inference`.

#### `POST /inference/go/openai/v1/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo padrão. Cabeçalho `x-opencode-session` obrigatório (fora decisão/embedding); `Authorization: Bearer`. Corpo pode ir em gzip | doc `go.mdx`, `harnesses/index.mdx` (`v2.4.5`); sdk `anomalyco/opencode@v2.4.5` `core/src/model-resolver.ts` | sonda 2026-12-07: sem o cabeçalho e sem chave → 400 `MissingSessionID` |
| Resposta | Raciocínio em `message.reasoning_content` (`api.chat-completions.compatibility.reasoning_field`) | catálogo Go (2026-12-07) | não verificado em produção |
| Uso | `usage.cost` (US$, 0 dentro da franquia) e `usage.opencode.{billing_source, list_cost, allowance, tokens}` | doc <https://opencode.ai/docs/console/api/inference> (2026-12-07) | não verificado em produção |
| Stream | Custo no chunk final de uso (exige `stream_options.include_usage`); `delta.reasoning_content`; chunks sem `type` podem chegar como keep-alive (o cliente os ignora) | doc inference (2026-12-07); sdk `@v2.4.5` `ai/src/protocols/shared.ts` | não verificado em produção |
| Ferramentas | Sem diferenças conhecidas; `capabilities.tools.choice` do catálogo limita `tool_choice` por modelo (ex.: só `auto` em minimax-m4) | catálogo Go (2026-12-07) | não verificado em produção |
| Raciocínio | `reasoning_content`, sem assinatura | catálogo (2026-12-07) | não verificado em produção |
| Erro | Envelope `{"type":"error","error":{"type","message"},"metadata"?}`; `x-opencode-log-id` em toda resposta. Tipos: `MissingSessionID` 400, `AuthError` 401, `EntitlementError` 403, `GoUsageLimitError` 429 (`metadata.workspace`, `metadata.limitName`), `BudgetLimitError` 429, `CreditLimitExceeded` 402 | doc `go.mdx`; sdk `@v2.4.5` `app/e2e/regression/composer.spec.ts:437-441` | sonda 2026-12-07 (400 `MissingSessionID`, 401 `AuthError` no medidor); 429/402/403 não verificados |

#### `POST /inference/go/openai/v1/responses` (diferenças em relação a [OpenAI Responses](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Como Chat Completions: `x-opencode-session` obrigatório | doc `go.mdx` (`v2.4.5`) | não verificado em produção |
| Uso | `usage.cost` e `usage.opencode.*`; no stream, em `response.completed` | doc inference (2026-12-07) | não verificado em produção |
| Erro | Mesmo envelope do Console | doc / sdk `@v2.4.5` | não verificado em produção |

#### `POST /inference/go/anthropic/v1/messages` (diferenças em relação a [Anthropic Messages](../api/api-anthropic.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `Authorization: Bearer` (token OAuth) ou chave; `anthropic-version: 2023-06-01`; `x-opencode-session` obrigatório | sdk `@v2.4.5` `ai/src/providers/anthropic`; doc `go.mdx` | não verificado em produção |
| Uso | `usage.cost` e `usage.opencode.*`; no stream, em `message_delta` | doc inference (2026-12-07) | não verificado em produção |
| Erro | Envelope do Console (não o `{"type":"error","error":{...}}` da Anthropic com tipos Anthropic): tipos `GoUsageLimitError` etc. | sdk `@v2.4.5` | não verificado em produção |

#### `POST /inference/go/google/v1beta/models/<m>:generateContent` (diferenças em relação a [Gemini](../api/api-gemini.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `x-goog-api-key` (cliente) ou Bearer; `x-opencode-session` obrigatório | sdk `@v2.4.5`; doc `go.mdx` | não verificado em produção |
| Uso | Custo em `usageMetadata` (`cost`, `opencode.*`), no último chunk do stream | doc inference (2026-12-07) | não verificado em produção |
| Erro | Orçamento: `ErrorInfo` no formato Google (cliente procura `coverage`); demais, não confirmado | sdk `@v2.4.5` `to-session-error.ts:114` | não verificado em produção |

## Como o Thinker implementa hoje

Revisado em 2026-12-07.

- **Provedor.** `opencode-go`, "OpenCode Go (beta)", `subscriptionAuthMode: 'device_code'`, aceita chave colada; `maxContextWindow` 200000, sem cache declarado (`packages/shared/src/subscription/configs.ts:284-297`).
- **Login.** Device code com `opencode-cli`, refresh rotativo; após o login lê `/api/user` e `/api/orgs` e escolhe a organização do token ou a primeira por nome, guardando-a em `u` (`packages/backend/src/routing/oauth/opencode/opencode-oauth.service.ts:349-380`). Confere com `v2.4.5`.
- **Endpoints.** `OPENCODE_GO_INFERENCE_BASE = https://opencode.ai/inference/go` (`packages/backend/src/routing/proxy/provider-endpoints.ts:239`); quatro entradas por protocolo em `opencodeEndpoints` (`provider-endpoints.ts:744-795`, Messages com Bearer no OAuth e `x-api-key` na chave colada); decisão em `/inference/go/systemone/v1/systemone` e `/inference/go/openai/v1/decisions` (`provider-endpoints.ts:989-1000`). Sem embeddings. Sem gzip no corpo.
- **Catálogo.** `https://opencode.ai/inference/go/v1/models` (`packages/backend/src/model-discovery/opencode-catalog.service.ts:68`); lê protocolo (`:86-89`, sem `interactions`), preço, faixas e multiplicadores; modelos `type: decision` tratados à parte (`:595`). Não lê `go.monthly_usage` nem `go.training`/`limited_regions`.
- **Custo.** Equivalente em dólar a preço de lista do catálogo; o custo informado é ignorado (`opencode-catalog.service.ts:299-304`, `ignoreReportedCost`). Não lê `usage.opencode.*`.
- **Identificação.** `User-Agent: opencode/latest/2.4.3/cli` e `x-opencode-client: cli` em toda requisição Go e OpenCode (`provider-endpoints.ts:736-742`; `packages/backend/src/common/constants/subscription-clients.ts:25-27`). Cliente atual é `2.4.5`.
- **Sessão.** `x-opencode-session`, `x-opencode-session-id`, `x-session-affinity`, `X-Session-Id` e `x-opencode-project` em toda requisição, do `x-session-key` ou da chave do agente (`packages/backend/src/routing/proxy/provider-hooks.ts:48-67`).
- **Cota esgotada.** `parseQuotaSignal` reconhece `gousagelimiterror` pelo regex genérico, sem ler `limitName` nem `resetsAt` (`packages/backend/src/routing/proxy/quota-reset.ts:23-24,117-134`). O cooldown honra `Retry-After` até 24 h, senão 1 h (`proxy-fallback.service.ts:206-213,1063-1100`); 402 também vira cota. A chave do cooldown inclui o modelo (`proxy-fallback.service.ts:1138-1152`).
- **Medidor.** `readGoUsage` chama `OPENCODE_GO_USAGE_URL = https://opencode.ai/zen/go/v1/usage` (`packages/backend/src/routing/provider-urls/provider-url-constants.ts:41`, editável por conta pela ADR 0012) com Bearer e `x-opencode-org-id`; sem `u` (chave colada) devolve `null`; 403 → `null` (`opencode-oauth.service.ts:529-569`). Exposto em `GET api/v1/oauth/opencode/usage` (`opencode-oauth.controller.ts:39-72`) e exibido uma vez ao abrir o detalhe do provedor (`packages/frontend/src/components/OpencodeGoUsageMeter.tsx:13-45`, `ProviderDetailView.tsx:399`). Não alimenta o roteamento.

Pontos no código:

- `packages/shared/src/subscription/configs.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`
- `packages/backend/src/routing/proxy/provider-endpoints.ts`
- `packages/backend/src/routing/proxy/provider-hooks.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-fallback.service.ts`
- `packages/backend/src/routing/proxy/quota-reset.ts`
- `packages/backend/src/routing/provider-urls/provider-url-constants.ts`, `provider-url-defaults.ts`
- `packages/backend/src/model-discovery/opencode-catalog.service.ts`
- `packages/backend/src/model-discovery/provider-model-fetcher.service.ts`
- `packages/backend/src/routing/oauth/opencode/` (`opencode-oauth.service.ts`, `opencode-oauth.controller.ts`)
- `packages/frontend/src/components/OpencodeGoUsageMeter.tsx`, `ProviderDetailView.tsx`
- Cota e cooldown (2026-12-07, `packages/backend/src/routing/proxy/quota-reset.ts`): `GoUsageLimitError` esfria a conexão inteira até `metadata.resetsAt` (G10 resolvida).
- Consulta de cota (2026-12-07, `packages/backend/src/quota/poll/documented-adapters.ts`, [ADR 0017](../../adr/0017-consulta-de-cota-no-provedor.md)): `GET /inference/go/v1/usage` (rota documentada, no lugar de `/zen/go/v1/usage`), com login do Console (`x-opencode-org-id`) ou chave colada (só Bearer); as três janelas viram barras no painel **Quota**. O endpoint `GET /api/v1/oauth/opencode/usage` e o `OpencodeGoUsageMeter` foram removidos (fecha G8). Leitura com cota disponível solta o cooldown da conexão. Sob demanda, a cada 10 min para conexões em uso e após erro de cota; `THINKER_QUOTA_POLLING=false` desliga.


## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | UA próprio pedido pela página do plano vs. identidade OpenCode no Thinker (`provider-endpoints.ts:736-742`). | providers | [#321](https://github.com/patrickbrandao/thinker/issues/321) | fechada: decisão mantida em #454 e ADR 0009 |
| G2 | degradação | Preço por contexto longo ignorado. | providers | [#317](https://github.com/patrickbrandao/thinker/issues/317) | resolvida (faixa por contexto lida do catálogo) |
| G3 | degradação | Multiplicador por data ignorado. | providers | [#319](https://github.com/patrickbrandao/thinker/issues/319) | resolvida |
| G4 | degradação | Sessão estável por conversa. | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) | resolvida |
| G5 | oportunidade | Toda resposta traz `usage.cost` (0 dentro da franquia), `usage.opencode.allowance` (consumo da franquia), `billing_source` (`go`/`go-plus`/`balance`) e `list_cost`; o Thinker estima pelo preço de lista e não distingue Extra Usage (`opencode-catalog.service.ts:299-304`). Ler esses campos daria consumo real da franquia e o custo real do excedente. | providers | — | aberta |
| G6 | oportunidade | O 429 `GoUsageLimitError` traz `metadata.limitName` e, segundo o cliente, `resetsAt`; o Thinker só reconhece o tipo e, sem `Retry-After`, descansa 1 h: uma janela semanal esgotada é retestada a cada hora e uma de 5 h pode ficar presa mais que o necessário (`quota-reset.ts:23-24`). Ler `resetsAt` do corpo (ou do medidor). | backend-dev | — | aberta |
| G7 | oportunidade | Modelos bloqueados por privacidade/região (`go.training`, `go.limited_regions` no catálogo) entram na descoberta; o erro desses bloqueios não é conhecido. | providers | — | aberta |
| G8 | oportunidade | Chave colada não tem medidor (`opencode-oauth.service.ts:540-541`), mas a doc diz que `GET /inference/go/v1/usage` aceita a chave de API só com Bearer. | backend-dev | — | aberta |
| G9 | oportunidade | O medidor usa a rota não documentada `/zen/go/v1/usage` (`provider-url-constants.ts:41`); a documentada é `/inference/go/v1/usage` (mesmo corpo, sonda 2026-12-07). | backend-dev | — | aberta |
| G10 | degradação | A franquia do Go é única para todos os modelos pagos, mas o cooldown de cota é por modelo (`proxy-fallback.service.ts:1138-1152`): depois de um `GoUsageLimitError`, cada outro modelo pago da mesma conexão é tentado e recusado antes de cair no fallback. Resfriar a conexão para os modelos pagos (não os gratuitos). | backend-dev | [#652](https://github.com/patrickbrandao/thinker/issues/652) | aberta |
| G11 | oportunidade | O catálogo traz `go.monthly_usage` por plano (US$); daria para estimar o % de franquia por requisição e preferir modelos que gastam menos franquia, sem chamar o medidor. | providers | — | aberta |
| G12 | oportunidade | Cliente oficial em `2.4.5`; o Thinker anuncia `2.4.3` (`subscription-clients.ts:25`). Sem gate de versão conhecido; dono da constante: `sub-opencode`/`api-opencode`. | providers | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (página do plano, catálogo com 28 modelos, cliente `v2.2.5`). Abertos G1-G8.
- 2026-12-07: revisão completa com foco em cotas. Lidos: cliente `v2.4.5` (commit `891bb1b`) inclusive as docs do site no repo (`go.mdx`, `api/inference.mdx`, `harnesses/index.mdx`), catálogo Go vivo (36 modelos, `go.monthly_usage`), plugins de terceiros. Novidades: medidor documentado em `/inference/go/v1/usage` com a chave de API; janela semanal zera segunda 00:00 UTC e a de 5 h começa no primeiro uso; franquia única compartilhada; objeto `usage.opencode` com `allowance`, `billing_source`, `list_cost`; corpo do `GoUsageLimitError`; Go Teams com mínimo de 2; modelos de decisão e embedding no Go. Sondas: medidor nas duas rotas (401 `AuthError`), Chat Completions sem chave e sem sessão (400 `MissingSessionID`). Nova subseção "Cotas, créditos e saldo"; `### Formato na rede` passa a cobrir os quatro protocolos (diferenças). Abertos G9-G12; issue só para G10.
