---
id: harness-cline
categoria: harness
entidade: Cline
agente: harness-cline
thinker_ids: [cline]
revisado_em: 2026-12-09
versao_observada: cline v4.1.28 (commit cbc7d14, 2026-11-26); main 6e5075d (2026-12-08)
---

# Cline (harness)

Especificação mantida pelo agente `harness-cline` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Harness: Cline, repositório `cline/cline`. Monorepo com extensão VS Code (tag `v4.1.28`), CLI (`cli-v3.0.76`), app desktop (`desktop-v0.0.51`) e SDK (`sdk/sdk/v0.2.2`: `@cline/llms`, `@cline/core`). A extensão v4 roda sobre o SDK.
- Para um gateway, o Cline usa o provedor **"OpenAI Compatible"** (`openai-compatible`): **Chat Completions** via `@ai-sdk/openai-compatible` 3.x, com `baseUrl`, chave opcional e id de modelo digitado. Não chama `GET /v1/models` do gateway.
- **Não envia cabeçalho de sessão nem de identificação do Cline** ao provedor genérico. O `User-Agent` é o do AI SDK (`ai-sdk-openai-compatible/<versão>` mais sufixos de runtime), igual ao de qualquer app AI SDK.
- Envia `stream_options.include_usage`, `reasoning_effort` repassado tal qual para modelos fora do catálogo do Cline (como `auto`), `max_completion_tokens` no lugar de `max_tokens` para ids da era de raciocínio da OpenAI, e devolve `reasoning_content` nas mensagens `assistant` do histórico.
- Desde o corte (4.1.26 → 4.1.28): o resumo da compactação não manda mais `reasoning_effort: "none"` para modelo desconhecido; desligar raciocínio em modelo customizado com overrides salvos agora chega ao servidor como `reasoning_effort: "none"`; nível `max` aceito; remoção das variáveis `CLINE_CAPTURE_*`; CLI one-shot roda em modo yolo; pastas não confiáveis exigem `CLINE_TRUST_WORKSPACE=1` em execuções não interativas (main, ainda sem release). Nada disso quebra o Thinker.
- O Thinker ainda não tem snippet de setup nem seção de guia para o Cline (G2, [#710](https://github.com/patrickbrandao/thinker/issues/710)).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Cline repository (extensão, SDK, CLI) | <https://github.com/cline/cline> | tag `v4.1.28` (2026-11-26, commit cbc7d1419a74); `main` 6e5075d51d5a (2026-12-08), 12 commits após a tag, nenhum no caminho OpenAI-compatible |
| Release notes (extensão, CLI, SDK) | <https://github.com/cline/cline/releases> | `v4.1.27`, `v4.1.28`, `cli-v3.0.75`, `cli-v3.0.76`, `sdk/sdk/v0.2.1`, `sdk/sdk/v0.2.2` |
| SDK `@cline/llms` / `@cline/core` no fonte | `sdk/packages/llms`, `sdk/packages/core` | tag `v4.1.28`; `openai-compatible.wire.test.ts` em `main` |
| `@ai-sdk/openai-compatible` (adaptador usado) | <https://www.npmjs.com/package/@ai-sdk/openai-compatible> | faixa `^3.0.67` em `sdk/packages/llms/package.json`; lido `3.0.102` (npm, 2026-12-09) |
| Docs | <https://docs.cline.bot/> (fonte em `docs/` do repositório) | `docs/` de `main` 2026-12-08 (`provider-config/openai-compatible.mdx` sem mudança desde 4.1.26) |

O provedor ClinePass (`api.cline.bot`) é outra entidade: `sub-cline-pass`.

## Contrato

### Configuração do gateway

- Provedor `openai-compatible` ("OpenAI Compatible", "OpenAI-compatible chat completions endpoint"), `capabilities: ["tools"]`, `defaultModelId: "gpt-4o"`, `apiKeyEnv: OPENAI_API_KEY`, base padrão `https://api.openai.com/v1`, `apiKeyOptional: true` (sem chave, nenhum `Authorization` vai) (`sdk/packages/llms/src/providers/builtins.ts:812-823` @ `v4.1.28`).
- Arquivo: `~/.cline/data/settings/providers.json` (IDE, CLI e SDK). Cada provedor guarda `provider`, `apiKey`, `model`, `baseUrl`, `headers`, `timeout`, `maxTokens`, `contextWindow`, `reasoning`, `capabilities` (`sdk/packages/core/src/services/llms/provider-settings.ts`). Provedores do usuário ficam em `models.json` (com `modelsSourceUrl` opcional).
- CLI: `cline auth -p openai-compatible -k <chave> -m <modelo> -b <baseurl>` (`docs/cli/cli-reference.mdx`). `--thinking none|low|medium|high|xhigh` escolhe o esforço.
- A `baseUrl` vira `baseURL` do AI SDK, que acrescenta `/chat/completions`: deve terminar em `/v1`.
- `headers` do `providers.json` vão em toda requisição (`openai-compatible.ts:247`). Campo equivalente na UI da extensão não confirmado (não confirmado).
- Ambiente (CLI, a partir de `main` 2026-12-08, sem release): `CLINE_TRUST_WORKSPACE=1` para rodar em pasta não confiável sem prompt.

### Seleção de modelo

- Id digitado ou escolhido do catálogo embutido. `openai-compatible` não tem `modelsSourceUrl`; só `lmstudio` e `ollama` descobrem modelos. A 4.1.27 passou a recarregar a lista após salvar chave/base, mas isso só vale para provedores com fonte de modelos.
- `auto` e os virtuais do Thinker são ids desconhecidos para o Cline: contexto e saída máxima vêm de `contextWindow`/`maxTokens` digitados. Sem janela de contexto a compactação automática não roda (CHANGELOG 4.1.26).
- A 4.1.28 tirou do catálogo da OpenAI ids marcados como obsoletos (`gpt-4o`, `gpt-4.1`, `gpt-5`, `o3`...), mas o `defaultModelId` do `openai-compatible` continua `gpt-4o`.

### Cabeçalhos e sessão

Ao provedor genérico vão só: `Authorization: Bearer <chave>` (se houver), `Content-Type`, `User-Agent` montado por `withUserAgentSuffix` com `ai-sdk-openai-compatible/<versão>` mais os sufixos de runtime do `@ai-sdk/provider-utils` (sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:1631-1634`), e os `headers` do usuário. Nenhum cabeçalho de sessão, cliente ou versão do Cline.

Cabeçalhos próprios do Cline existem só para outros provedores (`sdk/packages/llms/src/providers/request-headers.ts:93-155` @ `v4.1.28`): `X-Task-ID`, `X-CLIENT-TYPE`, `X-CLIENT-VERSION`, `X-PLATFORM`, `X-CORE-VERSION`, `X-IS-MULTIROOT`, `HTTP-Referer`, `X-Title: Cline`, `User-Agent: Cline/<versão>` (`cline`, `cline-pass`); `x-opencode-session` (`opencode-go`); `session_id` + `originator: cline` (`openai-codex`); `session_id` no corpo (`openrouter`). Sem cabeçalho de subagente: o `ux_verifier` novo (SDK 0.2.1) delega a um subagente no mesmo processo, sem identificação extra na rede.

### Outros endpoints

- Contra o gateway, só `POST {baseUrl}/chat/completions` com `stream: true`. Sem contagem de tokens, health, listagem ou telemetria para o gateway (telemetria vai aos serviços da Cline).

### Recursos usados

- Streaming, tool calls, imagens (ver Formato na rede).
- Raciocínio: `reasoning_effort` vai **tal qual** para `openai-compatible` (`portable-reasoning.ts`, `VERBATIM_REASONING_ADAPTERS`). Para modelo fora do catálogo do Cline o nível pedido chega sem ajuste (`minimal`..`xhigh`, `max`); desligar raciocínio manda `"none"`, exceto para modelo sabidamente sem raciocínio. A preferência "preferir sem raciocínio" do resumo de compactação não manda nada a modelo desconhecido (SDK 0.2.1; `openai-compatible.wire.test.ts` em `main`).
- Modelo customizado com overrides salvos ganha a capability `reasoning` (salvo `supportsReasoning: false`), então desligar raciocínio agora envia `reasoning_effort: "none"` (CHANGELOG 4.1.27).
- `max_tokens` vira `max_completion_tokens` quando o id bate com o-series ou `gpt-5`+ (`openai-compatible.ts:141-170`).
- Prompt caching: o genérico não marca `cache_control` (só caminhos Anthropic/OpenRouter/Bedrock; os ajustes de cache de `main` 2026-12-08 são nesses caminhos).
- `read_files` agora chega inteiro (até ~48k caracteres) no resultado de ferramenta (4.1.27): resultados de ferramenta maiores que antes.

### Erros e retentativas

- `MODEL_REQUEST_MAX_RETRIES = 3` antes do início do stream, com backoff e `retry-after` (`ai-sdk.ts:1017`).
- Retentáveis: 408, 409, 425, 429, 500, 502, 503, 504, 529 (`error-classification.ts:~314`). 401/403 e estouro de contexto definitivo não.
- Estouro de contexto reconhecido por `code: context_length_exceeded` ou mensagem com `context length|window|limit`, `maximum context` (`error-classification.ts`).
- Resposta vazia tem retentativa própria (`middleware/retry-empty-response.ts`).

### Snippet de setup do Thinker

Não existe no Thinker (G2, [#710](https://github.com/patrickbrandao/thinker/issues/710)). Correto para v4.1.28 / CLI 3.0.76:

```bash
cline auth -p openai-compatible -k thk_SUA_CHAVE -m auto -b http://localhost:2099/v1
```

Extensão: provedor "OpenAI Compatible", Base URL `http://localhost:2099/v1`, API Key `thk_SUA_CHAVE`, Model ID `auto` (ou um virtual) e janela de contexto preenchida. Opcional: `headers: {"x-session-key": "<nome>"}` no `providers.json` (fixo por perfil, não por conversa).

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede). O pedido sai do `@ai-sdk/openai-compatible` 3.x; abaixo só o que o Cline envia ou exige além da base.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `{model, max_tokens \| max_completion_tokens, messages, tools?, tool_choice?, reasoning_effort?, stream:true, stream_options:{include_usage:true}}` mais o que o usuário puser. `max_completion_tokens` só para ids o-series/`gpt-5`+. Sem `parallel_tool_calls`, `metadata`, `user` ou `store`. System prompt como mensagem `role:"system"`. | sdk `cline/cline@v4.1.28 sdk/packages/llms/src/providers/vendors/openai-compatible.ts:141-170,247-250`; sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:500-545,669` | não verificado em produção |
| Pedido: histórico | `assistant` leva `reasoning_content` (string) quando houve raciocínio no turno; para modelos do catálogo do Cline com `interleavedReasoningField` vai `" "` se faltar. `content: null` quando há só `tool_calls`. | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:262-296`; sdk `cline/cline@v4.1.28 sdk/packages/llms/src/providers/ai-sdk.ts:390-400` | não verificado em produção |
| Pedido: imagens | `image_url` em mensagem `user`; imagens de resultado de ferramenta viram texto de substituição na `tool` mais uma mensagem `user` com as imagens. | sdk `cline/cline@v4.1.28 sdk/packages/llms/src/providers/middleware/split-tool-images.ts` | não verificado em produção |
| Resposta | Só stream é usado. Lê `delta.content`, `delta.reasoning_content` ou `delta.reasoning`, `delta.tool_calls`. `finish_reason`: `stop`, `length`, `content_filter`, `tool_calls`/`function_call`; outros viram `other`. | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:344-352,836-838` | não verificado em produção |
| Uso | Lê `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens` do chunk final de `usage`. Sem campo de escrita em cache. | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:113-120,913-917` | não verificado em produção |
| Stream | SSE `data:` com `[DONE]`. Chunk com `{error:{message,...}}` após 200 é tratado como erro do stream. Resposta vazia dispara retentativa. | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:761-774`; sdk `cline/cline@v4.1.28 middleware/retry-empty-response.ts` | não verificado em produção |
| Ferramentas | Definições `{type:"function", function:{name, description, parameters}}`; `tool_choice` `auto`/`required`/`none`/função. Chamadas paralelas aceitas por `index` no stream; ids gerados pelo upstream e devolvidos sem mudança. Resultado: `{role:"tool", tool_call_id, content: string}` (JSON serializado quando não é texto). | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:300-325,405-420` | não verificado em produção |
| Raciocínio | `reasoning_effort` repassado tal qual (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`) para ids fora do catálogo do Cline; para ids do catálogo é ajustado à escada do modelo. Ver linha "Pedido: histórico" para o retorno. | sdk `cline/cline@main sdk/packages/llms/src/providers/vendors/openai-compatible.wire.test.ts`; `routing/portable-reasoning.ts` | não verificado em produção |
| Erro | Espera `{error:{message, type?, param?, code?}}`; retenta 408/409/425/429/5xx/529 com `retry-after`; estouro de contexto por `code: context_length_exceeded` ou mensagem. | sdk `@ai-sdk/openai-compatible@3.0.102 dist/index.js:102-110`; sdk `cline/cline@v4.1.28 sdk/packages/llms/src/providers/error-classification.ts` | não verificado em produção |

## Como o Thinker implementa hoje

- Plataforma `cline` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:41`), superfície `chat_completions` (`:97`), nome `Cline` (`:124`), categoria `coding` (`:140`), ícone `/icons/cline.svg` (variante escura `/icons/cline-dark.svg`) (`:160`).
- Sessão: `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:22-37`, chamado em `proxy.controller.ts:680,1400`) lê `x-session-key` e cabeçalhos de outros harnesses. O Cline não envia nenhum, então cai em `default` salvo `x-session-key` fixo; a limitação está em `docs/usuario/conectar-harnesses.md:459`.
- Classificação do chamador (`caller-classifier.ts:35-60`, `detectSdk` em `:93`): não reconhece `ai-sdk-openai-compatible/...` nem o Cline.
- `GET /v1/models` (`proxy.controller.ts:318`): o Cline genérico não consome.
- `stream_options.include_usage` honrado (`provider-client.ts:1081-1084`; `provider-client-converters.ts:129`).
- Esforço: a escala do Thinker cobre `none`..`max` (`packages/shared/src/param-fit.ts:22`), então `xhigh`/`max`/`none` do Cline são reconhecidos. `reasoning_content` em mensagens `assistant` de entrada: há cache de `reasoning_content` para reenvio (`reasoning-content-cache.ts`), mas não verifiquei se ele é removido ao encaminhar para upstreams que o rejeitam (não confirmado; tema genérico de Chat Completions, não só do Cline).
- Setup: sem snippet em `packages/shared/src/setup-snippets.ts`, sem caso em `packages/frontend/src/components/SetupStepAddProvider.tsx`, sem seção em `docs/usuario/conectar-harnesses.md` (só a nota de sessão).
- O alias `cline` em `packages/shared/src/providers.ts` aponta para o provedor `cline-pass`, outra entidade.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/param-fit.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/routing/proxy/reasoning-content-cache.ts`
- `docs/usuario/conectar-harnesses.md`

Arquivos que citam `cline` como provedor ClinePass (fora do escopo; ver `sub-cline-pass`): `packages/shared/src/providers.ts`, `packages/shared/src/subscription/configs.ts`, `packages/backend/src/routing/proxy/provider-endpoints.ts`, `packages/backend/src/routing/proxy/proxy-response-handler.ts`.

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O Cline não envia cabeçalho de sessão ao provedor OpenAI-compatible; toda sessão vira `default`. | backend-dev | [#369](https://github.com/patrickbrandao/thinker/issues/369) | resolvida (limitação documentada em `conectar-harnesses.md:459`) |
| G2 | oportunidade | Sem snippet, caso em `SetupStepAddProvider.tsx` nem seção em `conectar-harnesses.md` para o Cline, embora a plataforma `cline` exista. Adicionar CLI `cline auth -p openai-compatible ...` e passos da UI, com aviso para preencher a janela de contexto (compactação e desligar raciocínio dependem disso) e `headers` opcional com `x-session-key`. | frontend-dev | [#710](https://github.com/patrickbrandao/thinker/issues/710) | aberta |
| G3 | oportunidade | O Cline genérico não se identifica: `User-Agent` é `ai-sdk-openai-compatible/<versão>` (comum a qualquer app AI SDK), sem `X-Title`. Opções: reconhecer o UA do AI SDK como `sdk: ai-sdk` no `caller-classifier.ts`, ou orientar `headers` com `X-Title: Cline` no setup. Valor baixo; sem issue. | backend-dev | — | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `v4.1.26`. Aberta G1 (#369); G2 e G3 como oportunidade.
- 2026-12-09: revisão contra `v4.1.28` / `cli-v3.0.76` / `sdk/v0.2.2` e `main` 6e5075d. Novidades: `reasoning_effort` repassado tal qual (inclui `max`, `none`), desligar raciocínio em modelo customizado com overrides agora chega ao servidor, resumo de compactação não força `none`, `reasoning_content` no histórico, `read_files` maior, `CLINE_TRUST_WORKSPACE`. Escrito `### Formato na rede` (doc, a partir do fonte do Cline e do `@ai-sdk/openai-compatible@3.0.102`). `User-Agent` real identificado. G1 marcada resolvida (guia); G2 ganhou issue #710; G3 atualizada.
