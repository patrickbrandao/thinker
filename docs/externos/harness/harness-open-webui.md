---
id: harness-open-webui
categoria: harness
entidade: Open WebUI
agente: harness-open-webui
thinker_ids: [open-webui]
revisado_em: 2026-12-09
versao_observada: open-webui v0.14.0 (commit f8e9e6c)
---

# Open WebUI (harness)

Especificação mantida pelo agente `harness-open-webui` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Harness: **Open WebUI** (`open-webui/open-webui`, Python/FastAPI + Svelte). Última release `v0.14.0` (2026-12-07); entre o corte e ela saíram `v0.13.1` a `v0.13.5`. Fontes: repositório do app e `open-webui/docs` (fonte de <https://docs.openwebui.com/>).
- Interface web de chat (não agente de código). O **servidor** Open WebUI chama o Thinker, não o navegador. Fala **Chat Completions** (`POST {url}/chat/completions`) por padrão; a conexão pode ser do tipo Responses (`api_type: responses`, opção "Open Responses-Compatible" no menu +).
- Configuração: conexão "OpenAI-Compatible" em Settings > Connections (seção admin) ou `OPENAI_API_BASE_URL(S)` / `OPENAI_API_KEY(S)`. Modelos de `GET {url}/models` (ou lista manual `model_ids`).
- Sessão: nenhum cabeçalho por padrão. O Thinker já lê `X-OpenWebUI-Chat-Id` (com `ENABLE_FORWARD_USER_INFO_HEADERS=true`) e o guia recomenda o cabeçalho customizado `x-session-key: {{CHAT_ID}}`.
- Novidades que importam: valores de `{{TASK}}` confirmados; placeholders `{{USER_IP}}`/`{{X_FORWARDED_FOR}}`; campo **Provider** da conexão controla como o raciocínio volta nos turnos seguintes; `TASK_MODEL` virou **System Model** (`SYSTEM_MODEL`); com Responses + `ENABLE_RESPONSES_API_STATEFUL` manda `previous_response_id`, que o Thinker rejeita (G6).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Open WebUI repository | <https://github.com/open-webui/open-webui> | tag `v0.14.0` (2026-12-07, commit f8e9e6cef585) |
| Release notes | <https://github.com/open-webui/open-webui/releases> | `v0.13.1` a `v0.14.0` |
| Docs (fonte) | <https://github.com/open-webui/docs> (publica <https://docs.openwebui.com/>) | `main` @ ce4050a (2026-12-09) |
| Docs: conectar provedor OpenAI-compatível | `docs/getting-started/quick-start/connect-a-provider/starting-with-openai-compatible/index.mdx` | ce4050a |
| Docs: variáveis de ambiente | `docs/reference/env-configuration.mdx` | ce4050a |

## Contrato

Referências de código são do repositório `open-webui/open-webui` na tag `v0.14.0`, caminhos relativos a `backend/open_webui/` salvo indicação.

### Configuração do gateway

- Conexão OpenAI-compatível: URL (com `/v1`), chave, `prefix_id`, `tags`, `model_ids`, `headers` (cabeçalhos customizados, JSON), `auth_type` (`bearer` padrão, `none`, `session`, `system_oauth`, `azure_ad`/`microsoft_entra_id`, `aws_sigv4`), `api_type` (`''` = Chat Completions, `responses`), `provider` (`''`, `azure`, `llama.cpp`, `lmstudio`, `litellm`, `vllm`, `openrouter`), `forward_cookies`, `enable` (`utils/headers.py:178-235`; `src/lib/components/AddConnectionModal.svelte:34-48,320-366,759-800`).
- Desde v0.14.0 a conexão pode ser salva sem chave quando o `auth_type` não exige (release notes v0.14.0).
- No menu + há "OpenAI-Compatible" (Chat Completions) e "Open Responses-Compatible" (pré-seleciona Responses). Digitar uma URL `api.openai.com` troca o padrão para Responses; para outras URLs o padrão continua Chat Completions (`AddConnectionModal.svelte:328,362-366`; `src/lib/components/admin/Settings/Connections.svelte:57,368-387`).
- Caminho no app: Settings > Connections (seção admin) (`src/lib/components/chat/SettingsModal.svelte:410`; docs quick-start @ ce4050a).
- Por ambiente: `OPENAI_API_BASE_URL` / `OPENAI_API_KEY` ou `OPENAI_API_BASE_URLS` / `OPENAI_API_KEYS` separados por `;`. A URL é concatenada literalmente (`{url}/chat/completions`, `{url}/models`, `{url}/responses`), então precisa incluir `/v1` (`routers/openai.py:1589-1620`).
- Em Docker (porta 3000 no host, 8080 no contêiner): com o Thinker no host, use `host.docker.internal` (docs quick-start).

### Seleção de modelo

- `GET {url}/models` com Bearer, timeout `AIOHTTP_CLIENT_TIMEOUT_MODEL_LIST`, resposta `{ "data": [ { "id" } ] }` (`routers/openai.py:88-131,760-830`). Desde v0.14.0 reusa a conexão HTTP e, com Redis, cacheia a lista por 1 s entre workers (release notes v0.14.0).
- Com `model_ids` preenchido não chama `/models`. Falha em `/models` vira lista vazia da conexão.
- `prefix_id` é removido do `model` antes do envio (`routers/openai.py:1540-1541`). `auto` e virtuais do Thinker aparecem como ids comuns.
- Capacidades (visão, `usage`, tools) são configuradas por modelo no Open WebUI; o padrão de `usage` é indefinido (desligado) (`src/lib/constants.ts:128`).

### Cabeçalhos e sessão

- Sempre: `Content-Type: application/json` e `Authorization: Bearer <chave>`. `HTTP-Referer` e `X-Title: Open WebUI` **só** para URLs com `openrouter.ai`. Nenhum `User-Agent` próprio: vai o do aiohttp (`Python/3.x aiohttp/x.y`, valor exato não confirmado) (`utils/headers.py:187-232`).
- `ENABLE_FORWARD_USER_INFO_HEADERS=true` (padrão `False`): `X-OpenWebUI-User-Name`, `-User-Id`, `-User-Email`, `-User-Role`, `X-OpenWebUI-Auth-Type` e, com `chat_id`, `X-OpenWebUI-Chat-Id`; com `FORWARD_USER_INFO_HEADER_JWT_SECRET`, um JWT em `X-OpenWebUI-User-Jwt` (`utils/headers.py:202-205`; nomes configuráveis por `FORWARD_*`).
- Cabeçalhos customizados da conexão são aplicados por último, com placeholders: `{{CHAT_ID}}`, `{{MESSAGE_ID}}`, `{{USER_MESSAGE_ID}}`, `{{USER_MESSAGE_PARENT_ID}}`, `{{FILE_ID}}`, `{{FILE_NAME}}`, `{{FILE_CONTENT_TYPE}}`, `{{TASK}}`, `{{MODEL_ID}}`, `{{USER_ID}}`, `{{USER_NAME}}`, `{{USER_EMAIL}}`, `{{USER_ROLE}}`, `{{USER_GROUPS}}`, `{{USER_GROUP_IDS}}`, `{{USER_AGENT}}`, `{{AUTH_TYPE}}` e, desde v0.13.1, `{{USER_IP}}` e `{{X_FORWARDED_FOR}}` (vazios em automações e jobs de fundo) (`utils/headers.py:145-163`; release notes v0.13.1).
- Valores de `{{TASK}}` (vazio no chat principal): `title_generation`, `follow_up_generation`, `tags_generation`, `emoji_generation`, `query_generation`, `image_prompt_generation`, `autocomplete_generation`, `function_calling`, `moa_response_generation` (`constants.py:142-151`).
- Sem cabeçalho de subagente ou sessão-mãe; subagentes multi-modelo usam o mesmo chat (não confirmado).

### Outros endpoints

- Contra o gateway: `GET {url}/models` e `POST {url}/chat/completions` (ou `/responses`). Sem token counting, health nem telemetria.
- Tarefas de fundo (título, tags, follow-ups, busca, autocompletar) usam o **System Model** (`SYSTEM_MODEL` / `SYSTEM_MODEL_EXTERNAL`, antes `TASK_MODEL`, que ainda funciona) ou, vazio, o modelo do chat, pelo mesmo `/chat/completions` (`config.py:2315`; release notes v0.14.0).
- Embeddings: `EMBEDDING_OPENAI_API_BASE_URL` (antes `RAG_OPENAI_API_BASE_URL`); imagens e vídeos agora são "conexões" próprias em Images & Videos, migradas das variáveis antigas na primeira subida da v0.14.0 (release notes v0.14.0). Só chegam ao Thinker se apontados para ele.

### Recursos usados

- Chat Completions com e sem streaming; o corpo é o pedido do cliente web após pré-processamento (system prompt, RAG, memórias). `metadata` é retirado antes do envio (`routers/openai.py:1486`).
- `stream_options.include_usage: true` só com `stream=true` e a capacidade `usage` ligada no modelo (`main.py:1223-1225`); removido sem streaming (`routers/openai.py:1641-1643`).
- Desde v0.13.1 a cabeça da conversa fica estável entre rodadas de ferramenta (citações, memória, skills e conhecimento não são mais reescritos no system prompt), para aproveitar prompt cache do provedor (release notes v0.13.1).
- Ferramentas: modo nativo (`tools`/`tool_choice`) ou por prompt. Mensagens `tool` multimodais viram texto; se alguma parte tinha `cache_control`, vira uma parte `{type:"text", text, cache_control}` (`routers/openai.py:1622-1637`). Imagens de resultado de ferramenta vão numa mensagem `user` seguinte (`utils/misc.py:480-500`).
- Raciocínio de volta nos turnos seguintes depende do campo **Provider** da conexão (`utils/middleware.py:2204-2222`, `utils/misc.py:510-530,640-675`): padrão (`''`) não reenvia o texto de raciocínio; `llama.cpp` usa `reasoning_content` (e manda `reasoning_content: ""` em turnos com tool call, para o DeepSeek); `vllm`/`openrouter` usam `reasoning`. `reasoning_details` recebidos do upstream (formato OpenRouter) são reenviados no `assistant`.
- `max_completion_tokens` vira `max_tokens` fora de `api.openai.com` (exceto modelos OpenAI "novos") (`routers/openai.py:1553-1561`). `user` (objeto) só para pipelines.
- Com `provider: llama.cpp` e Continue: `continue_final_message: true`, `add_generation_prompt: false` (`routers/openai.py:1576-1587`).

### Erros e retentativas

- Sem retry no caminho do modelo. Repassa `retry-after` / `retry-after-ms` (`routers/openai.py:1668,1719`).
- Timeout total 300 s (`AIOHTTP_CLIENT_TIMEOUT`); ociosidade de stream `AIOHTTP_CLIENT_STREAM_IDLE_TIMEOUT` (sem limite por padrão) (`env.py:606-623`).
- Erro HTTP com `content-type: text/event-stream` é lido como corpo de erro; JSON é repassado, texto vira `{"error":{"message","code"}}` (`routers/openai.py:1662-1700`).
- Se a conexão cai no meio da resposta, o texto já recebido é salvo e um erro do provedor encerra as chamadas de ferramenta daquela resposta (release notes v0.14.0).
- Sem fallback entre conexões.

### Snippet de setup do Thinker

O do Thinker (`packages/shared/src/setup-snippets.ts:433-447`) continua válido: URL com `/v1`, chave `thk_`, Headers `{"x-session-key": "{{CHAT_ID}}"}`, Model IDs vazio. Melhorias (G5): acrescentar `"X-Title": "Open WebUI"` e `"X-OpenWebUI-Task": "{{TASK}}"` nos Headers, trocar a dica de `TASK_MODEL` por System Model (`SYSTEM_MODEL`) e dizer para escolher "OpenAI-Compatible" no menu + (G6).

### Formato na rede

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede) (e Responses, quando a conexão é `api_type: responses`). Variante de harness: o que o Open WebUI manda além do protocolo e o que lê da resposta.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `model`, `messages`, `stream`, parâmetros do modelo (`temperature`, `top_p`, `max_tokens`, `reasoning_effort`, `seed`, `stop`, `logit_bias`, penalidades) e campos extras configurados por modelo. Sem `metadata`; `user` só em pipelines. `stream_options.include_usage` só com a capacidade `usage` ligada. `assistant` pode trazer `reasoning_content` (provider `llama.cpp`), `reasoning` (`vllm`/`openrouter`) ou `reasoning_details` (se recebidos). `tool` com `content` string ou `[{type:"text", text, cache_control}]` | sdk open-webui/open-webui@v0.14.0 `routers/openai.py:1464-1643`, `utils/misc.py:480-675`, `main.py:1223-1225` | não verificado em produção |
| Resposta | Lê `choices[0].message.content`, `reasoning_content` ou `reasoning`, `tool_calls`, `finish_reason`, `usage` | sdk @v0.14.0 `utils/middleware.py:4470-4500,4567-4616` | não verificado em produção |
| Uso | Lê `usage` (e `timings` do llama.cpp) de qualquer chunk e guarda o último; tolera ausência | sdk @v0.14.0 `utils/middleware.py:3905-3912` | não verificado em produção |
| Stream | `data:`-only SSE até `[DONE]`. Por delta: `content`, `reasoning_content` ou `reasoning` ou `thinking`, `tool_calls`; `finish_reason` guardado. Erro após HTTP 200: chunk com `error` (string ou objeto não vazio), `status` `error`/`failed` ou `success:false` com `message` | sdk @v0.14.0 `utils/middleware.py:225-250,3872-3920` | não verificado em produção |
| Ferramentas | Chamadas paralelas montadas por `index` do delta; id do upstream reaproveitado em `tool_call_id`. Tolera argumentos em code fence, codificados duas vezes ou com tipos em string, e chamadas escritas como texto (v0.14.0) | sdk @v0.14.0 `utils/middleware.py:5615-5730`; release notes v0.14.0 | não verificado em produção |
| Raciocínio | Sem assinatura própria. Reenvio no turno seguinte conforme `provider` da conexão (padrão: não reenvia texto; `reasoning_details` sim) | sdk @v0.14.0 `utils/middleware.py:2204-2222` | não verificado em produção |
| Erro | Repassa o corpo JSON e o status ao usuário; mostra `error.message`; repassa `retry-after(-ms)` | sdk @v0.14.0 `routers/openai.py:1662-1730` | não verificado em produção |

