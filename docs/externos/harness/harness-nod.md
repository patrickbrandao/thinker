---
id: harness-nod
categoria: harness
entidade: Nod
agente: harness-nod
thinker_ids: [nod]
revisado_em: 2026-12-09
versao_observada: nod-v0.10.10 (commit 6efef38, 2026-12-08; main 8d69e2d de 2026-12-09 com desktop 0.10.11 no CHANGELOG, sem tag; Pi 1.7.0, commit fb0fe82; openai-node 7.59.0)
---

# Nod (harness)

Especificação mantida pelo agente `harness-nod` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Identificação (confiança alta).** Nod é o agente pessoal de código aberto da n8n (`n8n-io/nod`, Apache-2.0, TypeScript, criado em 2026-09-25, tags `nod-v<versão>` a cada poucos dias). É um servidor de longa duração (Fastify + PostgreSQL, porta 4310) com UI web, app desktop (Electron), canais Telegram e WhatsApp e um computador próprio em contêineres. Não é o produto de workflows (esse é o [`harness-n8n`](harness-n8n.md)).
- **Camada de modelo = Pi embutido.** `@earendil-works/pi-ai` e `@earendil-works/pi-coding-agent` fixados em **1.7.0** (desde o `nod-v0.10.4`), que usam o SDK `openai` **7.59.0**. Os dois patches do Nod sobre o Pi não tocam o fio (`dist/utils/overflow.js` e `dist/extensions/codemode/execute.js`). O comportamento base do Pi está em [`harness-pi`](harness-pi.md) (lido lá na v1.5.0); aqui fica o que o Nod fixa e o que foi conferido na 1.7.0.
- **Caminho até o Thinker:** a conexão **OpenAI-compatible** (provedor interno `compatible`), só **Chat Completions**, sempre em stream. Não há como escolher Messages ou Responses para um endpoint próprio. Existe uma segunda conexão de endereço livre, `bifrost`, com o mesmo código e diferenças pequenas (preços e visão vindos de uma planilha pública, tempos de espera de provedor hospedado).
- **Resposta curta à pergunta de identificação:** contra um endpoint `compatible` o Nod manda `User-Agent: nod` (literal, **sem versão**) mais os `x-stainless-*` do SDK `openai`. **Nada** no cabeçalho ou no corpo identifica a thread, o turno, o tipo de requisição (turno do usuário, compactação, curador de memória, verificação, subagente, modelo reserva) ou o canal (web, desktop, Telegram, WhatsApp). `sendSessionAffinityHeaders` fica desligado, `prompt_cache_key`, `user`, `metadata`, `session_id`, `x-session-affinity` e `x-client-request-id` não são enviados. Todo tráfego do Nod cai na sessão `default` do Thinker (G1).
- **Cabeçalhos próprios na conexão:** o Nod não tem campo nem variável para isso (a conexão guarda só endereço e chave). Duas variáveis de ambiente de bibliotecas embutidas mudam o fio sem o Nod documentar: `OPENAI_CUSTOM_HEADERS` (SDK `openai`, cabeçalhos estáticos em toda chamada feita pelo SDK) e `PI_CACHE_RETENTION=long` (pi-ai, faz aparecer `prompt_cache_key` com um HMAC da thread). Nenhuma foi vista ao vivo.
- **Descoberta de modelos:** `GET {url}/models` e, se o endereço não termina em `/v1`, `GET {url}/v1/models`; lê só `id`, `context_length`/`context_window`/`max_model_len` e `reasoning.supported_efforts`. Depois sonda `GET /api/version` e `GET /api/v1/models` para reconhecer Ollama e LM Studio; o Thinker responde 404 às duas, então o Nod o trata como servidor genérico: contexto e esforços vêm da lista do Thinker, **todo modelo é só texto** (G3) e sem preço ("No price").
- O Thinker tem a plataforma `nod` (categoria `personal`, superfície `chat_completions`), com snippet, tela de setup e seção no guia; o `User-Agent: nod` é reconhecido como cliente `nod` (G2 e G4 resolvidas).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Repositório do Nod | <https://github.com/n8n-io/nod> | tag `nod-v0.10.10` (2026-12-08, commit `6efef38`); `main` em `8d69e2d` (2026-12-09): 17 commits depois da tag, Pi ainda 1.7.0, nada muda o fio da conexão `compatible` (ver Histórico) |
| Releases do Nod | <https://github.com/n8n-io/nod/releases> | `nod-v0.10.10` (2026-12-08) é a última release; `desktop/CHANGELOG.md` já traz `0.10.11` (2026-12-09) sem tag `nod-v0.10.11` publicada |
| Camada de modelo (`src/providers/pi/models.ts`, `index.ts`, `fallback.ts`, `usage.ts`, `memory-curator.ts`, `context.ts`), identidade (`src/providers/attribution.ts`), erros (`src/providers/model-error.ts`) | repositório, tag `nod-v0.10.10` | idem |
| Configuração (`.env.example`, `src/server/composition.ts`, `src/server/models.ts`, `src/ports/models.ts`, `src/shared/models.ts`) | repositório, tag `nod-v0.10.10` | idem |
| Documentação publicada (fonte em `docs/src/content/docs/`: `connect/models.mdx`, `connect/local-models.mdx`, `how-it-works/agent-runtime.md`, `how-it-works/threads-and-turns.md`) | <https://nod.n8n.io/> | fonte da tag `nod-v0.10.10` (site publicado não lido) |
| Pi na versão fixada (`packages/ai/src/api/openai-completions.ts`, `utils/identity.ts`, `utils/retry.ts`, `cache-warming.ts`; `packages/coding-agent/src/core/compaction/compaction.ts`, `cache-warmer.ts`, `settings-defaults.ts`) | <https://github.com/earendil-works/pi> | tag `v1.7.0` (2026-11-27, commit `fb0fe82`); já existe `v1.8.0`, que o Nod ainda não usa |
| SDK `openai` usado pelo pi-ai (`src/client.ts`, `src/internal/utils/env.ts`) | <https://github.com/openai/openai-node> | tag `v7.59.0` (só os trechos de cabeçalhos; o resto pertence a [`harness-openai-sdk`](harness-openai-sdk.md)) |

Leitura por clone raso no scratchpad; nada executado. Sem captura em `docs/externos/capturas/harness-nod/`.

