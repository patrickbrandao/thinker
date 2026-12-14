---
id: harness-copilot-cli
categoria: harness
entidade: Copilot CLI
agente: harness-copilot-cli
thinker_ids: [copilot-cli]
revisado_em: 2026-12-09
versao_observada: copilot-cli v1.0.123 (npm @github/copilot 1.0.123); docs 2026-12-09
---

# Copilot CLI (harness)

Especificação mantida pelo agente `harness-copilot-cli` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Identificação: o harness é o **GitHub Copilot CLI** (`copilot`, pacote npm `@github/copilot`). O repositório `github/copilot-cli` é **só distribuição** (README, `changelog.md`, `install.sh`); o cliente é binário fechado por plataforma. O contrato vem dos docs oficiais e do changelog. Confiança na identificação: alta.
- Fala com um gateway por **BYOK**: `providers.json` com provedores `openai` (Chat Completions ou Responses), `azure`, `anthropic` e `local_model` (llama-server gerenciado). A referência oficial do arquivo agora documenta `headers`, `transport`, `apiKeyCommand`, `capabilities` por modelo e `systemMessage`.
- Exige tool calling e streaming. Modelo com id desconhecido (caso de `auto` e dos modelos virtuais do Thinker) vale 128000 tokens de prompt, **sem visão** e sem níveis de raciocínio, a menos que `capabilities` declare (G4, #703).
- Cabeçalhos: nenhum cabeçalho de sessão documentado. `providers[].headers` permite cabeçalhos estáticos por provedor, o que não resolve sessão por conversa (G2).
- Thinker hoje: plataforma `copilot-cli` com snippet `providers.json` mínimo (Chat Completions, limites 128000/16384), sem a guia Detalhada que OpenCode, OpenClaw, Pi e DeepSeek Harness já têm.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Copilot CLI repository (só distribuição + changelog) | <https://github.com/github/copilot-cli> | v1.0.123 (2026-12-08); pré-releases `v1.0.124-N` de 2026-12-09 |
| Changelog | <https://github.com/github/copilot-cli/blob/main/changelog.md> | até 1.0.123 (2026-12-08) |
| Docs: referência do diretório de configuração, seção `providers.json` (contrato completo) | <https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference#providersjson> | 2026-12-09 (nova fonte; a mais detalhada) |
| Docs: adicionar modelos LLM | <https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-llm-models> | 2026-12-09 (nova fonte) |
| Docs: usar modelos BYOK | <https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/use-byok-models> | 2026-12-09 (resumo; remete às duas acima) |
| Docs: referência de comandos (variáveis de ambiente) | <https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference> | 2026-12-09 (lida pela API `docs.github.com/api/article/body`) |
| Docs: Copilot CLI (semente) | <https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli> | não usada para BYOK (semente genérica) |
| Cloudflare AI Gateway, integração Copilot CLI (terceiros) | <https://developers.cloudflare.com/ai-gateway/integrations/coding-agents/github-copilot-cli/> | 2026-11-03 (lead; a afirmação "sem cabeçalhos customizados" foi superada pelos docs oficiais) |
| npm `@github/copilot` | <https://www.npmjs.com/package/@github/copilot> | 1.0.123 |

## Contrato

### Configuração do gateway

Fonte: referência `providers.json` (docs 2026-12-09), salvo indicação.

- Arquivo `<COPILOT_HOME>/providers.json` (padrão `~/.copilot`); outro caminho via `COPILOT_PROVIDERS_CONFIG`. JSON sem comentários. Reiniciar o CLI após editar. Modelos convivem com os da assinatura Copilot.
- Precedência: se o arquivo declara algum provedor ou modelo, ele vence as variáveis legadas `COPILOT_PROVIDER_*`; arquivo vazio deixa as variáveis valerem. Changelog 1.0.109 diz que as variáveis vencem o `providers.json` padrão, salvo quando `COPILOT_PROVIDERS_CONFIG` aponta o arquivo; as duas fontes divergem no caso do arquivo padrão (não confirmado qual vale).
- `providers[]`:
  - `name` (obrigatório, único, sem `/`), `baseUrl` (obrigatório; para OpenAI-compatível inclui o prefixo `/v1`; para Anthropic, a raiz sem `/v1`), `type` (`openai` padrão, `azure`, `anthropic`, `local_model`).
  - `wireApi`: `completions` (padrão) ou `responses`; ignorado em `anthropic`.
  - `transport`: `http` (padrão) ou `websockets`; WebSocket só com `type: openai` + `wireApi: responses`.
  - `apiKey`, `bearerToken` (sem o prefixo `Bearer `; vence `apiKey`), `apiKeyCommand` (roda antes de cada requisição, saída sem espaços vira a chave, limite 30 s). Valores são literais (`$VAR` não expande).
  - `headers`: objeto `{nome: valor}` de cabeçalhos HTTP extras, estáticos. Para autenticação, usar `apiKey`/`bearerToken`.
  - `azure.apiVersion`, `localModel.*` (só `local_model`), `modelProvider` (rótulo de telemetria), `hasBearerTokenProvider` (SDK).
- `models[]`: `id` e `provider` obrigatórios; `wireModel` (nome enviado; padrão `id`), `modelId` (identidade usada para comportamento e padrões do CLI; padrão `id`), `name` (exibição), `maxPromptTokens` (padrão do modelo, senão 128000), `maxContextWindowTokens`, `maxOutputTokens`, `capabilities`, `systemMessage`, `metadata`.
- `models[].capabilities`: `supports.vision` (padrão `false` sem outra informação), `supports.toolCalls`, `supports.streaming`, `supports.adaptive_thinking` (`unsupported`, `optional`, `required`, `adaptive_only`), `supports.reasoning_effort` (lista entre `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`); `limits.max_prompt_tokens`, `max_context_window_tokens`, `max_output_tokens`, `limits.vision.{supported_media_types, max_prompt_images (1), max_prompt_image_size (3 MiB)}`.
- `models[].systemMessage`: `mode` `append` (padrão), `replace` ou `customize`; `contentBlocks[].cacheBreakpoint` pede fronteira de cache explícita a provedores que a suportam.
- Variáveis de ambiente (changelog 1.0.109 e referência de comandos): `COPILOT_PROVIDER_TYPE`, `COPILOT_PROVIDER_BASE_URL`, `COPILOT_PROVIDER_API_KEY`, `COPILOT_PROVIDER_BEARER_TOKEN` (vence a chave em openai/azure; em anthropic os dois são enviados), `COPILOT_PROVIDER_API_KEY_COMMAND`, `COPILOT_PROVIDER_HEADERS`, `COPILOT_PROVIDER_TRANSPORT`, `COPILOT_PROVIDER_MODEL_ID`, `COPILOT_PROVIDER_WIRE_MODEL`, `COPILOT_PROVIDER_VISION` (changelog 1.0.115), `COPILOT_PROVIDER_MAX_PROMPT_TOKENS`/`MAX_OUTPUT_TOKENS` (Cloudflare; não confirmado), `COPILOT_MODEL`. `COPILOT_STRIP_REASONING_ON_RESUME` (padrão: remove tokens de raciocínio BYOK ao retomar sessão).
- `COPILOT_OFFLINE=true` corta o contato com o GitHub; isolamento total exige provedor local. BYOK funciona sem login no GitHub (changelog 1.0.110: `copilot workflow run` aceita BYOK deslogado).
- Ollama: descoberta só em endereço local (`127.0.0.1:11434`, `OLLAMA_HOST` local); remoto precisa de entrada manual.

### Seleção de modelo

- `copilot --model PROVEDOR/ID` ou `/model`. Desde 1.0.115 o `/model` gerencia modelos configurados e adiciona modelos de provedores próprios (Ctrl+X A).
- Listagem: a referência diz que o CLI **não pede a lista de modelos** a provedores com `apiKeyCommand`, o que implica que pede aos demais; changelog 1.0.119 cita "um modelo que um provedor próprio lista". Caminho e campos lidos não estão documentados (supõe-se `GET {baseUrl}/models`; não confirmado).
- Sem `capabilities`, um id desconhecido fica sem visão, sem níveis de raciocínio e com 128000 tokens de prompt; `modelId` aponta um id conhecido para herdar os padrões dele.

### Cabeçalhos e sessão

- Nenhum cabeçalho de sessão, de sessão-mãe ou User-Agent documentado para BYOK. `COPILOT_AGENT_SESSION_ID` é só variável exportada a shells e MCP.
- `providers[].headers` / `COPILOT_PROVIDER_HEADERS` mandam cabeçalhos fixos por provedor (changelog 1.0.115 confirma uso). Servem para identificar o cliente (por exemplo `x-title`), não para separar conversas.
- **Precisa de captura:** User-Agent real e qualquer cabeçalho de sessão.

### Outros endpoints

- Listagem de modelos do provedor (ver acima). Nenhum endpoint de contagem de tokens ou saúde documentado. Serviços do GitHub (login, telemetria, políticas) seguem sendo chamados salvo `COPILOT_OFFLINE=true`.

### Recursos usados

- Tools e streaming (obrigatórios), chamadas de ferramenta paralelas (changelog 1.0.118), reasoning effort por modelo, adaptive thinking em `anthropic`, imagens só com `vision`, compactação automática (repete com menos histórico ao estourar contexto, 1.0.123), subagentes (até 32 concorrentes, `COPILOT_SUBAGENT_MAX_CONCURRENT`), Responses por WebSocket (`transport: websockets`), `cacheBreakpoint` em blocos de system.

### Erros e retentativas

- Repete com backoff erros de servidor/overload mostrando o request ID do provedor; repete sem imagem quando a imagem é grande ou corrompida (1.0.107, 1.0.123); repete aparando raciocínio histórico quando a requisição é grande demais (1.0.107); repete compactação com menos histórico (1.0.123). Erros de cota/limite de gastos via WebSocket não são repetidos (1.0.106). Códigos exatos não documentados.

### Snippet de setup do Thinker

O snippet atual (`setup-snippets.ts:222`) está correto quanto a campos e `/v1`, mas incompleto: falta `capabilities` (G4). Forma recomendada por modelo virtual:

```json
{ "id": "auto", "provider": "thinker", "maxContextWindowTokens": 200000, "maxPromptTokens": 168000, "maxOutputTokens": 32000,
  "capabilities": { "supports": { "toolCalls": true, "streaming": true, "vision": true, "reasoning_effort": ["low", "medium", "high"] } } }
```

### Formato na rede

Base: OpenAI Chat Completions ([canônico](../api/api-openai.md#formato-na-rede)) com `wireApi: completions`; OpenAI Responses com `wireApi: responses`; Anthropic Messages ([canônico](../api/api-anthropic.md#formato-na-rede)) com `type: anthropic`. Bloco abaixo descreve o caminho do snippet do Thinker.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `stream: true` e `tools`; `model` = `wireModel` ou `id`. Antes de 1.0.108 mensagens de skill e de ferramenta levavam um campo interno extra; removido em 1.0.108. Cabeçalhos extras só os de `providers[].headers`. Campos de `providers.json` não são repassados ao corpo. | doc cli-config-dir-reference (2026-12-09); changelog 1.0.108 | não verificado em produção |
| Pedido (imagens) | Partes de imagem só quando `capabilities.supports.vision` é verdadeiro ou o `modelId` é conhecido como visual; até `max_prompt_images` (padrão 1), tipos jpeg/png/webp, até 3 MiB. | doc cli-config-dir-reference (2026-12-09); changelog 1.0.115 | não verificado em produção |
| Pedido (raciocínio) | Esforço enviado só se o nível estiver em `supports.reasoning_effort`; nome do campo no corpo não documentado (supõe-se `reasoning_effort`, não confirmado). | doc cli-config-dir-reference (2026-12-09); changelog 1.0.115 | não verificado em produção |
| Ferramentas | Chamadas paralelas aceitas na resposta. Formato de id e resultados seguem a base. | changelog 1.0.118 | não verificado em produção |
| Raciocínio | Tokens de raciocínio BYOK são mantidos no histórico e removidos ao retomar sessão (padrão). Em requisição grande demais o CLI apara raciocínio histórico e repete. Campo devolvido (`reasoning_content` ou outro) não documentado. | doc cli-command-reference (2026-12-09); changelog 1.0.107 | não verificado em produção |
| Uso | Lê o uso do provedor para o contador de contexto (`context_window.current_usage` na status line). Se exige `stream_options.include_usage` não está documentado. | changelog 1.0.118 | não verificado em produção |
| Erro | Mostra a mensagem e o request ID do provedor; repete erros de servidor com backoff. | changelog 1.0.10x | não verificado em produção |

#### POST /v1/responses (WebSocket, `transport: websockets`)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Stream | Upgrade WebSocket no caminho de Responses; formato de quadros não documentado. Só com `type: openai` + `wireApi: responses`. | doc cli-config-dir-reference (2026-12-09) | não verificado em produção |

## Como o Thinker implementa hoje

- Plataforma `copilot-cli` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:42`), superfície `chat_completions` (`:98`), rótulo (`:125`), categoria `coding` (`:140`), ícone (`:161`, escuro `:174`).
- Snippet: `getCopilotCliProvidersSnippet` (`packages/shared/src/setup-snippets.ts:222`) gera `providers: [{name: "thinker", type: "openai", baseUrl, apiKey, wireApi: "completions"}]` e, por modelo virtual, só `id`, `provider`, `maxPromptTokens` = `SNIPPET_CONTEXT_WINDOW` (128000, `:20`) e `maxOutputTokens` = `SNIPPET_MAX_TOKENS` (16384, `:21`). Comando `copilot --model thinker/auto` (`:242-247`, registrado em `:557`). Não usa `SnippetModelDetail` (`:37`), que alimenta a guia Detalhada de OpenClaw e Pi (`:76`, `:261`).
- UI: `packages/frontend/src/components/CopilotCliSetup.tsx:31`. Docs: `docs/usuario/conectar-harnesses.md:245` (limites 128000/16384, sem `capabilities`).
- Rotas: `GET /v1/models` (`proxy.controller.ts:318`), `POST /v1/chat/completions` (`:645`), `POST /v1/responses` (`:653`, só HTTP; sem gateway WebSocket no backend), `POST /v1/messages` (`:661`).
- Sessão: `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts`) lê `x-session-key`, cabeçalhos de outros harnesses e os genéricos `x-session-id`/`x-session-affinity`; nenhum do Copilot CLI. Sem sessão, escopo `default`.
- Atribuição: `caller-classifier.ts:36-39` usa User-Agent e `x-title`/`x-openrouter-title`; sem regra para Copilot CLI.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/CopilotCliSetup.tsx`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem snippet de setup nem seção de documentação para o Copilot CLI. | frontend-dev / docs-ptbr | [#370](https://github.com/patrickbrandao/thinker/issues/370) | resolvida (snippet providers.json e seção no guia) |
| G2 | degradação (não confirmado) | O CLI não documenta cabeçalho de sessão; o Thinker cai em `default` (cache e momentum por agente, não por conversa). `providers[].headers` agora existe, mas é estático: serve para identificar o cliente (`x-title: Copilot CLI` no snippet), não para separar conversas. Confirmar com captura se há algum cabeçalho de sessão. | backend-dev | — (a confirmar) | aberta |
| G3 | oportunidade | `transport: "websockets"` (com `wireApi: responses`) é campo documentado; o Thinker só trata `/v1/responses` por HTTP. Também `type: anthropic` (baseUrl sem `/v1`) usaria `/v1/messages` com adaptive thinking. | backend-dev | — (oportunidade) | aberta |
| G4 | degradação | O snippet `providers.json` não declara `capabilities`: para ids desconhecidos (`auto`, modelos virtuais) o CLI assume sem visão (não manda imagens), sem níveis de raciocínio e janela de 128000. Arquivos: `setup-snippets.ts:222`, `CopilotCliSetup.tsx:31`, `conectar-harnesses.md:245`. Mudança: guia Detalhada com `supports.vision`, `supports.reasoning_effort`, `toolCalls`, `streaming`, `maxContextWindowTokens` e limites reais a partir de `SnippetModelDetail`. | frontend-dev / docs-ptbr | [#703](https://github.com/patrickbrandao/thinker/issues/703) | aberta |
| G5 | oportunidade (não confirmado) | O CLI parece listar modelos do provedor BYOK (exceto com `apiKeyCommand`). Se ler `GET /v1/models` do Thinker, os modelos virtuais apareceriam no `/model` sem entrada manual. Caminho e campos lidos não documentados; confirmar com captura antes de mudar algo. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa (até 1.0.105). Abertas G1 (#370), G2 e G3.
- 2026-12-09: revisão até 1.0.123. Nova fonte principal: referência `providers.json` em cli-config-dir-reference (campos `headers`, `transport`, `apiKeyCommand`, `capabilities`, `systemMessage`, `maxContextWindowTokens`, tipo `local_model`). G1 marcada resolvida; G2 atualizada (cabeçalhos estáticos existem); G3 confirmada por doc; abertas G4 (#703) e G5. `### Formato na rede` escrito a partir de docs e changelog (sem captura).
