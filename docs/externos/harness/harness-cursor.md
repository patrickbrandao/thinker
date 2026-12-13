---
id: harness-cursor
categoria: harness
entidade: Cursor
agente: harness-cursor
thinker_ids: [cursor]
revisado_em: 2026-12-13
versao_observada: IDE 3.32.10 (relato no fórum, 2026-11-27); docs do Grok Build lidas em 2026-12-13
---

# Cursor (harness)

Especificação mantida pelo agente `harness-cursor` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **O Cursor virou "Grok Build".** A documentação de `cursor.com/docs` redireciona para `docs.grok.com/build/agents-window/`, e a IDE passou a se chamar "Agents Window". O fórum continua em `forum.cursor.com`. O id `cursor` ainda não existe no Thinker.
- **IDE com chave própria (BYOK): viável com condições.** "Override OpenAI Base URL" ainda existe e a equipe confirmou em 2026-12-13 que ele chama Chat Completions. Exige plano pago, gateway **público em HTTPS** (quem chama são os servidores do Cursor, não a máquina do usuário) e uma camada de compatibilidade, porque o modo Agent manda corpo da Responses para `/chat/completions`.
- **Caminho que pode funcionar hoje sem código:** as configurações de **Azure OpenAI** da IDE, que chamam `/openai/deployments/<nome>/chat/completions` com corpo de chat comum. O Thinker já atende essa rota. Verificado pela LiteLLM no Cursor 3.17.21, não por nós.
- **CLI `cursor-agent`: inviável** com os modelos do Thinker. O protocolo é protobuf proprietário sobre Connect-RPC e o laço do agente roda no servidor do Cursor. LiteLLM e OmniRoute só repassam os bytes para `api2.cursor.sh`, com a conta Cursor do usuário, sem roteamento nem custo.
- **Alternativa de CLI: `grok` (Grok Build TUI)**, sucessor oficial do `cursor-agent`. Aceita `base_url` por modelo e fala Chat Completions, Responses ou Messages. É o candidato a harness próprio (G7).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Docs: chaves próprias (BYOK) | <https://docs.grok.com/build/agents-window/help/models-and-usage/api-keys.md> | lida 2026-12-13; não cita o override |
| Docs: rede e gateways | <https://docs.grok.com/build/agents-window/enterprise/network-configuration.md> | lida 2026-12-13 |
| Docs: CLI nova e migração | <https://docs.grok.com/build/whats-new.md> | lida 2026-12-13 (CLI 2.x) |
| Docs: configuração da CLI `grok` | <https://docs.grok.com/build/settings/reference.md>, <https://docs.grok.com/build/enterprise.md> | lidas 2026-12-13 |
| Fórum, equipe (grupo `SpaceXSITeam`) | <https://forum.cursor.com/t/180605/7> (2026-12-13), <https://forum.cursor.com/t/179400/5> (2026-11-27), <https://forum.cursor.com/t/177380/6> (2026-11-05), <https://forum.cursor.com/t/177311/5> (2026-11-05), <https://forum.cursor.com/t/147219/22> (2026-11-01), <https://forum.cursor.com/t/175557/7> (2026-10-21), <https://forum.cursor.com/t/174391/6> (2026-10-12), <https://forum.cursor.com/t/173253/10> (2026-09-28), <https://forum.cursor.com/t/172795/7> (2026-09-23) | IDE 3.21 a 3.32.10 |
| Changelog | <https://cursor.com/changelog> | lido 2026-12-13; nada sobre BYOK ou override |
| LiteLLM, fonte | <https://github.com/BerriAI/litellm/tree/d143aad4a62cc616f050c98d46cc8c22f2dbdbb0> | `d143aad4` (2026-12-13); release v1.113.4 |
| LiteLLM, docs | <https://docs.litellm.ai/docs/tutorials/cursor_integration.md>, <https://docs.litellm.ai/docs/tutorials/cursor_cli_subscription.md> | 2026-12-11 (testado em 3.17.21 e 3.18.25) |
| Bifrost, fonte | <https://github.com/maximhq/bifrost/blob/f636ae65c0c5de345b874adbdd8cafe73c4ab816/transports/bifrost-http/integrations/cursor.go> | `f636ae65` (2026-12-12); transports/v2.9.1 |
| OmniRoute, fonte | <https://github.com/cheaper-inference/OmniRoute/blob/9a00b7035317afc51eea6d4d127b18cb1256b639/open-sse/handlers/cursorCliProxy.ts> | `9a00b703` (2026-12-13); v3.8.55 |
| Vercel AI Gateway | <https://vercel.com/docs/ai-gateway/coding-agents/cursor.md> | 2026-10-16 (Cursor 3.14.x) |
| OpenRouter | <https://openrouter.ai/docs/cookbook/coding-agents/cursor-integration.md> | lida 2026-12-13 |

