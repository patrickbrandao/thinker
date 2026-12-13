---
id: harness-claude-app
categoria: harness
entidade: Claude (desktop app)
agente: harness-claude-app
thinker_ids: [claude-app]
revisado_em: 2026-12-09
versao_observada: Claude Desktop 18.57950.1 (docs claude.com 2026-12-09)
---

# Claude (desktop app) (harness)

Especificação mantida pelo agente `harness-claude-app` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- A entidade é o **Claude Desktop** (abas Chat, Cowork e Code) em **modo 3P** (inferência de terceiros). Chat, Cowork e Code rodam o **Claude Code embutido**, que é quem manda os pedidos ao gateway; para cabeçalhos e campos de corpo a doc remete ao guia de compatibilidade do Claude Code (dossiê `harness-claude-code`).
- Aponta para um gateway só com `inferenceProvider = gateway`, `inferenceGatewayBaseUrl` e `inferenceGatewayApiKey` (janela Developer > Configure Third-Party Inference, MDM, arquivo local ou bootstrap). Não lê `ANTHROPIC_BASE_URL`.
- **URL base confirmada:** sem `/v1`; o app acrescenta `/v1/messages` (gateway, tabela "Configure the app", 2026-12-09). O snippet do Thinker já faz isso.
- Superfície: Anthropic Messages. Obrigatório `POST /v1/messages` com streaming e tool use; `GET /v1/models` opcional (descoberta mostra só ids reconhecidamente Claude).
- **Novidades que pesam para o Thinker desde 2026-11-03:** Auto mode server checks ligado por padrão (6.28899.2): campo `safeguards` + beta `dangerous-tool-use-2026-09-03`, resposta `safeguard_results` (G6); MCP tool search ligado por padrão em gateways (18.57950.1); requisitos de "preserved thinking" (repassar `system`/`tools`/`messages` e a rejeição sem alteração); retentativa sem `stream` na compactação.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Deploy Claude Desktop on 3P with an LLM gateway (fonte principal) | <https://claude.com/docs/third-party/claude-desktop/gateway> | 2026-12-09 (lida inteira) |
| Configuration changelog (chaves por versão do app) | <https://claude.com/docs/cowork/3p/configuration-changelog> | v18.57950.1, 2026-12-08 |
| Models and effort levels | <https://claude.com/docs/third-party/claude-desktop/models> | 2026-12-09 |
| Configuration reference (chaves `inference*`) | <https://claude.com/docs/third-party/claude-desktop/configuration> | 2026-11-03 (sem releitura; mudanças vistas pelo changelog) |
| In-app configuration | <https://claude.com/docs/third-party/claude-desktop/in-app-configuration> | 2026-11-03 |
| Connect Claude Code to an LLM gateway, seção Desktop app | <https://code.claude.com/docs/en/llm-gateway-connect.md> | 2026-11-03 |
| Gateway compatibility guide (cabeçalhos/campos do Claude Code embutido) | <https://code.claude.com/docs/en/llm-gateway-protocol> | ver dossiê `harness-claude-code` |
| Guias de terceiros (LiteLLM, Zuplo etc.) | pesquisa web 2026-11-03 | só pistas, `(não confirmado)` |
| ~~support.claude.com~~ (semente) | — | descartada: a documentação 3P fica em claude.com/docs |

Não há código-fonte público do app (Electron fechado). A evidência é documentação oficial e changelog de configuração.

## Contrato

### Configuração do gateway

- UI: Help > Troubleshooting > Enable Developer Mode, depois Developer > Configure Third-Party Inference. Connection: Inference provider = **Gateway**; Credential kind (Static API key, Interactive sign-in, Helper script, `external-idp`); Gateway base URL; Gateway API key; Gateway auth scheme. "Apply Changes" grava e reinicia; "Export" gera `.mobileconfig`/`.reg`. Configuração lida uma vez na abertura: fechar e reabrir a cada mudança. Fonte: gateway (2026-12-09).
- Chaves:

