---
id: harness-claude-code
categoria: harness
entidade: Claude Code
agente: harness-claude-code
thinker_ids: [claude-code]
revisado_em: 2026-12-09
versao_observada: claude-code v2.1.340 (next; latest 2.1.337, stable 2.1.332; docs 2026-12-09)
---

# Claude Code (harness)

Especificação mantida pelo agente `harness-claude-code` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Claude Code (CLI, extensão VS Code, SDK) fala **Anthropic Messages** (`POST /v1/messages?beta=true`) e é apontado para um gateway por `ANTHROPIC_BASE_URL` mais uma credencial (`ANTHROPIC_AUTH_TOKEN` ou `ANTHROPIC_API_KEY`). O "guia de compatibilidade de gateway" pede repassar `anthropic-beta`/`anthropic-version` e campos do corpo sem alterar, tratando cabeçalhos e campos como listas abertas.
- **Sessão:** toda requisição leva `x-claude-code-session-id`; subagentes acrescentam `x-claude-code-agent-id` e, aninhados, `x-claude-code-parent-agent-id`. O Thinker já lê os dois primeiros (G1 resolvida).
- **Mudança que afeta o Thinker (2.1.323):** um id de modelo que o cliente não reconhece (como `auto` ou um modelo virtual) passou a ter janela assumida de **1M** em vez de 200K. Sessões roteadas para modelos menores só compactam quando o upstream recusa por tamanho, e o cliente só reconhece essa recusa por `Prompt is too long` ou `capability_rejected: prompt_too_long` (G6, G7).
- Novo par beta+campo para o modo auto: `dangerous-tool-use-2026-09-03` + `safeguards` no pedido, `safeguard_results` na resposta (revisão do classificador no servidor).
- Erros 400/422 que o cliente não reconhece agora disparam até duas retentativas (igual, depois sem thinking anterior) desde 2.1.334.
- Última versão vista: **2.1.340** (dist-tag `next`, 2026-12-08); `latest` 2.1.337, `stable` 2.1.332. Cadência: várias versões por semana.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Claude Code repository and CHANGELOG | <https://github.com/anthropics/claude-code> | 2.1.340 (CHANGELOG.md de 2.1.319 a 2.1.340 filtrado por gateway, cabeçalhos, betas, modelos e erros em 2026-12-09) |
| Gateway compatibility guide (fonte principal de cabeçalhos e betas) | <https://code.claude.com/docs/en/llm-gateway-protocol.md> | 2026-12-09 |
| Connect Claude Code to an LLM gateway | <https://code.claude.com/docs/en/llm-gateway-connect.md> | 2026-12-09 |
| LLM gateway (visão geral) | <https://code.claude.com/docs/en/llm-gateway> | 2026-12-09 |
| Model configuration | <https://code.claude.com/docs/en/model-config.md> | 2026-12-09 |
| Errors reference | <https://code.claude.com/docs/en/errors.md> | 2026-12-09 (seção "Prompt is too long") |
| Settings and environment variables | <https://docs.claude.com/en/docs/claude-code/settings> (redireciona para code.claude.com) | não relido; variáveis conferidas pelo CHANGELOG e guias acima |
| npm @anthropic-ai/claude-code | <https://www.npmjs.com/package/@anthropic-ai/claude-code> | 2.1.340 (`npm view`, 2026-12-09; dist-tags `stable` 2.1.332, `latest` 2.1.337, `next` 2.1.340) |

O host `docs.claude.com` foi substituído por `code.claude.com`. O repositório público só tem changelog, issues e plugins; não há código-fonte do cliente para ler, então a evidência é documentação oficial e CHANGELOG.

## Contrato

### Configuração do gateway