## Contrato

### Configuração do gateway

- **Pela interface:** Settings → Models → Add connection → **OpenAI-compatible** (no onboarding: More providers → Your own server). Campos: **Server address** (vem preenchido com `http://localhost:11434/v1`) e **API key** opcional. A rota do Nod aceita só `url`, `key` e `provider` (`src/server/models.ts:1811-1822`); a credencial salva é `{type:'endpoint', url, key?}` (`src/ports/models.ts:12`). Para o Thinker: `http://<host>:2099/v1` e a chave `thk_...`.
- **Por ambiente** (instalação pelo fonte ou self-host; `.env.example:8-9,52,60`, `src/server/composition.ts:298-357`): `LLM_PROVIDER=compatible`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY` (opcional) e `LLM_MODEL` (vazio = primeiro modelo da lista). A conexão aparece em Models como "Server settings" e só sai removendo a variável.
- **Normalização do endereço** (`src/server/models.ts:130-149`): acrescenta `http://` quando falta o esquema, aceita só `http`/`https`, recusa usuário, senha, query e fragmento, e remove as barras finais. Sem `/v1` no fim, o Nod tenta `{url}/models` e depois `{url}/v1/models` e guarda a forma que respondeu (`src/providers/pi/models.ts:404-432`); as inferências vão para `{essa forma}/chat/completions`.
- **Chave:** sai como `Authorization: Bearer <chave>`. Sem chave, o Nod entrega ao SDK o valor interno `nod-no-key` e remove o `Authorization` antes de enviar (`models.ts:265,1307,1443-1446`). O Thinker exige chave, então o campo é obrigatório na prática.
- **Redirecionamentos recusados:** toda chamada (descoberta e inferência) usa `redirect: 'error'` (`models.ts:409,453,1450`). Um proxy reverso que redireciona `http` para `https` faz a conexão falhar; use o endereço final.
- **Alcance de rede:** o endereço precisa ser alcançável a partir do servidor do Nod; em Docker, `localhost` é o contêiner do Nod (`connect/local-models.mdx`).
- **Só Chat Completions:** os modelos de `compatible` e `bifrost` são sempre registrados com `api: 'openai-completions'` (`models.ts:523`). Não há opção de Messages nem de Responses para endpoint próprio.
- **Cabeçalhos próprios:** não há campo na interface, na rota ou no `.env` do Nod. Ver "Cabeçalhos e sessão" para as duas variáveis de biblioteca que funcionam por efeito colateral.
- **Plano Claude (só em `main`, desktop 0.10.11, sem tag):** nova opção Anthropic → Sign in with Claude, que executa o `claude` local (Claude Code 2.1.280+) a cada passo; vai direto à Anthropic e não passa por endpoint `compatible`. Sem efeito para o Thinker (`src/providers/pi/claude-cli.ts`, `connect/models.mdx`).
- **Conexão `bifrost`** (Settings → Models → Bifrost, ou `LLM_PROVIDER=bifrost`, `BIFROST_BASE_URL`, `BIFROST_API_KEY`; desde o `nod-v0.10.7`): mesmo código de descoberta e de requisição, sem as sondas de Ollama/LM Studio, com preços e visão lidos de `https://getbifrost.ai/datasheet` pelo id do modelo (requisição sem chave nem endereço) e com os tempos de espera de provedor hospedado (`models.ts:389-401,458-461,518,533,536,1384-1389`). Nada impede apontá-la para o Thinker (G5).

### Seleção de modelo

- A lista vem de `GET {url}/models`. O Nod lista **todo** `id` devolvido (1 a 200 caracteres), sem filtrar por capacidade; a doc avisa que, sem detalhes do servidor, aparecem até modelos que não conversam (`connect/local-models.mdx`, "Other OpenAI-compatible services").
- Campos lidos de cada entrada (`models.ts:434-447`): `id`, `context_length`, `context_window`, `max_model_len` (inteiros positivos; o primeiro presente nessa ordem vale) e `reasoning.supported_efforts` (lista de strings). Todo o resto é ignorado para `compatible`: `max_output_tokens`, `top_provider`, `supported_parameters`, `architecture`, `pricing`, `capabilities`, `owned_by`.
- Padrões quando faltam (`models.ts:504-537`): contexto **128000**; saída `min(32768, contexto/2)`; entrada **só texto**; sem raciocínio; custo zero. A saída efetiva ainda é limitada a metade da janela, ou a um quarto abaixo de 65536 (`src/providers/pi/context.ts:11-21`).
- Esforços (`models.ts:253-262,498-503`): só valem os níveis `minimal`, `low`, `medium`, `high`, `xhigh`, `max`; "desligado" só existe se a lista trouxer `none`. Sem `none`, o Nod não consegue desligar o raciocínio daquele modelo e sempre manda algum nível.
- Janela abaixo de 65536 liga o modo compacto: instruções curtas, uma ferramenta detalhada por vez, compactação mais cedo (`context.ts:11-31`, `connect/models.mdx` "Models with a small context window"). A doc pede ao menos 64000 de contexto e suporte a ferramentas.
- Escolha: o primeiro modelo da lista é selecionado quando o usuário ainda não escolheu (no Thinker, `auto`); depois, Settings → Models. Há modelo principal, modelo leve, modelos por tipo de trabalho (agendamentos, trabalho que o Nod inicia sozinho, tarefa), até três **modelos reserva** e o verificador de ações (Trust), que pode ser de outra conexão (`connect/models.mdx:285-310`). Trabalho de fundo usa um modelo menor "da mesma conexão quando ela tem um"; numa conexão `compatible` isso é o próprio modelo escolhido (`connect/local-models.mdx`, tabela "What changes").
- Atualizar a lista: Manage → adicionar de novo o mesmo endereço (atualiza a conexão existente) ou "Reload models".

### Cabeçalhos e sessão

O que sai para um endpoint `compatible` (por exemplo o Thinker) em **toda** requisição de inferência:

| Cabeçalho | Valor | Origem |
|---|---|---|
| `User-Agent` | `nod` (literal, minúsculo, sem versão) | `nodIdentity.userAgent = {custom:'nod'}` (`src/providers/attribution.ts:3-8`); o pi-ai devolve o valor custom como está (`pi packages/ai/src/utils/identity.ts:75-82`) e o põe em `defaultHeaders` do SDK (`openai-completions.ts:682,709-715`), que sobrepõe o `OpenAI/JS 7.59.0` do SDK (`openai-node src/client.ts:2476-2495`) |
| `Authorization` | `Bearer <chave>` (ausente sem chave) | `models.ts:1307,1443-1446` |
| `X-Stainless-Lang`, `-Package-Version`, `-OS`, `-Arch`, `-Runtime`, `-Runtime-Version` | `js`, `7.59.0`, plataforma, `node`, versão do Node (o Nod exige Node >= 24.21) | SDK `openai` (`src/client.ts:2476-2495`) |
| `X-Stainless-Retry-Count` | sempre `0` (o Nod desliga o retry do provedor: `maxRetries: 0`) | `models.ts:1410`; `openai-completions.ts:291-295` |
| `X-Stainless-Timeout` | `1800` em toda requisição da conexão `compatible` (30 minutos); ausente na `bifrost`, salvo `10` nas tarefas curtas do curador | `models.ts:70,1411`; `memory-curator.ts:262` |
| `Accept`, `Content-Type` | `application/json` | SDK |

- **Atribuição:** `nodIdentity.attribution` (`name: nod`, `url: https://nod.n8n.io`, `categories: ['personal-agent']`) só vira cabeçalho para OpenRouter (`HTTP-Referer`, `X-OpenRouter-Title`, `X-OpenRouter-Categories`), NVIDIA NIM e OpenCode, decidido pelo provedor ou pelo host da URL (`identity.ts:92-124`); `http-referer`/`x-title` só para `ai-gateway.vercel.sh` (`attribution.ts:17-19`). Para o Thinker, nenhum.
- **Sessão: nada é enviado.** O pi-ai recebe o id da sessão do Pi (`pi packages/agent/src/agent.ts:481`), mas só o põe no fio em dois casos, ambos fora para `compatible`:
  1. cabeçalhos de afinidade (`session_id`, `x-client-request-id`, `x-session-affinity`, ou `x-session-id` no formato OpenRouter) exigem `compat.sendSessionAffinityHeaders`, cujo padrão é verdadeiro só para OpenRouter (`openai-completions.ts:692-702,1548,1625-1626`); o `compat` que o Nod grava tem só `supportsStore: false`, `supportsDeveloperRole: false` e `maxTokensField: 'max_tokens'` (`models.ts:526-530`);
  2. `prompt_cache_key` no corpo exige URL contendo `api.openai.com` ou retenção `long` (`openai-completions.ts:739-755`); o Nod só pede retenção `long` em modelos `anthropic-messages` (`index.ts:707-717`).
- Também não vão `user`, `metadata`, `store`, `x-session-key` nem cabeçalho de sessão-mãe. Os ids de thread, sessão, turno, execução e execução-mãe (`session_id`, `turn_id`, `run_id`, `parent_run_id`) existem só nos rastros locais e na exportação OTLP do Nod (`index.ts:553-579`, `memory-curator.ts:314-321`), nunca na chamada ao modelo.
- **Tipo de requisição e canal:** sem marcador estrutural. O canal (web, Telegram, WhatsApp) só aparece em prosa dentro do contexto do dono no prompt (`src/runtime/prompt.ts:228-239`). O modelo reserva repete o mesmo corpo com outro `model` (`fallback.ts:115-124`). Os tipos só se distinguem por heurística de conteúdo (frágil, pode mudar a cada versão):

  | Tipo | Sinais no corpo |
  |---|---|
  | Turno do agente principal ou de subagente | tem `tools` (entre elas `nod_tool_search`, `send_message`); o subagente usa sessão do Pi em memória, outro prompt e menos ferramentas, sem campo que o marque (`src/runtime/index.ts:1356-1363`) |
  | Compactação | sem `tools`; system começa com "You are a context summarization assistant"; uma mensagem `user` que começa com `<conversation>` (`pi compaction.ts:684-694,701-716`) |
  | Curador (memória, classificação, revisão de ação, ideias, visão) | sem `tools`; exatamente system + uma `user` cujo texto é JSON; `max_tokens` 512 (`classify`, `attention`, `activity`), 2048 (`ideas`) ou 8192 (demais), sempre limitado ao máximo do modelo (`memory-curator.ts:187-199,260`) |
  | Verificação do modelo na escolha | system `Return only {"ok":true}.` e `user` `{}` (`src/server/composition.ts:1894-1902`) |
  | Aquecimento de cache | `max_tokens: 1`; **não ocorre** em `compatible`: o modelo não declara `promptCache`, então o aquecedor do Pi fica inativo (`pi cache-warmer.ts:131-151`, `cache-warming.ts:55-62`) |

- **Variáveis de biblioteca que mudam o fio (não documentadas pelo Nod, não vistas ao vivo):**
  - `OPENAI_CUSTOM_HEADERS` no ambiente do Nod (o `.env` é carregado em `process.env` por `dotenv`, `src/server/config.ts:1`): o SDK `openai` lê linhas `Nome: valor` e as soma aos cabeçalhos padrão (`openai-node src/client.ts:658-668`). Valores **estáticos** e válidos para toda chamada feita pelo SDK no processo, inclusive a outros provedores que usem o SDK (a OpenAI, por exemplo). Serve para marcar o aplicativo ou fixar uma sessão única (`x-session-key: nod`), não para separar threads.
  - `PI_CACHE_RETENTION=long`: o pi-ai passa a enviar `prompt_cache_key` e `prompt_cache_retention: "24h"` (`openai-completions.ts:203-211,739-755`). Nas requisições do agente (principal e subagentes) uma extensão do Nod troca a chave por `HMAC-SHA256(segredo, threadId)` em base64url de 43 caracteres (`index.ts:224-234,937`). O segredo é aleatório por processo, então a chave muda a cada reinício do Nod; compactação e curador continuam sem chave. A variável vale para todos os provedores do processo (em Anthropic muda a escrita de cache para 1 h, mais cara).
- **Mudança mínima no Nod que resolveria a sessão** (fora do controle do Thinker): `sendSessionAffinityHeaders: true` no `compat` de `compatible`/`bifrost` (`models.ts:526-530`). O Pi mandaria `session_id`, `x-client-request-id` e `x-session-affinity` com o id da sessão do Pi, que o Thinker já lê.