| Chave | Significado |
|---|---|
| `inferenceProvider` | `gateway` liga o modo 3P com gateway (outros: `anthropic`, `bedrock`, `mantle`, `vertex`, `foundry`) |
| `inferenceGatewayBaseUrl` | origem do gateway **sem `/v1`**; o app acrescenta `/v1/messages` (1.2581.0+) |
| `inferenceGatewayApiKey` | chave (placeholder se o gateway não tem chave) |
| `inferenceGatewayAuthScheme` | `bearer` (padrão) ou `x-api-key` (1.3036.0+); `sso` obsoleto, use `inferenceCredentialKind: "interactive"` |
| `inferenceCredentialKind`, `inferenceCredentialHelper*`, `inferenceGatewayOidc`, `inferenceIdpOidc` | origem da credencial (estática, script, SSO OIDC/PKCE público) |
| `inferenceCustomHeaders` | cabeçalhos fixos extras em todo pedido |
| `inferenceStreamIdleTimeoutSec` | 300-1800, padrão 300: segundos extras sobre ~5 min de pings; sem pings, falha ~1 min após esse valor; sem cabeçalhos de resposta, 15 min no máximo; na aba Code, 16 min de silêncio encerram (acima de 900 não muda nada) |
| `inferenceGatewayAutoModeServerChecks` | **ligado quando ausente desde 6.28899.2 (2026-11-19)**; ver "Auto mode" |
| `toolSearchEnabled` | **ligado quando ausente na maioria dos gateways desde 18.57950.1 (2026-12-08)**; `false` desliga |
| `inferenceModels`, `modelDiscoveryEnabled`, `modelPrefer1mContext`, `defaultModelEffort`, `alwaysStartWithDefaultModel` | seleção de modelo |