- Superfície: Anthropic Messages. Endpoints: `POST /v1/messages?beta=true` (casar pelo caminho) e `POST /v1/messages/count_tokens` (opcional; sem ele o cliente usa estimativa por caracteres e `/context` fica aproximado). Fonte: llm-gateway-protocol.
- Tráfego de partida que pode falhar sem quebrar nada: `HEAD /api/hello` (aquecimento).
- Variáveis: `ANTHROPIC_BASE_URL` (sem `/v1`), `ANTHROPIC_AUTH_TOKEN` (`Authorization: Bearer`), `ANTHROPIC_API_KEY` (`x-api-key`), `apiKeyHelper` (envia nos dois). A credencial tem precedência sobre login claude.ai. Só `ANTHROPIC_BASE_URL` sem credencial mantém o login e envia o flag OAuth no `anthropic-beta`.
- Podem ficar em `~/.claude/settings.json` no bloco `env`. `env` de projeto só vale após o prompt de confiança.
- `ANTHROPIC_CUSTOM_HEADERS`: pares `Nome: Valor` por linha (`\n` no JSON); um cabeçalho customizado com valor não vazio substitui o embutido de mesmo nome.
- `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` corta telemetria e atualização. Com telemetria ou feature flags desligadas atrás de gateway, o modo auto (2.1.319+) não tem fallback para o classificador local: ações que precisam de revisão são perguntadas ou negadas (`CLAUDE_CODE_AUTO_MODE_SERVER=0` mantém o classificador local).
- **Janela de contexto para id não reconhecido** (2.1.323+): assumida em **1M** (antes 200K). Ajustes, do model-config "Correct the window for a gateway or custom model ID":
  - `CLAUDE_CODE_MAX_CONTEXT_TOKENS=<n>`: para id não reconhecido sem `[1m]`, vale sozinho e a compactação proativa passa a respeitar a janela declarada; para id que começa com `claude-` exige 2.1.324+.
  - `CLAUDE_CODE_DISABLE_1M_CONTEXT=1`: volta a 200K para ids sem `[1m]` e para modelos 1M nativos.
  - Sufixo `[1m]` no id: força 1M.
  - `modelOverrides` / `modelPicker.behavesAs`: trata um alias do gateway como um modelo Claude conhecido.
  - `CLAUDE_CODE_DISABLE_UNKNOWN_MODEL_WINDOW_ENFORCEMENT=1`: só compacta depois que o upstream recusar por tamanho com texto reconhecido.
  - CHANGELOG 2.1.323 avisa: sessões em modelos de outros fornecedores com janela menor podem falhar a cada turno até `/clear` se a janela não for declarada.
- Auto-compactação: nos modelos 1M atuais, ponto automático perto de 400K (2.1.333, em rollout; ativo com terceiros ou telemetria off). Para id não reconhecido, compacta na janela assumida.
- Recuperação de 413 por limite de tamanho do gateway melhorada (2.1.331).
- Desktop e Remote Control não usam esse caminho.

### Seleção de modelo

- Precedência: `/model`, `--model`, `ANTHROPIC_MODEL`, `model` do settings, `ANTHROPIC_DEFAULT_MODEL`. A chave `model` não é validada na partida.
- Aliases na API Anthropic (model-config, histórico de versões): `opus` → `claude-opus-5-5` (2.1.280), `sonnet` → `claude-sonnet-5-5` (2.1.284), `haiku` → `claude-haiku-5-5` (2.1.293), `fable` → `claude-fable-5-2` (2.1.321), `best` = `opus` (2.1.321). Atrás de `ANTHROPIC_BASE_URL` o cliente envia esses ids Anthropic. Remapeáveis por `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL` (+ `_NAME`, `_DESCRIPTION`). `_SUPPORTED_CAPABILITIES` **não** vale atrás de `ANTHROPIC_BASE_URL`.
- `ANTHROPIC_SMALL_FAST_MODEL` está **depreciado** em favor de `ANTHROPIC_DEFAULT_HAIKU_MODEL` (model-config).
- Tarefas de fundo: modelo principal; Haiku padrão só com chave de Console em `ANTHROPIC_API_KEY`/`apiKeyHelper` e sem `ANTHROPIC_AUTH_TOKEN`.
- Subagentes herdam o modelo, salvo `model:` na definição; `CLAUDE_CODE_SUBAGENT_MODEL` / `_FORCE`. Um agente com `model: haiku` envia `claude-haiku-5-5`.
- Modo auto (permissões) recusa, atrás de gateway, modelo cujo nome contém "haiku" exceto `claude-haiku-5-5` (2.1.323).
- Descoberta: opt-in `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`. `GET /v1/models?limit=1000`, timeout 3 s (`CLAUDE_CODE_GATEWAY_MODEL_DISCOVERY_TIMEOUT_MS`), redirecionamento = falha, `Authorization` e `x-api-key`. Lê `data[].id`, `display_name` (opcional; `null` tolerado desde 2.1.335), `description`; **só mantém ids com `claude` ou `anthropic`**. Cache em `~/.claude/cache/gateway-models.json`. `ANTHROPIC_CUSTOM_MODEL_OPTION` ou `modelPicker` acrescentam ids fora do filtro.