### Outros endpoints

- **Descoberta** (ao conectar, ao recarregar e na partida com `.env`), todas `GET` com `Authorization` (se houver chave), `User-Agent: nod`, `redirect: 'error'` e limite de 15 s (`models.ts:383-544`):
  1. `GET {url}/models`; se o endereço não termina em `/v1` e a resposta não é uma lista `{data:[...]}`, `GET {url}/v1/models`. Falha de rede encerra a descoberta com a causa; erro HTTP ou lista inválida passa para a segunda forma; se as duas falham, o Nod mostra os dois resultados (status e motivo, com chave e endereço mascarados).
  2. Só na conexão `compatible`, em paralelo, na raiz (endereço sem `/v1`): `GET /api/version` (Ollama) e `GET /api/v1/models` (LM Studio 0.4+). Respostas não 2xx ou não JSON são ignoradas em silêncio.
  3. Se `/api/version` devolver `{version: string}`: `GET /api/ps` e, para cada modelo listado que não esteja na lista do LM Studio, `POST /api/show` com `{model}` (três por vez).
- Sem contagem de tokens, health ou telemetria contra o gateway. Fala e decisão usam outros serviços (OpenAI, OpenRouter, ElevenLabs, TypeSafe) e não passam pela conexão `compatible`.
- Com `bifrost`: além de `/models` e `/v1/models`, um `GET https://getbifrost.ai/datasheet` (público, sem chave), que não vai ao gateway.

### Recursos usados

- **Streaming sempre:** o pi-ai fixa `stream: true` e `stream_options: {include_usage: true}`, inclusive no curador e na compactação (`openai-completions.ts:746-759`). Não há caminho sem stream.
- **Ferramentas:** `tools` no formato de função, sem `strict`, sem `tool_choice` e sem `parallel_tool_calls` (`openai-completions.ts:778-793,1419-1454`). O Nod depende de chamadas de ferramenta para quase tudo e executa em paralelo as que marca como paralelas; ferramentas adiadas entram pelo `nod_tool_search`, então a lista `tools` muda entre requisições da mesma conversa.
- **Ids de chamada de ferramenta:** o Nod devolve os ids como o servidor mandou enquanto a mensagem foi gerada pelo mesmo `model` do pedido atual. Mensagens geradas por outro modelo (troca de modelo ou modelo reserva) têm os ids que não casam com `^[A-Za-z0-9]{9}$` trocados por 9 hexadecimais do SHA-256 do id original, com os `tool_call_id` correspondentes (`models.ts:1181-1214,1401-1403`). Com o `model` fixo em `auto`, os ids do Thinker voltam sem alteração.
- **Papel de sistema:** sempre `system` (o Nod desliga `developer`); `max_tokens` (não `max_completion_tokens`); sem `store` (`models.ts:526-530`; `openai-completions.ts:761-772,1152`).
- **Limite de saída sempre presente:** `max_tokens = min(pedido, saída do modelo)` em toda requisição (`models.ts:1404-1409`); com a lista do Thinker isso costuma ser 32768.
- **Raciocínio:** `reasoning_effort` com o nível escolhido quando o modelo tem esforços; lê `reasoning_content`, `reasoning` ou `reasoning_text` do delta e devolve o texto no mesmo campo nas mensagens `assistant` seguintes (`openai-completions.ts:886-894,505-536,1231-1262`).
- **Imagens:** só para modelos marcados com visão, o que em `compatible` exige detalhes de Ollama ou LM Studio (`models.ts:533`). Pelo Thinker, **nunca**: capturas de tela do navegador e imagens do usuário não vão ao modelo (G3). Áudio nativo só existe em modelos da OpenAI.
- **Cache de prompt:** nenhum campo de cache em `compatible` por padrão (sem `cache_control`, sem `prompt_cache_key`).
- **Compactação:** feita pelo Pi com o modelo da sessão no menor esforço; dispara em 256k tokens ou a 16384 do fim da janela, o que vier antes (abaixo de 65536: metade da janela) (`context.ts:25-31`, `index.ts:949-969`).
- **Custo e uso:** o Nod calcula custo pela tabela de preços do modelo; em `compatible` os preços são zero, o uso aparece como "No price" e não conta para o limite mensal nem para os check-ins de tarefa. Não lê `usage.cost` nem preços do gateway (`usage.ts:11-31,68-90`; `openai-completions.ts:1456-1503`, custo reportado só para OpenRouter). A "preparação automática" não roda em modelo sem preço (`connect/local-models.mdx`).
- **Subagentes e trabalho paralelo:** sessões do Pi em memória, em paralelo com o turno principal; chat, cada tarefa salva e cada disparo de agendamento têm sessão própria e rodam em paralelo (`how-it-works/threads-and-turns.md`). O gateway recebe requisições concorrentes da mesma instalação sem nada que as agrupe.

### Erros e retentativas