#### POST /v1/responses (diferenças em relação a OpenAI Responses; só com `api_type: responses`)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Convertido de Chat Completions: `system` vira `developer`; `input` com `message`, `function_call`, `function_call_output` e itens `reasoning` com `encrypted_content` reenviados; `max_tokens` → `max_output_tokens`; `response_format` → `text.format`; remove `stream_options`, `logit_bias`, penalidades e `stop`. `previous_response_id` só com `ENABLE_RESPONSES_API_STATEFUL=true` (padrão `False`) | sdk @v0.14.0 `routers/openai.py:1243-1400`, `utils/middleware.py:6555-6570`, `env.py:1137` | não verificado em produção |
| Resposta | Sem streaming, converte para formato simples (`convert_responses_result`) | sdk @v0.14.0 `routers/openai.py:1408-1460` | não verificado em produção |

## Como o Thinker implementa hoje

- Superfície Chat Completions; plataforma `open-webui` em `packages/shared/src/agent-type.ts:35,89,118,138,154,175` (categoria `automation`).
- Snippet: `getOpenWebUISnippet` com `OPEN_WEBUI_SESSION_HEADERS = {"x-session-key": "{{CHAT_ID}}"}` (`packages/shared/src/setup-snippets.ts:433-447,561`). Componente `packages/frontend/src/components/OpenWebUISetup.tsx` (ligado em `SetupStepAddProvider.tsx:146-147`), textos `harnesses.guides.openWebUI*` em `packages/frontend/src/i18n/locales/{en,pt-BR}/harnesses.ts` (a dica cita `TASK_MODEL`). Guia: `docs/usuario/conectar-harnesses.md:351-362,448-450,484`.
- Sessão: `x-openwebui-chat-id` está na lista de cabeçalhos de sessão de harness (`packages/backend/src/routing/proxy/harness-session.ts:15,31`), usada em `proxy.controller.ts:680,1400`. O nome do harness na sessão ao vivo sai de `x-openwebui-chat-id` (`packages/backend/src/live-session/live-wire.ts:53`); com só `x-session-key` a sessão não é rotulada como Open WebUI.
- Classificação do chamador: `caller-classifier.ts:37-39` lê `HTTP-Referer`/`X-Title`; o Open WebUI não os manda para o Thinker.
- `GET /v1/models` em `proxy.controller.ts:318`.
- `include_usage` é forçado no upstream pelo Thinker (`provider-client.ts:1086`), então a ausência no pedido do Open WebUI não tira o custo.
- Raciocínio: cache de `reasoning_content` por sessão e id de tool call repõe o campo quando o cliente não o reenvia (`reasoning-content-cache.ts`), o que cobre o Open WebUI com provider padrão (precisa de sessão, ou seja, do cabeçalho do snippet).
- `/v1/responses` existe (`proxy.controller.ts:653`), mas `previous_response_id` e `conversation` dão 400 `M303` (`proxy.service.ts:641-646`).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/OpenWebUISetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `pt-BR/harnesses.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/proxy.service.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/reasoning-content-cache.ts`
- `packages/backend/src/live-session/live-wire.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem snippet/guia nem cabeçalho de sessão na conexão. | frontend-dev | [#385](https://github.com/patrickbrandao/thinker/issues/385) | resolvida (guia e snippet com x-session-key {{CHAT_ID}}) |
| G2 | degradação | Thinker não lia `X-OpenWebUI-Chat-Id`. | backend-dev | [#318](https://github.com/patrickbrandao/thinker/issues/318) (mesma causa) | resolvida (`harness-session.ts:31`) |
| G3 | oportunidade | Requisições de fundo chegam como chats normais. `{{TASK}}` em cabeçalho customizado dá o nome da tarefa (`title_generation`, `tags_generation`, `follow_up_generation`, ...; vazio no chat) e permitiria marcá-las nos logs ou roteá-las para modelo barato. Depende de G5 para o cabeçalho chegar. | backend-dev | — | aberta |
| G4 | oportunidade | Sem `User-Agent` próprio nem `X-Title`, o `caller-classifier.ts` não identifica o Open WebUI, e a sessão com `x-session-key` não é rotulada como Open WebUI (`live-wire.ts:53` só olha `x-openwebui-chat-id`). Correção mais barata: `"X-Title": "Open WebUI"` nos Headers recomendados (G5). | frontend-dev | [#728](https://github.com/patrickbrandao/thinker/issues/728) (mesma correção de G5) | aberta |
| G5 | oportunidade | Snippet e guia: faltam `X-Title` e `X-OpenWebUI-Task: {{TASK}}` nos Headers; a dica usa `TASK_MODEL` (renomeado para System Model / `SYSTEM_MODEL` na v0.14.0, nome antigo ainda aceito); não diz para escolher "OpenAI-Compatible" no menu +. | frontend-dev | [#728](https://github.com/patrickbrandao/thinker/issues/728) | aberta |
| G6 | quebra | Só com conexão Responses + `ENABLE_RESPONSES_API_STATEFUL=true`: a rodada de ferramenta seguinte manda `previous_response_id` e o Thinker responde 400 `M303` (`proxy.service.ts:641-646`). Sugestão: documentar no guia que a conexão deve ser Chat Completions, ou Responses sem esse modo. | frontend-dev | [#733](https://github.com/patrickbrandao/thinker/issues/733) | aberta |

## Histórico

- 2026-11-03: esqueleto criado, sem pesquisa.
- 2026-11-03: primeira revisão completa contra `v0.13.0` e docs @ 5b95953. Aberta G1 (#385); G2 vinculada ao #318; G3 e G4 como oportunidade.
- 2026-12-09: revisão contra `v0.14.0` (f8e9e6c; releases v0.13.1 a v0.14.0) e docs @ ce4050a. Novos: placeholders `{{USER_IP}}`/`{{X_FORWARDED_FOR}}`, valores de `{{TASK}}` confirmados, campo Provider controlando o reenvio de raciocínio, `cache_control` em mensagens `tool`, prefixo estável para prompt cache, System Model (`SYSTEM_MODEL`), escolha Chat Completions/Responses ao criar conexão, `auth_type` `aws_sigv4`, padrão de `usage` confirmado desligado. G1 e G2 confirmadas resolvidas no código. Abertas G5 (#728, também cobre G4) e G6 (#733). `### Formato na rede` preenchido a partir do fonte (nível `doc`; harness sem endpoint para sonda).