### Cabeçalhos e sessão

Sempre enviados (llm-gateway-protocol, "Request headers"):

| Cabeçalho | Quando / significado | Desde |
|---|---|---|
| `Authorization` / `x-api-key` | credencial do gateway | sempre |
| `anthropic-version` | `2023-06-01` | sempre |
| `anthropic-beta` | lista por vírgulas; repassar verbatim, sem allowlist; inclui o flag OAuth com login claude.ai | sempre |
| `x-claude-code-session-id` | id da sessão | 2.1.86 |
| `x-claude-code-agent-id` | subagente emissor; novo a cada spawn; teammates reutilizam id estável | 2.1.139 |
| `x-claude-code-parent-agent-id` | agente que lançou o emissor, só aninhados | 2.1.139 |

`claude -p` dentro de uma sessão usa id próprio; `CLAUDE_CODE_DISABLE_NESTED_SESSION_ID=1` volta ao da sessão pai (2.1.317).

Cabeçalhos de dica (2.1.273+; atrás de URL base customizada só com `CLAUDE_CODE_GATEWAY_HINT_HEADERS=1`; `=0` desliga em todo lugar; valores ASCII, nunca conteúdo):

| Cabeçalho | Valores |
|---|---|
| `x-claude-code-request-class` | `main`, `subagent`, `workflow`, `compaction`, `auxiliary`; toda requisição |
| `x-claude-code-agent-type` | `Explore`, `Plan`, `general-purpose`, `custom`, `teammate`, `fork`; só turnos do subagente |
| `x-claude-code-compaction` | `auto`, `manual`, `reactive`; só no pedido de resumo |
| `x-claude-code-context-compacted` | mesmos valores; uma vez, no primeiro pedido principal após compactar |
| `x-claude-code-prev-tool-durations` | `Nome=ms;Nome=ms`, percent-encoding, até 32 entradas e 4 KB; ausente em compactação, side requests e primeiro pedido do prompt |
| `x-claude-code-prompt-id` | UUID por prompt do usuário, compartilhado com os subagentes (2.1.283) |
| `x-claude-code-managed-settings-checksum` | checksum das managed settings; só quando elas ligam as dicas (2.1.327) |

Bloco de atribuição no `system`: repassar o array inalterado, bloco em primeiro; estável por conversa atrás de URL base customizada desde 2.1.181; `CLAUDE_CODE_ATTRIBUTION_HEADER=0` o omite. `user-agent` `claude-cli/<versão> (external, cli)`; `x-app` e `x-stainless-*` também saem `(formato exato não confirmado)`.

### Outros endpoints

| Endpoint | Observação |
|---|---|
| `POST /v1/messages/count_tokens` | opcional; ausência vira estimativa. Sem resposta, antes travava `/context` por minutos (corrigido em 2.1.333) |
| `GET /v1/models?limit=1000` | só com descoberta habilitada |
| `HEAD /api/hello` | aquecimento, pode falhar |
| `api.anthropic.com` direto | verificação de modo rápido, WebFetch; fora do gateway |

### Recursos usados

Streaming SSE completo até `message_stop`; `ping` mantém vivo (watchdog 300 s atrás de URL base; `CLAUDE_STREAM_IDLE_TIMEOUT_MS` passou a valer em gateways em 2.1.328); `cache_control` em `system` e `messages`, inclusive `role: "system"` mid-conversa; TTL 1 h com `extended-cache-ttl`; thinking `adaptive` (sem beta; ids desconhecidos recebem); `context_management`; `output_config` (effort, format, task_budget); **effort por turno**: em Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1/5.2, um beta acompanha `output_config.effort` em entradas `role: "system"`, inclusive entradas com conteúdo vazio; campos beta de ferramenta (`strict`, `defer_loading`, `tool_reference`); advisor; **revisão no servidor do modo auto** (`dangerous-tool-use-2026-09-03` + `safeguards`, resposta `safeguard_results`; tool-use ids não podem ser reescritos); `metadata.user_id` pode conter `"fallback_check":1` em pedidos do classificador (não rejeitar); imagens; subagentes paralelos; compactação. Fine-grained tool streaming fica desligado atrás de URL base salvo `CLAUDE_CODE_ENABLE_FINE_GRAINED_TOOL_STREAMING=1`.

### Erros e retentativas