- **Retry do provedor desligado** (`maxRetries: 0` no pi-ai e no SDK). O retry é do agente do Pi: erros temporários são repetidos até **3 vezes**, esperando 4, 8 e 16 s, ou **1 vez** quando há modelos reserva (`index.ts:856-860`; `connect/models.mdx:298`). O curador repete até 2 vezes com base de 250 ms, exceto nas tarefas curtas, `vision` e `ideas` (`memory-curator.ts:326-330`).
- **Classificação por texto** da mensagem de erro, não pelo status (`pi packages/ai/src/utils/retry.ts:7-35,37-170,315-320`). A mensagem é a do SDK (`<status> <mensagem do corpo>`), à qual o Nod acrescenta ` (HTTP <status>) (transport cause: <código>) [request phase: <fase>]` (`models.ts:1593-1596`). É temporário o que contém `429`, `500`, `502`, `503`, `504`, `520`, `524`, `525`, `rate limit`, `too many requests`, `overloaded`, `server error`, `internal error`, `timeout`, `terminated`, `connection ...`, `ended without`, entre outros. **Nunca é repetido** o que contém `insufficient_quota`, `quota exceeded`, `out of budget`, `billing` ou `available balance`, mesmo com 429. Logo, o texto do erro do Thinker decide: limite de orçamento ou de cota deve usar uma dessas expressões; limite de taxa passageiro não deve.
- **Stream sem `finish_reason`** vira erro "Stream ended without finish_reason" (temporário, repetido). `finish_reason` fora de `stop`, `end`, `length`, `tool_calls`, `function_call` vira erro "Provider finish_reason: <valor>"; `content_filter` não é repetido, `error` é (`openai-completions.ts:612-623,1505-1529`; `retry.ts:126-128`).
- **Silêncio:** na conexão `compatible` o limite é de **30 minutos** sem nenhum evento (cabeçalhos, corpo e vigia), depois do qual o Nod reenvia até três vezes; na `bifrost` e nos provedores hospedados, 90 s até o primeiro evento e 10 minutos entre eventos (`models.ts:70-72,1384-1389,1451-1459`). Um Thinker travado segura o turno do Nod por muito tempo na conexão `compatible`.
- **Estouro de contexto:** detectado por texto do erro; o Nod compacta e tenta uma vez. O patch do Nod exclui dessa detecção 401, 402, 403, 404, 408, 409, 410, 429 e 5xx, códigos de cota e limites de tokens por minuto (`patches/@earendil-works__pi-ai@1.7.0.patch`).
- **Modelo reserva:** falha antes de a resposta começar passa para o próximo reserva (erro temporário, depois de uma repetição; erro definitivo, na hora); recusa do modelo e contexto longo demais não passam (`fallback.ts:62-66,127-130`).
- **Pausa do trabalho automático:** depois de uma falha não temporária, o trabalho automático (checagens de fundo, agendamentos recorrentes) para de usar aquele modelo naquela conexão por 2, 6, 18, 54, 162 minutos e no máximo 6 horas; pedidos do usuário sempre passam (`connect/models.mdx:75`).
- **Reenfileirar o turno (nível de thread):** além do retry do agente, um turno que falha antes de responder pode ser reenfileirado se a falha for de um tipo temporário. O tipo vem de `modelFailure` (`src/providers/pi/traces.ts:117-140`), que lê o `(HTTP <status>)` e o texto: `rate limit`/`429` = `rate_limited`, `insufficient_quota`, `quota ... exceeded`, `usage limit` = `quota_exhausted`, `insufficient credits`/`payment required` = `billing`, 5xx = `unavailable`, 408/504 ou `timeout` = `timeout`, 403 = `permission`, outro 4xx = `invalid_request`, 413 ou `request too large` = `context_too_large`. Na tag `nod-v0.10.10` o tipo `unknown` (sem status e texto não reconhecido) também era reenfileirado; em `main` (`6ee926d`, desktop 0.10.11) só `rate_limited`, `timeout` e `unavailable` (`src/server/thread.ts:3553-3572`). Erro do Thinker com status HTTP nunca cai em `unknown`.
- **Descoberta:** 401/403/404 em `/models` são mostrados com status e `message`/`type`/`code` do corpo JSON (`src/providers/model-error.ts:34-90`).

### Snippet de setup do Thinker

Snippet `getNodSnippet`/`getNodEnvSnippet` (`packages/shared/src/setup-snippets.ts`), tela `NodSetup.tsx` e seção "Nod" em `docs/usuario/conectar-harnesses.md`, escritos pelo contrato acima (não validados ao vivo):

Pela interface do Nod: Settings → Models → Add connection → **OpenAI-compatible**; Server address `http://<host-do-thinker>:2099/v1`; API key `thk_...`; Connect; escolher `auto` (vem selecionado por ser o primeiro da lista).

Por `.env` do Nod (instalação pelo fonte ou self-host):

```sh
LLM_PROVIDER=compatible
OPENAI_COMPATIBLE_BASE_URL=http://localhost:2099/v1
OPENAI_COMPATIBLE_API_KEY=thk_SUA_CHAVE
LLM_MODEL=auto
```

Avisos que o guia precisa dar: usar o endereço final (o Nod recusa redirecionamento); em Docker trocar `localhost` pelo host alcançável do contêiner do Nod; o Nod trata os modelos como só texto e sem preço; todas as conversas do Nod aparecem numa sessão só no Thinker; depois de mudar modelos no Thinker, adicionar o mesmo endereço de novo no Nod para recarregar a lista.

### Formato na rede

Variante de harness: o que o Nod manda além do protocolo base e o que exige da resposta. Fontes abreviadas: **nod** = `sdk n8n-io/nod@nod-v0.10.10`, **pi** = `sdk earendil-works/pi@v1.7.0`, **oai** = `sdk openai/openai-node@v7.59.0`. Nada foi visto na rede: o Nod é cliente, não há endpoint público para sondar e não há captura, então todo `Ao vivo` é `não verificado em produção`.