O Cursor é fechado: não há fonte oficial para o corpo exato que ele envia. O formato abaixo vem do código de três gateways que o atendem e de respostas da equipe no fórum.

## Contrato

### IDE: configuração do gateway

- **Onde:** Settings → Models → API Keys. Ligar "OpenAI API Key" e colar a chave; ligar "Override OpenAI Base URL" e informar a URL, em geral terminada em `/v1`; adicionar o modelo à mão em "Add Custom Model" (equipe, [173253/21](https://forum.cursor.com/t/173253/21)). Chave salva com o interruptor desligado não vale: o erro é `Model name is not valid` ([177245/6](https://forum.cursor.com/t/177245/6)).
- **Alternar rápido:** comando "Toggle OpenAI key" (`Ctrl/Cmd+Shift+0`) liga e desliga chave e override juntos ([147219/22](https://forum.cursor.com/t/147219/22)).
- **Situação do recurso:** suportado em 2026-12-13, mas global. Não há URL por modelo nem por provedor, nem previsão ([147219/22](https://forum.cursor.com/t/147219/22)). A página oficial de BYOK não cita o override, e a LiteLLM diz que builds novas não o mostram em todos os planos.
- **Plano:** só em Pro ou superior; no Free o caminho é bloqueado ([174391/6](https://forum.cursor.com/t/174391/6)). Em times, o admin pode esconder a seção ("Restrict Personal API Keys") ou desligar só a OpenAI ([173253/5](https://forum.cursor.com/t/173253/5)), e o Cursor cobra uma taxa por token mesmo com chave própria.
- **Cobertura:** modelos de chat. O Tab continua no modelo do Cursor.
- **Ask e Agent:** as fontes divergem. A LiteLLM documenta Ask, Plan e Agent funcionando, e respostas da equipe falam em chat e agente ([168323/6](https://forum.cursor.com/t/168323/6), [174391/6](https://forum.cursor.com/t/174391/6)). Outra resposta da equipe diz que modelo customizado é para Ask, e que o Agent nativo com ferramentas não é o caminho suportado ([177311/5](https://forum.cursor.com/t/177311/5)). A Vercel avisa que alguns modos de agente podem ignorar o override. Tratar Agent como "funciona, sem garantia do fornecedor".

### IDE: de onde vem a chamada

- O pedido sai dos **servidores do Cursor**, que montam o prompt final. A chave do gateway passa por eles em toda requisição (docs de BYOK). `User-Agent: Cursor/1.0` (docs LiteLLM).
- O gateway precisa aceitar HTTPS vindo de nuvem pública. Porta diferente de 443 funciona ([173471/6](https://forum.cursor.com/t/173471/6)). Endereço privado ou `localhost` é recusado com `Access to private networks is forbidden`.
- **Não há lista de IPs de saída.** A equipe recomenda não filtrar por IP nesse caminho e confiar na chave, de preferência num hostname separado com limite de taxa ([179400/5](https://forum.cursor.com/t/179400/5)).

### Seleção de modelo

- O Cursor escolhe a chave pelo **prefixo do nome**: `claude-` usa a chave Anthropic, `gemini-` a do Google, o resto a OpenAI. Um modelo customizado chamado `claude-...` sai sem chave e falha ([173253/10](https://forum.cursor.com/t/173253/10); `gemini-` em [177380/1](https://forum.cursor.com/t/177380/1), relato de usuário não contestado pela equipe).
- Nome igual ao de um modelo embutido é recusado na hora (`The model "X" is already available as "Y"`) ou ignora o override, caso de `kimi-k3` e `kimi-k2.7-code` ([175557/7](https://forum.cursor.com/t/175557/7)). A orientação da equipe é usar prefixo de provedor ou alias.
- Com o override ligado, os modelos embutidos da família OpenAI **também** vão para o gateway ([169088/5](https://forum.cursor.com/t/169088/5)). Composer e Grok são recusados antes de sair. Para Claude com chave Anthropic as respostas da equipe divergem: "não é afetado" ([172795/7](https://forum.cursor.com/t/172795/7), 2026-09-23; [147219/22](https://forum.cursor.com/t/147219/22), 2026-11-01) contra "vai para a URL do override, com a chave Anthropic" ([177380/6](https://forum.cursor.com/t/177380/6), 2026-11-05).
- A LiteLLM trata sufixos que o Cursor acrescenta ao nome: `-fast` e `-thinking-<none|minimal|low|medium|high|xhigh|max>`, inclusive combinados (`endpoints.py:318-368`).
- Não há descoberta automática para o seletor. `GET {base}/models` serve para verificar a chave: sem essa rota a verificação falha antes do primeiro chat (`endpoints.py:651-680`).
- Para o Thinker: usar um **modelo virtual** com nome próprio (por exemplo `thinker-code`), sem prefixo `claude-` ou `gemini-`. Se `auto` colide com o "Auto" do Cursor não foi verificado.

### Cabeçalhos e sessão

`Authorization: Bearer <chave>`, `Content-Type` e `User-Agent: Cursor/1.0`. Cabeçalhos extras não são configuráveis ([147219/24](https://forum.cursor.com/t/147219/24), relato de usuário). Não há cabeçalho nem campo de sessão conhecido. O teste de integração da LiteLLM usa `metadata.cursor_conversation` como exemplo de metadado do cliente (`test_cursor_responses_wire.py:288`), mas nada prova que o Cursor o envie (não confirmado).

### Azure OpenAI (alternativa na IDE)

- Campos: Base URL (raiz do gateway, sem sufixo), Deployment Name e API Key.
- Chama sempre `POST /openai/deployments/<Deployment Name>/chat/completions`. O nome do deployment decide o modelo; o modelo customizado escolhido na IDE é só um rótulo.
- O corpo é **chat comum, inclusive no Agent** (LiteLLM, verificado em 3.17.21). Modelos embutidos Claude e GPT continuam indo ao gateway, em formato Messages ou Responses do Azure, e travam.
- Mesmas exigências de HTTPS público. Cabeçalho de chave não documentado pela LiteLLM; o do protocolo Azure é `api-key`.

### CLI `cursor-agent`

| Peça | O que é | Fonte |
|---|---|---|
| Login | `POST /auth/exchange_user_api_key` devolve `{accessToken, refreshToken}`; o token precisa ser um JWT com `exp` | OmniRoute `cursorCliProxy.ts` |
| Laço do agente | `POST /agent.v1.AgentService/RunSSE` (SSE com quadros protobuf) e `POST /aiserver.v1.BidiService/BidiAppend` | OmniRoute; LiteLLM `cursor_cli_passthrough_endpoints.py` |
| Transporte | HTTP/2 bidirecional por padrão; HTTP/1.1 + SSE com `network.useHttp1ForAgent: true` em `~/.cursor/cli-config.json` | OmniRoute; docs de rede |
| Apontar para outro servidor | `--agent-endpoint` (LiteLLM, só o agente) ou `CURSOR_API_ENDPOINT` / `--endpoint` (OmniRoute, inclui login). Nenhum é contrato documentado | LiteLLM docs; OmniRoute |

Servir essa CLI com modelos próprios exigiria reimplementar, por engenharia reversa, os esquemas `agent.v1` e `aiserver.v1`: montagem de prompt, execução de ferramentas, listagem de modelos, sessão e conta. Nenhum dos três gateways faz isso. O que existe é **repasse opaco** para `api2.cursor.sh` com a credencial Cursor do usuário.

### CLI `grok` (sucessora)

- O `cursor-agent` migra com `cursor-agent update --channel grok` e volta com `--channel cursor` ([whats-new](https://docs.grok.com/build/whats-new.md)). Versão 2.x é a unificada.
- Configuração do usuário em `~/.grok/config.toml`. O `.grok/config.toml` do projeto não aceita `[model.*]`.
- `[model.<id>]`: `model`, `base_url`, `env_key` ou `api_key`, `api_backend` (`chat_completions`, `responses` ou `messages`), `context_window`, `extra_headers`, `stream_tool_calls`, `supports_reasoning_effort`.
- `GROK_MODELS_BASE_URL` troca a base de inferência inteira, com a lista lida de `{base}/models` (ou `GROK_MODELS_LIST_URL`).
- Ordem da credencial: `model.api_key`, `model.env_key`, sessão, `XAI_API_KEY`. Endpoints de terceiros continuam aceitos mesmo com login corporativo obrigatório ([enterprise](https://docs.grok.com/build/enterprise.md)).
- Roda na máquina do usuário, então alcança `http://localhost:2099`. Se funciona sem nenhum login na SpaceXSI não foi verificado.

### Erros e retentativas (IDE)

| O gateway responde | O Cursor mostra |
|---|---|
| 401 | `Invalid API key` / `Unauthorized User API key` |
| 403 | `Your Override OpenAI Base URL returned HTTP 403` |
| 404 | `We're having trouble finding the resource you requested` |
| 429, 5xx ou sem resposta | `User API Key Rate limit exceeded`, depois de cerca de um minuto. A mensagem engana: em geral é rede |
| nome sem DNS público | `Network Error` |

Cada requisição leva cerca de 25 mil tokens de prompt do sistema (LiteLLM): limites de tokens por minuto baixos estouram logo.

### Snippet de setup do Thinker

Não existe no Thinker. Para a IDE, depois de G1 a G3:

```text
Settings > Models > API Keys
  OpenAI API Key:            thk_SUA_CHAVE        (interruptor ligado)
  Override OpenAI Base URL:  https://SEU_DOMINIO/v1
  Add Custom Model:          thinker-code         (nome de um modelo virtual)
```

Pelo Azure OpenAI, a testar com o Thinker atual:

```text
  Base URL:         https://SEU_DOMINIO
  Deployment Name:  thinker-code
  API Key:          thk_SUA_CHAVE
  Add Custom Model: thinker-code   (só um rótulo)
```

Para a CLI `grok`, em `~/.grok/config.toml`:

```toml
[models]
default = "thinker"

[model.thinker]
model = "auto"
base_url = "http://localhost:2099/v1"
env_key = "THINKER_API_KEY"
api_backend = "responses"
```

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede) na rota e na resposta; [OpenAI Responses](../api/api-openai.md#formato-na-rede) em parte dos corpos. Nas fontes, `endpoints.py` é `litellm/proxy/response_api_endpoints/endpoints.py` e `transformation.py` é `litellm/completion_extras/litellm_responses_transformation/transformation.py`, ambos em `BerriAI/litellm@d143aad4`; `cursor.go` é o arquivo do Bifrost em `f636ae65`.

#### GET {base}/models (diferenças em relação a OpenAI)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `Authorization: Bearer`. Usado na verificação da chave | sdk `BerriAI/litellm@d143aad4` `endpoints.py:651-680` | não verificado em produção |
| Resposta | Lista padrão `{object:"list", data:[{id,object,created,owned_by}]}` | sdk `BerriAI/litellm@d143aad4` `endpoints.py:661` | não verificado em produção |

#### POST {base}/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido: dois formatos | Chat (`messages`) **ou** Responses (`input`, ferramentas planas, `reasoning`) na mesma rota. Pode vir `messages` nulo ou vazio junto de um `input` real. Regra da LiteLLM: é chat se `messages` é lista não vazia, ou se `messages` existe e `input` não | sdk `BerriAI/litellm@d143aad4` `litellm/proxy/litellm_pre_call_utils.py:1171-1186`; doc <https://vercel.com/docs/ai-gateway/coding-agents/cursor.md> (2026-10-16) | não verificado em produção |
| Pedido: corpo misto | `input` e `messages` juntos, com os resultados de ferramenta **só** em `messages` | sdk `maximhq/bifrost@f636ae65` `cursor.go:408,907` | não verificado em produção |
| Pedido: campos de chat em corpo Responses | `stream_options.include_usage` vai junto; a Responses API o rejeita | sdk `BerriAI/litellm@d143aad4` `endpoints.py` (`cursor_chat_completions`) | não verificado em produção |
| Pedido: blocos de conteúdo | Blocos de chat (`image_url`) dentro de `input`; blocos Anthropic `tool_use` / `tool_result` dentro de mensagens, com `tool_use_id` ou `tool_call_id` | sdk `BerriAI/litellm` PR 34782 e issue 21380; sdk `maximhq/bifrost@f636ae65` `cursor.go:498` | não verificado em produção |
| Ferramentas: definição | Misturadas por item: `{type:"function",name,parameters,strict}` plana; `{type:"custom",name:"ApplyPatch",format:{type:"grammar",syntax:"lark",definition}}` plana; e `{name,description,input_schema}` **sem** `type`. `tool_choice` também pode vir plano ou como `{type:"auto"}` | sdk `BerriAI/litellm@d143aad4` `endpoints.py:251-315`, `transformation.py:1266-1287` e `tests/integration/providers/test_cursor_responses_wire.py`; sdk `maximhq/bifrost@f636ae65` `cursor.go` | não verificado em produção |
| Ferramentas: chamada na resposta | `delta.tool_calls[]` de chat. Chamada de ferramenta `custom` volta como `type:"function"` com o **texto cru** em `function.arguments`, sem JSON em volta | sdk `BerriAI/litellm@d143aad4` `transformation.py:1128-1150` | não verificado em produção |
| Raciocínio | Objeto `reasoning` mesmo com o override na Chat Completions (a OpenAI devolve 400 `unknown_parameter`), qualquer que seja o esforço escolhido. Esse relato é de um modelo embutido (GPT-6.2 Sol); para modelo adicionado à mão, a OpenRouter diz que nenhum esforço é enviado. O esforço também pode vir no sufixo do modelo | doc <https://forum.cursor.com/t/180605/7> (2026-12-13); doc <https://openrouter.ai/docs/cookbook/coding-agents/cursor-integration.md> (2026-12-13); sdk `BerriAI/litellm@d143aad4` `endpoints.py:328-368` | não verificado em produção |
| Resposta e stream | Sempre `chat.completion` / `chat.completion.chunk` terminando em `[DONE]`, qualquer que seja o formato do pedido. Evento da Responses no stream quebra a IDE. O Bifrost devolve raciocínio em `delta.reasoning` | sdk `BerriAI/litellm@d143aad4` `endpoints.py:778`; sdk `maximhq/bifrost@f636ae65` `cursor.go:308` | não verificado em produção |
| Uso | `usage` no último chunk. Se o Cursor o usa para algo não é documentado | sdk `maximhq/bifrost@f636ae65` `cursor.go` | não verificado em produção |
| Erro | `{error:{message,type,param,code}}`; o que a IDE mostra está em "Erros e retentativas" | doc <https://docs.litellm.ai/docs/tutorials/cursor_integration.md> (2026-12-11) | não verificado em produção |

#### POST /openai/deployments/{nome}/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo de chat comum em Ask, Plan e Agent; modelo decidido pelo caminho | doc <https://docs.litellm.ai/docs/tutorials/cursor_integration.md> (2026-12-11) | não verificado em produção |

## Como o Thinker implementa hoje

Estado em `c50075c1` (igual a `origin/main` em 2026-12-13).

- Não há plataforma `cursor` em `AGENT_PLATFORMS` (`packages/shared/src/agent-type.ts:24-48`), nem snippet, nem seção em `docs/usuario/conectar-harnesses.md`.
- `POST /v1/chat/completions` (`packages/backend/src/routing/proxy/proxy.controller.ts:886`) exige `messages` não vazio: corpo com `input` recebe 400 `M300` (`proxy.service.ts:644-650`).
- O conversor necessário já existe: `toChatCompletionsRequest` (`responses-adapter.ts:193-280`) transforma um corpo Responses em chat. Ele já descarta `stream_options`, leva `reasoning.effort` para `reasoning_effort`, junta chamadas paralelas e troca ferramentas `custom` por uma função de um argumento. Hoje só roda em `/v1/responses`. Aplicado na entrada de `/v1/chat/completions`, a resposta já sai em chat, sem conversão de volta.
- **Ferramentas planas em corpo de chat somem sem aviso** nas rotas Anthropic e Gemini: os dois `convertTools` ignoram item sem `.function` (`anthropic-adapter.ts:332-342`, `google-adapter.ts:308-327`). Nas rotas OpenAI-compatíveis seguem como vieram e o provedor devolve 400.
- `custom` vira função com `{"input": "..."}` (`responses-tools.ts:11-35`), e `customToolInput` desfaz isso só na resposta da Responses. Em chat, o Cursor receberia JSON onde espera o texto do patch.
- `reasoning` em corpo de chat: `param-fit.ts:44` conhece `reasoning.effort`, mas não o converte em `reasoning_effort`.
- `GET /v1/models` (`proxy.controller.ts:368`) atende a verificação de chave.
- Azure: `/openai/deployments/{nome}/...` é reescrito para `/v1/...` com o nome no lugar do modelo (`packages/backend/src/common/middleware/proxy-path-aliases.ts:36-99`), e `api-key` é aceito (`packages/backend/src/otlp/guards/agent-key-auth.guard.ts:198-200`).
- Chave restrita por IP de origem recusa o Cursor (`agent-key-auth.guard.ts:67,502`).
- Nome de modelo virtual: `auto` é reservado; letras, dígitos, `. _ : -` e `/` são aceitos (`packages/shared/src/virtual-model.ts:22,55`).
- `classifyCaller` guarda o `User-Agent`, mas não reconhece `Cursor/1.0` (`caller-classifier.ts:35`).

Pontos no código:

- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/proxy.service.ts`
- `packages/backend/src/routing/proxy/responses-adapter.ts`
- `packages/backend/src/routing/proxy/responses-tools.ts`
- `packages/backend/src/routing/proxy/anthropic-adapter.ts`
- `packages/backend/src/routing/proxy/google-adapter.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/common/middleware/proxy-path-aliases.ts`
- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | Corpo em formato Responses (ou misto) em `/v1/chat/completions` recebe 400 `M300`. Classificar o corpo, converter com `toChatCompletionsRequest` e juntar resultados de ferramenta que vierem só em `messages`. Pode valer em `/v1` ou num alias `/cursor` e `/cursor/v1` (só `chat/completions` e `models`); o alias isola o comportamento tolerante. | backend-dev | — | resolvida (`routing/proxy/cursor-chat.ts`), sem captura do cliente real |
| G2 | quebra | Ferramentas planas, `custom` planas ou sem `type`, e `tool_choice` plano, em corpo de chat: somem nas rotas Anthropic e Gemini e dão 400 nas demais. Normalizar para o formato aninhado. | backend-dev | — | resolvida (`routing/proxy/cursor-chat.ts`), sem captura do cliente real |
| G3 | quebra | Chamada de ferramenta `custom` (`ApplyPatch`) precisa voltar com o texto cru em `function.arguments`; o Thinker devolveria `{"input":"..."}`. Segurar os deltas e desembrulhar. O formato vem só da LiteLLM: confirmar com captura. | backend-dev | — | resolvida (`routing/proxy/cursor-chat.ts`), sem captura do cliente real |
| G4 | degradação | `reasoning: {effort}` em corpo de chat não vira `reasoning_effort`, e os sufixos `-fast` e `-thinking-<nível>` do modelo não são resolvidos. | backend-dev | — | parcial: `reasoning.effort` convertido (`cursor-chat.ts`); sufixos de modelo não |
| G5 | degradação | Blocos Anthropic `tool_use` / `tool_result` dentro de mensagens de chat não são convertidos (visto pelo Bifrost; frequência atual desconhecida). | backend-dev | — | resolvida (`routing/proxy/cursor-chat.ts`), sem captura do cliente real |
| G6 | oportunidade | Sem plataforma `cursor`, snippet nem guia. O guia precisa cobrir HTTPS público, plano pago, nome de modelo, chave dedicada com limite (ela passa pelos servidores do Cursor) e a incompatibilidade com restrição por IP. | frontend-dev | — | parcial: guia em `docs/usuario/conectar-harnesses.md`; sem plataforma nem snippet |
| G7 | oportunidade | CLI `grok` como harness próprio: fala as três superfícies que o Thinker já atende. Precisa de dossiê separado. | harness-cursor | — | aberta |
| G8 | oportunidade | Testar o caminho Azure OpenAI com o Thinker atual. Se funcionar, dá suporte parcial (um modelo por vez) só com documentação. | qa-docker | — | aberta |

Capturas que faltam, todas só possíveis com a conta do mantenedor: verificação da chave (que rota é chamada), Ask e Agent com ferramentas pelo override, uma edição com `ApplyPatch`, imagem anexada, e Agent pelo Azure.

## Histórico

- 2026-12-13: dossiê criado. Pesquisa sobre a IDE (override, Azure), a CLI `cursor-agent` e a sucessora `grok`, com leitura do código de LiteLLM, Bifrost e OmniRoute. Nenhuma chamada ao vivo.