- Erros de TLS (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`): falta certificado intermediário ou CA privada; o teste de conexão da janela pode passar mesmo assim.

### Seleção de modelo

- Sem `inferenceModels`, o seletor vem de `GET /v1/models` e **só entram ids reconhecidamente Claude**; o primeiro vira padrão. Erro em `/v1/models` cai em `inferenceModels`; gateway que trava atrasa até 10 s. Se todos os itens de `inferenceModels` são ids completos, o app nem chama `/v1/models`.
- Campos lidos de cada modelo em `/v1/models`: `id`, `display_name`, `description`, `supports_1m: true` ou `max_input_tokens >= 1000000`, `anthropic_family_tier` (`sonnet`, `opus`...) e `is_family_default`. O tier marcado é usado quando o app ou um subagente pede um tier (ex.: subagente com `sonnet`), mesmo com outro modelo escolhido (gateway, 2026-12-09).
- `inferenceModels`: strings ou `{name, labelOverride, supports1m, prefer1m, behavesAs, maxEffort, ...}`; o app envia `name`. `behavesAs` (4.29.0+) exige id completo (`claude-sonnet-5`), não família; dá Effort/Thinking **e a janela do modelo citado**. Id não reconhecido sem `behavesAs`: 200K e sem Effort. Id com versão (`acme-claude-sonnet-4-6`) é tratado como aquele modelo seja qual for `behavesAs` (models, 2026-12-09).
- Janela: id reconhecido com 1M nativo assume 1M (2.19675.0+); Code compacta perto de 400K nesses modelos (18.19841.1+). Para id desconhecido com janela maior: `behavesAs`, `supports1m`+`prefer1m`, ou `CLAUDE_CODE_MAX_CONTEXT_TOKENS` nas managed settings.
- `supports1m`/tier marcado exige aceitar o beta `context-1m-2025-08-07`; um 400 cuja mensagem cita esse valor faz a sessão reenviar sem ele.

### Cabeçalhos e sessão

- Autenticação: `Authorization: Bearer` (padrão) ou `x-api-key`; SSO manda o token do IdP como Bearer.
- Demais cabeçalhos (`anthropic-version`, `anthropic-beta`, `x-claude-code-session-id` etc.) vêm do Claude Code embutido; a doc do Desktop remete ao guia de compatibilidade do Claude Code. Betas citados pelo Desktop: `context-1m-2025-08-07`, `tool-search-tool-2025-10-19`, `dangerous-tool-use-2026-09-03`. Os demais betas experimentais do Claude Code ficam desligados em gateways.
- `user-agent` do Desktop: não documentado `(não confirmado)`.

### Outros endpoints

- `GET /v1/models` (opcional). `count_tokens` não é citado pela doc do Desktop (o Claude Code embutido pode chamá-lo; ver `harness-claude-code`).
- Fora do gateway no modo 3P: relatórios de falha (desde 18.19841.1 vão a claude.ai, não Sentry), auto-update, catálogo de modelos; sem tráfego para o Thinker.

### Recursos usados

- Streaming SSE sem buffer, com `ping` repassado; tool use; `cache_control`; `usage` **inalterado** com `cache_creation_input_tokens` e `cache_read_input_tokens` (sem eles a sessão subconta e não compacta a tempo); compactação por pedido de resumo; thinking/Effort; imagens; MCP.
- **Compactação sem stream:** após certas falhas de stream, o Claude Code reenvia o resumo com `stream: false`; corpo vazio, HTML, SSE ou JSON fora do formato Messages dá "API returned an empty or malformed response".
- **MCP tool search** (padrão em gateways desde 18.57950.1): pedidos levam `tool-search-tool-2025-10-19` no `anthropic-beta`, ferramentas com carga adiada (`defer_loading`) e blocos `tool_reference`. Recusa com 400/422: a sessão reenvia sem tool search; outro status (ex.: 403): toda mensagem falha até `toolSearchEnabled=false`.
- **Preserved thinking:** o provedor amarra cada bloco de thinking ao `system`/`tools`/`messages` anteriores; o gateway deve repassá-los sem alteração (exceto marcas `cache_control`), incluindo o bloco de atribuição que o Claude Code põe primeiro em `system`. Rejeição `400` "bound to a different conversation" deve chegar intacta: a sessão remove o thinking anterior e repete. Em 18.19841.1+, um `422` com a mensagem do provedor também serve; `400`/`422` com texto do gateway leva a até dois reenvios (igual, depois sem `thinking`/`redacted_thinking`), mesmo com `x-should-retry: false`; outro status ou erro dentro de stream 200 quebra toda mensagem seguinte.

### Auto mode (checagem no servidor)

- Ligado quando ausente desde 6.28899.2. Pedidos em Auto (e em Plan, enquanto Auto estiver disponível) levam o campo de topo `safeguards` (regras, pastas, nome de usuário, estado git; chaves desconhecidas podem aparecer) e `dangerous-tool-use-2026-09-03` no `anthropic-beta`; a sessão continua mandando o beta depois de sair de Auto.
- O gateway deve repassar ambos e devolver sem alteração `safeguard_results` (em `delta` do evento `message_delta`) e o `id` de cada `tool_use` (`content_block_start`). Bedrock: usar InvokeModel e copiar o valor para `anthropic_beta` do corpo; Converse não serve.
- Sem veredito ou com recusa `400`/`403`/`422` ou `500`/`502` **sem** `request-id`: card "Auto mode switched to its built-in safety check"; em Code o usuário tem 5 min para Continue, senão o turno termina. `401`/`404`/`413` ou `500`/`502` **com** `request-id`: todo turno em Auto falha. A checagem embutida é temporária e a Anthropic pode encerrá-la para organizações que encaminham à Claude API; aí Code pede aprovação por ação.
- `inferenceGatewayAutoModeServerChecks: false` mantém a checagem embutida (vence `CLAUDE_CODE_AUTO_MODE_SERVER`).

### Erros e retentativas

- Erro do upstream deve sair com status e corpo originais (compactação, betas recusados e preserved thinking dependem do texto).
- `402` com `{"type":"error","error":{"type":"billing_error","message":...}}`: cartão "Billing issue", sem retentativa (4.4212.0+); evitar na mensagem frases do próprio app ("usage limit", "credit balance is too low"...).
- `429`: retenta ~3 min ou mais, salvo `x-should-retry: false`. `401`/`403`: cartão de credencial. `400`: "Invalid request". `504`/`524` ou timeout no resumo: proxy fechou a resposta.

### Snippet de setup do Thinker

Esperado: Inference provider Gateway, Gateway base URL = origem do Thinker sem `/v1`, chave `thk_...`, auth `bearer`, e `inferenceModels` com `auto` e os modelos virtuais (com `labelOverride` e `behavesAs`). Recomendável incluir `inferenceGatewayAutoModeServerChecks: false` enquanto as rotas não forem só Anthropic (G6) e escolher `behavesAs` coerente com a janela real das rotas (G7).

### Formato na rede

Base: [Anthropic Messages](../api/api-anthropic.md#formato-na-rede) (seção canônica em `api-anthropic`). O Desktop não fala o protocolo sozinho: quem envia é o Claude Code embutido, cujo delta completo está em [`harness-claude-code`](harness-claude-code.md#formato-na-rede). Abaixo, só o que a documentação do Desktop acrescenta.

#### POST /v1/messages (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | URL = `inferenceGatewayBaseUrl` + `/v1/messages`; auth `Authorization: Bearer` ou `x-api-key`; mais `inferenceCustomHeaders`. Em Auto: campo de topo `safeguards: {...}` (chaves abertas) + beta `dangerous-tool-use-2026-09-03`. Com `supports1m`/tier marcado: beta `context-1m-2025-08-07`. Resumo de compactação pode vir com `stream: false` | doc https://claude.com/docs/third-party/claude-desktop/gateway (2026-12-09) | não verificado em produção |
| Resposta | Sem stream: corpo Messages válido obrigatório (senão "empty or malformed response") | doc gateway (2026-12-09) | não verificado em produção |
| Uso | `usage` idêntico ao do upstream, com `cache_creation_input_tokens` e `cache_read_input_tokens`; usado para decidir quando compactar | doc gateway (2026-12-09) | não verificado em produção |
| Stream | SSE sem buffer, `ping` (ou linhas `:`) repassados; ~5 min só de pings + `inferenceStreamIdleTimeoutSec`. Em Auto: `message_delta.delta.safeguard_results` deve chegar intacto; ids de `tool_use` em `content_block_start` inalterados | doc gateway (2026-12-09) | não verificado em produção |
| Ferramentas | Tool search (padrão em gateways desde 18.57950.1): ferramentas `defer_loading`, blocos `tool_reference` e beta `tool-search-tool-2025-10-19`; recusa 400/422 faz reenviar sem tool search | doc gateway (2026-12-09) | não verificado em produção |
| Raciocínio | Blocos `thinking`/`redacted_thinking` de turnos anteriores voltam; `system`/`tools`/`messages` devem ir ao provedor sem alteração (exceto `cache_control`); rejeição "bound to a different conversation" repassada intacta | doc gateway (2026-12-09) | não verificado em produção |
| Erro | Corpo `{type:"error", error:{type, message}}`; `402 billing_error` mostra a mensagem; `429` + `x-should-retry`; presença de `request-id` em 500/502 muda o tratamento em Auto; 400 citando `context-1m-2025-08-07` faz reenviar sem o beta | doc gateway (2026-12-09) | não verificado em produção |

#### GET /v1/models (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | Lê por modelo `id`, `display_name`, `description`, `supports_1m` ou `max_input_tokens`, `anthropic_family_tier`, `is_family_default`; filtra ids que não parecem Claude | doc gateway (2026-12-09) | não verificado em produção |

## Como o Thinker implementa hoje

Commit lido: `main` em `ee8669e6` (v0.50.7), 2026-12-09.

- Plataforma: `claude-app` (`packages/shared/src/agent-type.ts:29`), superfície `messages` (`:80`), rótulo "Claude (APP)" (`:112`), categoria `personal` (`:137`), ícone (`:148`).
- Snippet: `getClaudeAppConfigSnippet` (`packages/shared/src/setup-snippets.ts:486-505`) gera `inferenceProvider: gateway`, `inferenceGatewayBaseUrl` sem `/v1` (`stripV1Suffix`, `:494`), `inferenceGatewayAuthScheme: bearer` e `inferenceModels` com `auto` + virtuais, cada um com `labelOverride: "Thinker <nome>"` e `behavesAs: 'claude-sonnet-5-5'`. Não define `inferenceGatewayAutoModeServerChecks` nem `toolSearchEnabled`. Registrado em `:554`.
- Guia no painel: `packages/frontend/src/components/ClaudeAppSetup.tsx:24-70` (campos, snippet, aviso de que a URL vai sem `/v1`); i18n em `packages/frontend/src/i18n/locales/*/harnesses.ts` (`claudeApp*`); doc de usuário `docs/usuario/conectar-harnesses.md:317`.
- Rotas: `GET /v1/models` (`packages/backend/src/routing/proxy/proxy.controller.ts:318`), `GET /v1/models/:id` (`:435`), `POST /v1/messages/count_tokens` (`:503`, repassa à Anthropic ou estima; v0.21.0), `POST /v1/messages` (`:661`).
- `/v1/models` para chamador com `anthropic-version`: `toAnthropicModel` (`proxy.controller.ts:216-227`) devolve `type`, `id`, `display_name`, `created_at`, `max_input_tokens`, `max_tokens`, `capabilities`. Sem `description`, `supports_1m`, `anthropic_family_tier`, `is_family_default`. `auto` e virtuais publicam `context_length` (`:366-385`).
- Messages -> Anthropic (host `api.anthropic.com` ou conta Anthropic sobrescrita): corpo passa por `applyAnthropicMessagesMutations` (`anthropic-adapter.ts:596`; muda `max_tokens`, schemas de `output_config`, `cache_control`, injeta bloco de identidade de assinatura no início de `system`), chamado em `provider-client.ts:933`; betas do chamador mesclados em `provider-client.ts:958` (`anthropic-beta.ts`, sem allowlist, até 20 flags/1024 bytes). Campos desconhecidos como `safeguards` seguem no corpo. Resposta repassada byte a byte (`proxy-response-handler.ts:630-656` stream, `:796` sem stream), então `safeguard_results`, `usage.cache_creation` e ids de `tool_use` passam.
- Messages -> outro protocolo: `messagesToChatCompletionsRequest` (`anthropic-messages-adapter.ts:375`) descarta campos desconhecidos (`safeguards`); `dropUnsupportedAnthropicTools` (`:334`, chamado em `provider-client.ts:474`) remove ferramentas de servidor (incl. a de tool search); ferramentas `defer_loading` viram funções comuns. Anthropic-compatíveis de terceiros recebem o corpo nativo **sem** os betas do chamador.
- Erros: status do upstream mantido; mensagem estruturada preservada, sem estrutura vira genérica em produção (`proxy-error-sanitizer.ts:228-246`); erro de contexto classificado como `context_length_exceeded` com a mensagem do provedor (`:198-226`). Não há `402 billing_error` próprio do Thinker (grep sem resultado).
- Sessão: `harness-session.ts` lê `x-claude-code-session-id` (`:25`, `:76`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/ClaudeAppSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `packages/frontend/src/i18n/locales/pt-BR/harnesses.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/proxy-error-sanitizer.ts`
- `packages/backend/src/routing/proxy/context-window-fit.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem guia nem snippet para o Claude Desktop (modo 3P). | frontend-dev / docs-ptbr | [#368](https://github.com/patrickbrandao/thinker/issues/368) | resolvida (guia e snippet; URL sem `/v1` agora confirmada pela doc) |
| G2 | degradação | Id de sessão do Claude Code embutido não lido. | backend-dev | [#320](https://github.com/patrickbrandao/thinker/issues/320) | resolvida (`harness-session.ts`) |
| G3 | oportunidade | `/v1/models` em formato Anthropic já tem `display_name` e `max_input_tokens`; faltam `description`, `supports_1m`, `anthropic_family_tier` + `is_family_default` (o tier marcado é usado por subagentes que pedem `sonnet`/`opus`). | backend-dev | — | aberta (parcial) |
| G4 | oportunidade | `usage.cache_creation` e mensagem de "too long" já passam na rota nativa Anthropic. Falta devolver `402` com `billing_error` quando um limite de gasto do Thinker bloquear a chave (cartão "Billing issue"). | backend-dev | — | aberta (reduzida) |
| G5 | oportunidade | Servir `POST /v1/messages/count_tokens`. | backend-dev | — | resolvida em v0.21.0 (e52dfa9e) |
| G6 | degradação | Auto mode server checks ligado por padrão (6.28899.2): em rotas traduzidas `safeguards` some e não há `safeguard_results` (card e espera de 5 min em Code a cada sessão); em Anthropic-compatíveis o campo vai sem o beta (provável 400). Snippet não desliga a chave; `safeguards` (dados pessoais) entra nas gravações. | backend-dev / frontend-dev | [#711](https://github.com/patrickbrandao/thinker/issues/711) | aberta |
| G7 | degradação | Snippet põe `behavesAs: claude-sonnet-5-5` em `auto` e virtuais: o app assume janela de 1M mesmo com rotas menores; a compactação depende do erro de contexto chegar como o do provedor `(não confirmado)`. | frontend-dev / backend-dev | [#714](https://github.com/patrickbrandao/thinker/issues/714) | resolvida (`behavesAs` escolhido pela janela em `getClaudeAppConfigSnippet`) |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (Claude Desktop 4.16336.0, docs 3P). G1 (#368), G2 (#320), G3-G5 oportunidade.
- 2026-12-09: revisão periódica (Desktop 18.57950.1). URL base sem `/v1` confirmada. Novos: Auto mode server checks ligado por padrão (6.28899.2), tool search padrão em gateways (18.57950.1), requisitos de preserved thinking, resumo sem stream, `anthropic_family_tier` para subagentes. G1, G2, G5 resolvidas; G3 e G4 reduzidas; abertas G6 (#711) e G7 (#714). Formato na rede escrito (só doc).