#### `POST {url}/chat/completions` (diferenças em relação a [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede))

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sempre `{model, messages, stream:true, stream_options:{include_usage:true}, max_tokens}`; opcionais `tools` e `reasoning_effort`. **Nunca**: `store`, `max_completion_tokens`, `tool_choice`, `parallel_tool_calls`, `temperature`, `top_p`, `user`, `metadata`, `response_format`, `prompt_cache_key` (salvo `PI_CACHE_RETENTION=long`, que também traz `prompt_cache_retention:"24h"`). Instruções em uma mensagem `role:"system"` (nunca `developer`), `content` string. Usuário: `content` string ou lista de `{type:"text"}`; `image_url` com `data:<mime>;base64,` só em modelos com visão (não ocorre pelo Thinker). Assistente: `content` string ou `null`, `tool_calls`, e o raciocínio anterior no campo em que chegou (`reasoning_content`, `reasoning` ou `reasoning_text`); `reasoning_details` e `reasoning_opaque` quando recebidos. Mensagens de sistema no meio da conversa são dobradas no prompt inicial | pi `packages/ai/src/api/openai-completions.ts:746-793,1110-1395`; nod `src/providers/pi/models.ts:526-530,1404-1411` | não verificado em produção |
| Cabeçalhos | `User-Agent: nod`; `Authorization: Bearer`; `X-Stainless-*` do SDK `openai` 7.59.0 com `X-Stainless-Retry-Count: 0` e `X-Stainless-Timeout: 1800` (`compatible`); sem cabeçalho de sessão, de atribuição ou de requisição. `OPENAI_CUSTOM_HEADERS` no ambiente do Nod acrescenta cabeçalhos estáticos | nod `src/providers/attribution.ts:3-24`, `models.ts:1405-1411,1443-1459`; pi `openai-completions.ts:672-716`, `utils/identity.ts:75-143`; oai `src/client.ts:658-668,2476-2495` | não verificado em produção |
| Resposta | Só lê stream. Guarda `id` do primeiro chunk e `model` quando difere do pedido (mostrado como modelo que respondeu). Usa só `choices[0]` | pi `openai-completions.ts:462-477` | não verificado em produção |
| Uso | Do chunk com `usage` (ou de `choices[0].usage`): `prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens` (ou `prompt_cache_hit_tokens`, ou `cached_tokens` no topo), `prompt_tokens_details.cache_write_tokens`, `completion_tokens_details.reasoning_tokens`. Entrada = `prompt_tokens` menos cache lido e escrito. Sem chunk de uso, tudo zero. `usage.cost` é ignorado fora do OpenRouter | pi `openai-completions.ts:472-483,1456-1503`; nod `src/providers/pi/usage.ts:68-90` | não verificado em produção |
| Stream | `data:`-only SSE pelo SDK. **Exige `finish_reason`** em algum chunk: sem ele, erro "Stream ended without finish_reason". Aceita `stop`, `end`, `length`, `tool_calls`, `function_call`; qualquer outro valor vira erro. Texto em `delta.content` (string; o Nod também aceita lista de partes `{type:"text"}` e a junta). Chunks que não são objeto são ignorados | pi `openai-completions.ts:462-623,1505-1529`; nod `models.ts:1216-1232,1417-1422` | não verificado em produção |
| Ferramentas | Definição `{type:"function", function:{name, description, parameters}}` sem `strict`. Chamadas em `delta.tool_calls[]` agrupadas por `index` (ou por `id` quando falta `index`); argumentos concatenados de `function.arguments`. Paralelas: vários `index` no mesmo turno, todas aceitas. Id: o do servidor, devolvido igual enquanto o `model` do pedido é o mesmo que gerou a mensagem; senão trocado por 9 hexadecimais (SHA-256). Resultado: uma mensagem `role:"tool"` por chamada, `tool_call_id` e `content` string (`(no tool output)` quando vazio; `(see attached image)` mais uma mensagem `user` com as imagens quando o modelo tem visão) | pi `openai-completions.ts:405-460,569-598,1273-1389,1419-1454`; nod `models.ts:1181-1214` | não verificado em produção |
| Raciocínio | Pedido: `reasoning_effort` = nível mapeado de `reasoning.supported_efforts` (`minimal` a `max`; `none` para desligar só se publicado). Resposta: primeiro campo não vazio entre `delta.reasoning_content`, `delta.reasoning`, `delta.reasoning_text`; `reasoning_details[]` e `reasoning_opaque` guardados e devolvidos sem alteração no turno seguinte | pi `openai-completions.ts:505-552,886-894,1231-1307`, `openai-completions-reasoning.ts:6`; nod `models.ts:253-262,498-503` | não verificado em produção |
| Erro | HTTP não 2xx: a mensagem do SDK (`<status> <mensagem>`) mais ` (HTTP <status>) [request phase: ...]`; classificação por texto (ver "Erros e retentativas"). Não lê `retry-after`: a espera é a do agente (4, 8, 16 s). `finish_reason:"error"` no stream é tratado como erro temporário | pi `openai-completions.ts:627-645`, `utils/retry.ts:7-170,315-320`; nod `models.ts:1589-1596`, `index.ts:856-860` | não verificado em produção |

#### `GET {url}/models` e `GET {url}/v1/models` (lista de modelos no formato OpenAI)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET`, `Authorization: Bearer` (se houver chave), `User-Agent: nod`, sem `x-stainless-*`, sem query; `redirect: 'error'`, 15 s | nod `models.ts:383-432`, `attribution.ts:10-24` | não verificado em produção |
| Resposta exigida | JSON `{data:[...]}`; qualquer outra forma (HTML, lista vazia de outro formato) conta como "invalid model list". De cada item lê `id` (1 a 200 caracteres), `context_length` ou `context_window` ou `max_model_len` (inteiro positivo), `reasoning.supported_efforts` (lista de strings). Itens sem `id` válido são descartados; campos inválidos são tratados como ausentes | nod `models.ts:420-447` | não verificado em produção |
| Erro | Status e `message`/`type`/`code`/`status`/`param` do corpo JSON (`error` objeto ou string, até 16 KiB) mostrados ao usuário | nod `src/providers/model-error.ts:34-90` | não verificado em produção |

#### Sondas de detecção de servidor local (só conexão `compatible`)

Seguem as APIs nativas de [Ollama](../local/local-ollama.md) e [LM Studio](../local/local-lmstudio.md); aqui só o que o Nod lê.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| `GET /api/version` | Vale como Ollama se devolver JSON `{version: string}` | nod `models.ts:458-462` | não verificado em produção |
| `GET /api/v1/models` | LM Studio: `{models:[{key, type, max_context_length?, loaded_instances:[{config:{context_length}}], capabilities:{vision, trained_for_tool_use?}}]}`. Para o modelo cuja `key` é igual ao `id` listado: descarta se `type` não é `llm`/`vlm` ou `trained_for_tool_use` é `false`; visão por `capabilities.vision` ou `type: vlm`; contexto da instância carregada ou `max_context_length`; **sem esforços** (ignora `reasoning.supported_efforts` da lista OpenAI) | nod `models.ts:299-322,472-475,481-503` | não verificado em produção |
| `GET /api/ps` | Só com Ollama: `{models:[{name?, model?, context_length}]}`; o contexto carregado limita o do modelo de mesmo nome | nod `models.ts:463-471,510-517` | não verificado em produção |
| `POST /api/show` | Só com Ollama, corpo `{model}`: lê `capabilities[]` (descarta o modelo se a lista existe e não tem `tools`; `vision` liga imagens), `model_info["*.context_length"]`, `parameters` (`num_ctx`), `thinking.values[]` (níveis de esforço; `true` vira `high`) | nod `models.ts:266-297,482-497,81-85` | não verificado em produção |