- Recuperação por texto do erro do upstream (repassar corpo sem reembrulhar, ou incluir `capability_rejected: <token>` na mensagem): `thinking.type`, `role: "system"` em `messages`, `cache_control` nessas entradas, assinatura de thinking (`bound to a different conversation`), advisor (`Input tag '...'`), `output_config.effort` (`effort-2025-11-24`), `context_management` (`Extra inputs are not permitted`), beta nomeado (`Unexpected value(s)` ou `capability_rejected: beta_header:<valor>`), tool search, revisão do modo auto (400 que cita o beta ou `safeguards`).
- **400/422 não reconhecido** (2.1.334+): se o pedido tinha thinking anterior, o cliente reenvia o mesmo corpo e, se falhar de novo, sem os blocos de thinking. `CLAUDE_CODE_DISABLE_REPLAYED_THINKING_PROBE=1` desliga. O gateway vê pedidos repetidos.
- **Prompt longo demais**: reconhecido por `Prompt is too long` ou `capability_rejected: prompt_too_long` (desde 2.1.228); dispara compactação reativa. Texto reescrito para outra forma impede a recuperação (errors.md; model-config).
- `auto_mode_gateway_check_retired` em `error.details.error_code` (ou na mensagem) num 400 faz o cliente pedir aprovação ao usuário; manter status e código se reescrever erros.
- `max_tokens` acima do limite do gateway: retentativa automática no limite citado (removida em 2.1.329, restaurada em 2.1.330); `CLAUDE_CODE_MAX_OUTPUT_TOKENS` fixa.
- `retry-after` inteiro em segundos; acima de 60 para as retentativas. `x-should-retry` lido. `anthropic-ratelimit-unified-*` lido. `CLAUDE_CODE_OVERLOADED_RETRY_MAX_DELAY_MS` aceita até 300000 (2.1.323).
- Resposta comprimida cortada pelo proxy agora vira mensagem legível (2.1.331).
- `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` desliga context management, campos beta de ferramenta, output format, task budget e tool search; não desliga effort, thinking adaptive, system mid-conversa nem a revisão do modo auto.

### Snippet de setup do Thinker

Esperado: `ANTHROPIC_BASE_URL` sem `/v1`, `ANTHROPIC_AUTH_TOKEN`, `model` explícito e, desde 2.1.323, **`CLAUDE_CODE_MAX_CONTEXT_TOKENS`** com a menor janela atrás de `auto` (o Thinker já faz o equivalente para o Codex com `model_context_window`). Opcionais: `CLAUDE_CODE_GATEWAY_HINT_HEADERS=1`, `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`.

### Formato na rede