- Onde o Thinker lê e escreve este formato: entrada `packages/backend/src/routing/proxy/proxy.controller.ts:645-651` (`handleProxyRequest`, `:669`), lista em `:318-343` e `:353-430`.
- Capturas pedidas ao mantenedor (nenhuma ainda), todas com o Nod `0.10.10` real ligado a um Thinker de teste pela conexão OpenAI-compatible; como a captura não guarda cabeçalhos, anotar em `_captura.observacao` o `User-Agent` e a sessão que o Thinker registrou: (1) turno de chat com `auto`, stream, com duas chamadas de ferramenta paralelas e o turno seguinte com os dois resultados; (2) requisição de compactação (modelo de janela pequena para forçar); (3) uma requisição do curador de memória e a verificação `{"ok":true}` da escolha do modelo; (4) modelo com `reasoning.supported_efforts` publicado: pedido com `reasoning_effort` e o turno seguinte devolvendo `reasoning_content`; (5) Nod iniciado com `PI_CACHE_RETENTION=long` (conferir `prompt_cache_key` de 43 caracteres e `prompt_cache_retention`) e com `OPENAI_CUSTOM_HEADERS` (conferir o cabeçalho estático); (6) 429 do Thinker visto pelo Nod (cadência 4, 8, 16 s e o texto mostrado). Além das capturas: o log de acesso do Thinker durante "Connect" no Nod, para confirmar a sequência `/models`, `/v1/models`, `/api/version`, `/api/v1/models` e os status.

## Como o Thinker implementa hoje

Conferido no código em 2026-12-09 (`main`, `ee8669e6`, versão 0.50.7).

- **Plataforma:** `nod` em `AGENT_PLATFORMS`, `PLATFORM_API_SURFACES` (`chat_completions`), `PLATFORM_LABELS` (`Nod`), `PLATFORMS_BY_CATEGORY.personal` e `PLATFORM_ICONS` (`/icons/nod.svg`), em `packages/shared/src/agent-type.ts`; snippet em `PLATFORM_SETUP_SNIPPETS.nod` (`packages/shared/src/setup-snippets.ts`), copiado para o CLI em `packages/cli/src/provider-catalog.gen.ts`; tela `packages/frontend/src/components/NodSetup.tsx` (campos Server address e API key, bloco `.env`, avisos de Docker, redirecionamento, sessão única e só texto); seção "Nod" em `docs/usuario/conectar-harnesses.md`.
- **Entrada:** `POST /v1/chat/completions` (`packages/backend/src/routing/proxy/proxy.controller.ts:645-651`, `handleProxyRequest` em `:669`) sob `AgentKeyAuthGuard`, que aceita a chave em `Authorization: Bearer` (`packages/backend/src/otlp/guards/agent-key-auth.guard.ts:194-198`).
- **Sessão:** só por cabeçalho. `detectHarnessSession` (`packages/backend/src/routing/proxy/harness-session.ts:22-37,68-81`) lê `x-session-key`, os cabeçalhos próprios de cada harness, `session-id`, `session_id`, `conversation_id`, `x-session-id` e `x-session-affinity`; `x-client-request-id` só ao lado de `originator` (Codex). O Nod não manda nenhum, então `buildProxySessionScope` (`proxy-session-scope.ts:17-40`, chamado em `proxy.controller.ts:677`) usa `default`, sem `providerCacheKey` nem `momentumKey`. O corpo não é consultado para sessão: um `prompt_cache_key` do chamador não vira sessão (G1). Se o Nod passasse a mandar `session_id`/`x-session-affinity`, o Thinker já os leria.
- **Classificação do chamador** (`caller-classifier.ts:129`, `detectSdk`): `User-Agent` exatamente `nod` vira `sdk: nod`, sem versão (o Nod não a envia), mantendo `runtime`, `os` e `arch` dos `x-stainless-*`; vale para a inferência e para a descoberta de modelos. `appName`, `appUrl` e `categories` ficam vazios (o Nod não manda atribuição para hosts desconhecidos).
- **`GET /v1/models`** (`proxy.controller.ts:318-343`, entradas em `modelEntries`, `:353-430`): devolve `{object:'list', data:[...]}` com `auto` primeiro, depois os modelos virtuais e o catálogo. Cada entrada tem `id`, `object`, `created`, `owned_by`, `context_length` quando conhecido (`:389,412`) e, por `openRouterFields` (`model-list-facts.ts:246-268`), `max_output_tokens`, `top_provider`, `supported_parameters` e `reasoning.supported_efforts` quando conhecidos. Dos campos que o Nod lê, o Thinker fornece `id`, `context_length` e `reasoning.supported_efforts`; não fornece `context_window` nem `max_model_len` (desnecessários). Entrada sem `context_length` (por exemplo `auto` com alguma rota desconhecida) é assumida em 128000 pelo Nod. O Thinker conhece a entrada de imagem (`imageInput`, `model-list-facts.ts:135`) mas só a publica no formato Anthropic ou com `?capabilities=true`, e o Nod não a leria (G3).
- **Sondas de Ollama/LM Studio:** o Thinker não tem `/api/version`, `/api/ps`, `/api/show` nem `/api/v1/models` (as rotas `api/v1` são do painel; a versão fica em `GET /version`, `health/version.controller.ts:12-19`). Como `/api/` é prefixo fora do fallback da SPA, essas chamadas recebem o 404 JSON do NestJS (`common/filters/spa-fallback.filter.ts:8,26-34`), que o Nod ignora. Com endereço sem `/v1`, o primeiro `GET /models` recebe o `index.html` da SPA com 200 (`spa-fallback.filter.ts:37-39`); o Nod o conta como lista inválida e segue para `/v1/models`. Leitura de código; não sondado.
- **Parâmetros:** `fitParamsToRoute` (`packages/backend/src/routing/proxy/param-fit.ts:27-41`) limita `max_tokens` ao máximo da rota e ajusta ou remove `reasoning_effort` conforme o catálogo da rota; rotas sem catálogo (local, custom) recebem o `max_tokens: 32768` do Nod como veio.
- **`prompt_cache_key`:** o do chamador é mantido no corpo (`provider-client.ts:325-333`); sem ele e com sessão explícita o Thinker gera o seu. Com o Nod, nenhuma das duas condições ocorre. O tratamento de `prompt_cache_retention` do chamador em rotas Chat Completions que não são OpenAI não foi conferido (não confirmado).
- **Raciocínio devolvido:** os campos `reasoning_content`/`reasoning` em mensagens `assistant` do chamador são tratados em `reasoning-format.ts` e `reasoning-content-cache.ts` (não auditado em detalhe para o Nod).

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/cli/src/provider-catalog.gen.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/frontend/src/components/NodSetup.tsx`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/proxy-session-scope.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/backend/src/routing/proxy/model-list-facts.ts`
- `packages/backend/src/routing/proxy/param-fit.ts`
- `packages/backend/src/routing/proxy/provider-client.ts`
- `packages/backend/src/health/version.controller.ts`
- `packages/backend/src/common/filters/spa-fallback.filter.ts`
- `packages/backend/src/otlp/guards/agent-key-auth.guard.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | O Nod não manda nada que identifique thread, turno, tipo de requisição ou canal a um endpoint `compatible` (`sendSessionAffinityHeaders` desligado, sem `prompt_cache_key`). O Thinker só detecta sessão por cabeçalho (`harness-session.ts:22-37`), então chat, tarefas, agendamentos, subagentes, compactação e curador de todas as threads caem em `default`: sem agrupamento, sem momentum, sem chave de cache por conversa. Opções: (a) aceitar `prompt_cache_key` do corpo como último recurso de sessão e documentar `PI_CACHE_RETENTION=long` no Nod (efeitos: `prompt_cache_retention:"24h"` no corpo, chave nova a cada reinício do Nod, só nas requisições do agente); (b) documentar `OPENAI_CUSTOM_HEADERS` para um `x-session-key` fixo, que ao menos separa o Nod de outros chamadores da mesma chave; (c) pedir ao projeto Nod `sendSessionAffinityHeaders: true` em `compatible`/`bifrost`, que o Thinker já leria (`session_id`, `x-session-affinity`). | backend-dev | [#673](https://github.com/patrickbrandao/thinker/issues/673) | aberta |
| G2 | degradação | Sem plataforma `nod`, snippet nem seção de guia. Conteúdo: id `nod`, nome `Nod`, categoria `personal`, superfície `chat_completions`, ícone; passos da interface (Settings → Models → OpenAI-compatible, endereço com `/v1`, chave `thk_`) e bloco `.env` (`LLM_PROVIDER=compatible`, `OPENAI_COMPATIBLE_BASE_URL`, `OPENAI_COMPATIBLE_API_KEY`, `LLM_MODEL=auto`); avisos sobre redirecionamento recusado, Docker, modelos só texto e sem preço, sessão única e recarga da lista. | frontend-dev | [#674](https://github.com/patrickbrandao/thinker/issues/674) | resolvida (plataforma `nod`, snippet, NodSetup e guia) |
| G3 | degradação | Pelo Thinker todo modelo fica **só texto** no Nod: a visão em `compatible` só é ligada por detalhes de Ollama (`POST /api/show`) ou LM Studio (`GET /api/v1/models`), e nenhum campo de `/v1/models` é lido para isso. Capturas de tela do navegador e imagens do usuário não chegam ao modelo. O Thinker responde 404 às sondas. Opções: responder às sondas só para `User-Agent: nod` (formato LM Studio dá visão e contexto mas zera os esforços; formato Ollama dá visão, contexto e esforços, com três rotas); ou documentar a conexão `bifrost` (G5). Responder a qualquer chamador faria outros clientes tratarem o Thinker como Ollama. | backend-dev | [#675](https://github.com/patrickbrandao/thinker/issues/675) | resolvida (2026-12-13, v0.58.0 a v0.60.0) |
| G4 | oportunidade | `classifyCaller` não reconhece `User-Agent: nod`; a inferência é registrada como `stainless-js 7.59.0` e a descoberta como `unknown`. Regra sugerida: UA exatamente `nod` vira `sdk: nod` (sem versão; o Nod não a envia), mantendo `runtime`/`os`/`arch` dos `x-stainless-*`. Serve também de gancho para qualquer tratamento específico (G3). | backend-dev | — | resolvida (UA `nod` vira `sdk: nod`) |
| G5 | oportunidade | Ligar o Thinker ao Nod pela conexão **Bifrost** em vez da OpenAI-compatible: o Nod passa a ler preço e visão de `https://getbifrost.ai/datasheet` pelo id do modelo (aceita `provedor/modelo` e nomes sem provedor), usa os tempos de espera de provedor hospedado (90 s e 10 minutos em vez de 30 minutos) e não faz as sondas locais. `auto` e os virtuais não estão na planilha, então continuam só texto e sem preço. Não verificado ao vivo; vale como dica no guia (G2). | frontend-dev | — | aberta |

## Histórico

- 2026-12-08: esqueleto criado, sem pesquisa.
- 2026-12-08: primeira revisão completa contra a tag `nod-v0.10.10` (commit `6efef38`), com o Pi lido na `v1.7.0` fixada (commit `fb0fe82`) e os cabeçalhos do SDK `openai` na `v7.59.0`. Conferido que a conexão `compatible` manda `User-Agent: nod` sem versão e nenhum identificador de sessão, tipo de requisição ou canal; registradas as variáveis `OPENAI_CUSTOM_HEADERS` e `PI_CACHE_RETENTION` como caminhos indiretos. Descoberta de modelos e sondas de Ollama/LM Studio documentadas; `### Formato na rede` preenchido, todo `não verificado em produção`. G1 ([#673](https://github.com/patrickbrandao/thinker/issues/673)), G2 ([#674](https://github.com/patrickbrandao/thinker/issues/674)) e G3 ([#675](https://github.com/patrickbrandao/thinker/issues/675)) abertas; G4 e G5 como oportunidade, sem issue.
- 2026-12-09: o Principal cadastrou a plataforma `nod` (snippet, tela de setup, guia) e o reconhecimento do `User-Agent: nod`; G2 e G4 resolvidas. Sem nova pesquisa nas fontes.
- 2026-12-09: revisão periódica com corte em 2026-12-08. Sem tag nova (`nod-v0.10.10` segue a última); `main` avançou 17 commits até `8d69e2d` (desktop 0.10.11 no CHANGELOG). Pi continua 1.7.0; nada muda o fio da conexão `compatible`. Registrados o plano Claude via Claude Code local (não passa pelo gateway) e o fim do reenfileiramento de turnos com falha `unknown` (`6ee926d`), com a tabela de tipos de falha do Nod. Referências de linha do Thinker atualizadas para `ee8669e6`. Nenhuma lacuna nova; G1 e G3 seguem abertas.