Base: [Anthropic Messages](../api/api-anthropic.md#formato-na-rede). Variante harness: o que o Claude Code envia além do base e o que exige na resposta. Nenhuma sonda aplicável (o harness não é um endpoint) e nenhuma captura em `docs/externos/capturas/harness-claude-code/`.

#### POST /v1/messages?beta=true (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `system` sempre em array de blocos, primeiro bloco = atribuição (versão + fingerprint); `messages` pode conter `{role:"system", content:[...]}` no meio da conversa (Opus 4.8+, ids desconhecidos), inclusive entradas com conteúdo vazio que só carregam `output_config.effort` (Opus/Sonnet/Haiku 5.5, Fable 5.x); `thinking:{type:"adaptive"}` para ids desconhecidos; `context_management`, `output_config{effort,format,task_budget}`, `safeguards` (modo auto) e `metadata.user_id` (string JSON, pode ter `"fallback_check":1`); query `?beta=true` | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Resposta | exige `safeguard_results` repassado quando pediu `safeguards`; tool-use ids inalterados | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Uso | sem diferenças conhecidas | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Stream | exige sequência completa até `message_delta` + `message_stop` (corpo que termina antes = conexão caída); tolera `ping`; watchdog de ociosidade 300 s; `content-type: text/event-stream` | doc llm-gateway-protocol (2026-12-09); CHANGELOG 2.1.328 | não verificado em produção |
| Ferramentas | campos beta `strict`, `defer_loading`; blocos `tool_reference` (tool search); entrada do advisor em `tools` (`advisor_*`); fine-grained tool streaming off por padrão atrás de URL base | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Raciocínio | blocos `thinking`/`redacted_thinking` com assinatura devolvidos inalterados; `system`, `tools` e mensagens anteriores não podem mudar (preserved thinking) | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Erro | corpo do upstream sem reembrulhar, ou mensagem com `capability_rejected: <token>` (`prompt_too_long`, `thinking_signature`, `beta_header:<v>`); `error.details.error_code` (`auto_mode_gateway_check_retired`, `spend_limit_reached`); `retry-after` em segundos, `x-should-retry`, `anthropic-ratelimit-unified-*` | doc llm-gateway-protocol, errors.md (2026-12-09) | não verificado em produção |

#### POST /v1/messages/count_tokens (diferenças em relação a Anthropic Messages)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | corpo de Messages; opcional | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |
| Resposta | `{input_tokens}`; falha ou ausência vira estimativa local | doc llm-gateway-protocol (2026-12-09) | não verificado em produção |

#### GET /v1/models?limit=1000 (descoberta opt-in)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Resposta | lê `data[].id`, `display_name` (opcional, pode ser `null`), `description`; filtra ids sem `claude`/`anthropic`; redirecionamento = falha | doc llm-gateway-protocol (2026-12-09); CHANGELOG 2.1.335 | não verificado em produção |

## Como o Thinker implementa hoje

Commit lido: `main` em `ee8669e6` (tag mais recente `v0.50.7`), 2026-12-09.

- Superfície: `claude-code` → `messages` (`packages/shared/src/agent-type.ts:90`), rótulo "Claude Code" (`:119`), categoria `coding` (`:140`).
- Snippet: `getClaudeCodeSettingsSnippet` gera `model: "auto"`, `ANTHROPIC_BASE_URL` (sem `/v1`) e `ANTHROPIC_AUTH_TOKEN`, sem janela de contexto (`packages/shared/src/setup-snippets.ts:133-142`, mapeado em `:553`). O snippet do Codex já fixa `model_context_window = SNIPPET_CONTEXT_WINDOW` (128000, `setup-snippets.ts:20`). Documentação do usuário: `docs/usuario/conectar-harnesses.md:18-36`; a linha 34 diz que o Claude Code "assume contexto de 200k" por um gateway, o que deixou de valer em 2.1.323.
- Rotas: `GET /v1/models` (`proxy.controller.ts:318`), `POST /v1/messages/count_tokens` (`:503`), `POST /v1/messages` (`:661`).
- `count_tokens`: repassado à Anthropic quando o modelo é Claude acessível pelo agente; para `auto`, virtuais e outros provedores, ou em erro, devolve `{input_tokens}` estimado por `estimateRequestTokens` (`proxy.controller.ts:503-557`, `context-window-fit.ts:52`). Entrou em `e52dfa9e` (#461).
- `/v1/models`: com `anthropic-version` no pedido, responde formato Anthropic (`type`, `id`, `display_name`, `created_at`, `max_input_tokens`, `max_tokens`, `capabilities`, `has_more`) (`proxy.controller.ts:199-237,345-347`). `auto` e virtuais continuam filtrados pela descoberta do cliente (sem `claude` no id).
- Sessão: `detectHarnessSession` lê `x-claude-code-session-id` e, com `x-claude-code-agent-id`, cria sessão filha `<sessão>:<agente>` (`packages/backend/src/routing/proxy/harness-session.ts:22-80`); usada em `proxy.controller.ts:680,1400`. `x-claude-code-parent-agent-id` não é lido (o aninhamento fica achatado sob a sessão principal). Live session identifica o cliente por esse cabeçalho (`live-session/live-wire.ts:48`).
- Cabeçalhos de dica (`request-class`, `agent-type`, `compaction`, `context-compacted`, `prompt-id`, `prev-tool-durations`): não lidos em nenhum lugar (grep em `packages/backend/src`, `packages/shared/src`).
- Betas: `anthropic-beta` do chamador mesclado só quando o destino é `api.anthropic.com` (`anthropic-beta.ts:70-110`, `provider-client.ts:172,976`); entrada saneada a 20 flags e 1024 bytes (`anthropic-beta.ts:34-63`). Se o Claude Code mandar mais de 20 flags, as excedentes são descartadas em silêncio `(não confirmado se acontece na prática)`.
- Resposta Anthropic→Anthropic repassada sem conversão (preserva `safeguard_results` e blocos desconhecidos) (`proxy-response-handler.ts:796-802`).
- Tradução Messages → Chat Completions: entradas `role: "system"` mid-conversa juntam-se ao system inicial; entradas vazias somem e o `output_config.effort` delas é ignorado (`anthropic-messages-adapter.ts:378-393`).
- **Erros**: o Thinker sempre reembrulha o erro do provedor em `{type:"error", error:{message,type,param,code,status,source,provider,model}}` (`proxy-response-handler.ts:185-219,293-302`); a mensagem de 4xx JSON é mantida (normalizada, até 1000 caracteres, `proxy-error-sanitizer.ts:76-78,131-158`), mas `error.details` do upstream é descartado. Estouro de contexto é detectado (`upstream-error-classifier.ts:30-93`, `classifyProviderError` em `proxy-error-sanitizer.ts:198-228`) e marcado `code: "context_length_exceeded"`, sem `Prompt is too long` nem `capability_rejected: prompt_too_long` na mensagem.
- Modelo: `auto`/ausente é rota sintética; outro id é rota explícita sem fallback (ver `proxy.service.claude-code-fallback.spec.ts` e `docs/usuario/conectar-harnesses.md:36`).
- Cliente espelhado pelo caminho de assinatura (agente `sub-anthropic`): `CLAUDE_CODE_USER_AGENT = 'claude-cli/2.1.318 (external, sdk-cli)'` (`packages/backend/src/common/constants/subscription-clients.ts:52`); atual 2.1.337/2.1.340.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `docs/usuario/conectar-harnesses.md`
- `packages/frontend/src/components/ClaudeCodeSetup.tsx`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/passthrough.ts`
- `packages/backend/src/routing/proxy/context-window-fit.ts`
- `packages/backend/src/routing/proxy/anthropic-beta.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/proxy-response-handler.ts`
- `packages/backend/src/routing/proxy/proxy-error-sanitizer.ts`
- `packages/backend/src/routing/proxy/upstream-error-classifier.ts`
- `packages/backend/src/routing/proxy/anthropic-messages-adapter.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/live-session/live-wire.ts`
- `packages/backend/src/common/constants/subscription-clients.ts`

Arquivos que citam `claude-code`: `packages/cli/src/agent-runtime.ts`, `packages/frontend/src/components/SetupStepAddProvider.tsx`, `packages/frontend/src/components/VirtualModelsHint.tsx`, `packages/frontend/src/pages/integrations/McpServer.tsx`, `packages/backend/src/routing/proxy/__tests__/proxy.service.claude-code-fallback.spec.ts`.

### Login no gateway (`forceLoginMethod: "gateway"`)

| Passo | Formato | Ao vivo |
|---|---|---|
| Configuração | `forceLoginMethod: "gateway"` e `forceLoginGatewayUrl`; até a 2.1.294 só em `managed-settings.json`, depois também em `~/.claude/settings.json`. HTTP só em loopback; endereço público é recusado, salvo blocos em `gatewayInternalNetworks` | captura 2026-12-13 (2.1.346, managed settings) |
| Descoberta | `GET {url}/.well-known/oauth-authorization-server`: `device_authorization_endpoint`, `token_endpoint`, `revocation_endpoint?`, todos na mesma origem | captura 2026-12-13 |
| Código | `POST` em formulário com `surface=claude_code`; a tela mostra `user_code` e `verification_uri` | captura 2026-12-13 |
| Token | `{access_token, token_type, expires_in, refresh_token?, email?}`; em espera, `400 authorization_pending` | captura 2026-12-13 |
| Configurações | `GET {url}/managed/settings` → `{uuid, checksum, settings}` com `ETag`; 304 com `If-None-Match`, 404 = nenhuma. Aplicadas ao abrir a sessão | captura 2026-12-13 |
| Modelo | `{url}/v1/messages`, com a sessão em `Authorization: Bearer` | captura 2026-12-13 |
| Fim da sessão | 401 com `x-should-retry: false`: a tela mostra "Please run /login" | captura 2026-12-13 |

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Ler `x-claude-code-session-id` como chave de sessão. | backend-dev | [#320](https://github.com/patrickbrandao/thinker/issues/320) | resolvida (`harness-session.ts:22-80`, sessão filha por `x-claude-code-agent-id`) |
| G2 | oportunidade | Registrar `x-claude-code-parent-agent-id` (hoje o aninhamento achata) e, com `CLAUDE_CODE_GATEWAY_HINT_HEADERS=1` no snippet, `x-claude-code-request-class`, `-agent-type`, `-prompt-id`, `-compaction`/`-context-compacted`: custo por prompt e subagente, distinção de compactação e requisições auxiliares, e descarte de afinidade de cache após compactar. | backend-dev | [#737](https://github.com/patrickbrandao/thinker/issues/737) | aberta |
| G3 | oportunidade | Servir `POST /v1/messages/count_tokens`. | backend-dev | — | resolvida em `e52dfa9e` (#461; repasse à Anthropic ou estimativa) |
| G4 | oportunidade | Snippet/docs: mapear `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL` para `auto` (ou ids Thinker) para que agentes com `model: haiku`/`sonnet` não enviem `claude-*-5-5` sem rota (rota explícita sem fallback). A parte da janela de 200K virou G6. `(não confirmado: depende de teste real)` | frontend-dev / backend-dev | — | aberta |
| G5 | oportunidade | `/v1/models` em formato Anthropic para a descoberta. | backend-dev | — | resolvida em `e52dfa9e` (#461); resta que o filtro do cliente descarta `auto` e virtuais sem `claude` no nome (contornável com `ANTHROPIC_CUSTOM_MODEL_OPTION`/`modelPicker`, item de documentação) |
| G6 | quebra | Desde 2.1.323 o Claude Code assume janela de **1M** para `auto` e modelos virtuais (antes 200K). Rotas do `auto` com janela menor estouram antes de qualquer compactação proativa; o CHANGELOG avisa que a sessão pode falhar a cada turno até `/clear`. O snippet (`setup-snippets.ts:133-142`) não declara janela e `docs/usuario/conectar-harnesses.md:34` ainda diz 200K. Correção: incluir `"CLAUDE_CODE_MAX_CONTEXT_TOKENS": "<SNIPPET_CONTEXT_WINDOW ou a menor janela do auto>"` no `env` do snippet (como já é feito com `model_context_window` no Codex) e corrigir a doc. | frontend-dev / backend-dev | [#738](https://github.com/patrickbrandao/thinker/issues/738) | resolvida (janela real em `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, no snippet e em `managed/settings`) |
| G7 | degradação | O Thinker reembrulha erros do provedor: (a) estouro de contexto vindo de provedor não Anthropic chega ao Claude Code com o texto do provedor (por exemplo `maximum context length`), que o cliente não reconhece, então não há compactação reativa; (b) `error.details.error_code` do upstream (`auto_mode_gateway_check_retired`, `spend_limit_reached`) é descartado. Correção: no modo `messages`, quando `classifyProviderError` der `context_length_exceeded`, prefixar a mensagem com `Prompt is too long` ou acrescentar `capability_rejected: prompt_too_long`; preservar `error.details` do corpo Anthropic (`proxy-response-handler.ts:185-219`, `proxy-error-sanitizer.ts:198-228`). | backend-dev | [#739](https://github.com/patrickbrandao/thinker/issues/739) | aberta |

Observações transversais (não são lacunas deste dossiê): `sub-anthropic`: `CLAUDE_CODE_USER_AGENT` fixa `2.1.318`, versão atual 2.1.337 (`latest`)/2.1.340 (`next`). `api-anthropic`: novo beta `dangerous-tool-use-2026-09-03` com campo `safeguards` e resposta `safeguard_results`; o limite de 20 flags de `anthropic-beta.ts` pode cortar flags se a lista do Claude Code crescer.

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (claude-code v2.1.318). Cabeçalhos de sessão/subagente/dicas documentados; aberta G1 (#320); G2-G5 registradas como oportunidade.
- 2026-12-09: revisão periódica (2.1.319 a 2.1.340). Janela assumida de 1M para id não reconhecido (2.1.323) e `CLAUDE_CODE_MAX_CONTEXT_TOKENS`; aliases em 5.5 e Fable 5.2; `ANTHROPIC_SMALL_FAST_MODEL` depreciado; par `dangerous-tool-use-2026-09-03`/`safeguards`/`safeguard_results`; effort por turno em entradas system; sonda de retentativa em 400 não reconhecido (2.1.334); `capability_rejected: prompt_too_long`; dica `x-claude-code-managed-settings-checksum`. G1, G3 e G5 marcadas resolvidas; abertas G6 (quebra, #738), G7 (degradação, #739) e issue para G2 (#737). Formato na rede escrito (nível `doc`).
- 2026-12-13: login no gateway documentado e testado com a 2.1.346 real contra o Thinker; G6 resolvida.
