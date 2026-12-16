# Especificação: janela de sessão ao vivo

> Status: **implementada** (as três entregas). Decisões tomadas na implementação: [backend](#implementação-do-backend) e [frontend](#implementação-do-frontend). Referência viva para evoluir a janela: o laboratório em `/lab/live-session` (só em desenvolvimento, ver [Laboratório](#laboratório)).

## Objetivo

Uma janela flutuante que reconstrói uma sessão de harness como o chat original entre o agente e o provedor, atualizada em tempo real: o stream do provedor aparece token a token, com o raciocínio (thinking), as chamadas de ferramenta, os resultados, as tentativas com falha e o fallback. A mesma janela serve para acompanhar uma sessão em andamento e para rever (replay) uma sessão já terminada.

Hoje o Thinker já mostra a sessão depois que cada requisição termina (`/sessions/:id` e `/messages?session=<id>`, com as gravações das tentativas). O que falta é o "durante": ver o que o modelo está escrevendo e pensando enquanto o harness espera.

## Escopo

**Dentro:**

- Endpoint SSE por sessão, com snapshot ao entrar, retomada por `Last-Event-ID` e heartbeat.
- Captura no proxy, sem custo para o hot path, das tentativas em andamento, normalizadas num modelo de blocos neutro (`thinking`, `text`, `tool_use`).
- Reconstrução da conversa a partir das requisições do harness (mensagens novas de cada requisição em relação à anterior).
- Janela flutuante no dashboard com as abas **Chat**, **Details** e **Inspector**, modo curto, várias janelas abertas e barra de replay.
- Replay de sessões terminadas a partir do que já é gravado (`requests`, `requests.timeline`, gravações das tentativas).

**Fora (por enquanto):**

- Interagir com a sessão (mandar mensagem, cancelar a requisição do harness). A janela só observa.
- Várias instâncias do backend: o hub é em memória, como o `IngestEventBusService` (o Thinker roda em uma instância). Ver [Questões em aberto](#questões-em-aberto).
- Notificações fora do dashboard (gatilhos já cobrem isso).

## Laboratório

O laboratório é uma tela de desenvolvimento, **não faz parte do produto**:

- Código em `packages/frontend/src/pages/lab/`. A rota `/lab/live-session` só existe com `import.meta.env.DEV` (servidor do Vite); o `vite build` não inclui a rota nem o chunk. O `check-i18n` ignora a pasta.
- Roda sem backend e sem login: `npx vite` em `packages/frontend` (ou a configuração `lab-frontend`, porta 3020, no `.claude/launch.json` local) e abrir `http://localhost:3020/lab/live-session`.
- `live-session-sim.ts`: cenários (Claude Code com thinking, ciclo de ferramentas e 429 com fallback; Codex com resumo de raciocínio e chamadas paralelas; Hermes com vários prompts, thinking longo e cancelamento; OpenClaw com stream cortado e sem rota restante), o servidor simulado (buffer de replay, snapshot) e o **redutor** do cliente (`applyEvent`).
- `live-session-feed.ts`: o cliente do feed (Last-Event-ID, reconexão, um render por frame).
- `LiveSessionViews.tsx` e `LiveSessionWindow.tsx`: as views e a janela. `LiveSessionLab.tsx`: a página com os controles e o log do fio.

Ao implementar, o protocolo e o redutor do laboratório são o ponto de partida; mudanças de comportamento da janela devem ser provadas primeiro no laboratório. Quando o produto divergir do laboratório, atualize o laboratório ou registre a diferença em [Diferenças entre o laboratório e esta especificação](#diferenças-entre-o-laboratório-e-esta-especificação).

### Laboratório de Agentes ao vivo

Segundo laboratório, também só em desenvolvimento: `/lab/live-agents` (por exemplo `http://localhost:3020/lab/live-agents`, sem backend e sem login). Serve para **customizar a página Agentes ao vivo** (`/sessions/live`) com dados simulados e só depois portar as decisões para a página oficial.

- `live-agents-sim.ts`: o backend falso no navegador. Uma frota de agentes simulados (nomes e modelos sorteados) abre sessões sem parar, cada uma tocando um cenário de `live-session-sim.ts` pelo `SimServer`, e reemite os eventos no formato oficial (`LiveEvent` de `thinker-shared`, com `upstream` convertido para `anthropic_messages`, `openai_responses`, `openai_chat_completions`). Expõe um `fetch` falso (`GET /api/v1/sessions?running=true`, `/api/v1/agents`, `/api/v1/sessions/:id/events` e a sonda da URL ao vivo, que responde 404 ou 429) e uma classe `EventSource` falsa para `/api/v1/sessions/:id/live` (snapshot primeiro, depois os eventos; com `lastEventId` reenvia só o que faltou; acima de 20 conexões recusa, como o limite por organização). Os dois são injetados no `LiveSessionFeed` oficial, então a janela e as views rodam sem modificação.
- `LiveAgentsWall.tsx`: **cópia editável** da página oficial (`src/pages/LiveAgents.tsx`), com o mesmo `reconcileWall` e os tempos e o layout como parâmetros. Recebe os dados por injeção: nunca chama a API real, nem usa `thinker.liveWindows` ou o gerenciador de janelas do shell. É aqui que layout e comportamento mudam.
- **Janelas em cascata** (no lugar da grade): cada sessão é uma janela flutuante posicionada em absoluto, sobreposta e deslocada +28 px em x e y da anterior. A cascata começa **abaixo de uma faixa livre no topo com a altura de uma janela**, para o usuário arrastar para lá a janela que quer acompanhar. Quando a próxima janela sairia da tela, a cascata volta ao topo deslocada meia janela para a direita (e, quando as colunas enchem a largura, volta à esquerda meio passo abaixo). Clicar ou arrastar traz a janela para a frente; o arraste é pelo cabeçalho e a janela movida guarda a posição. Uma janela fechada libera o seu lugar na cascata. Fixar continua funcionando. Tamanho inicial = "Window width" e "Window height" do painel.
- **Redimensionar:** toda janela (os dois temas) muda de tamanho pela borda direita, pela borda de baixo e pelo puxador visível no canto inferior direito (eventos de ponteiro). Mínimo 300×220, máximo a largura do mural e a altura da janela do navegador. Cada janela guarda o próprio tamanho (como guarda a posição movida); as novas usam o tamanho do painel. Redimensionar traz a janela para a frente e pausa o fechamento automático, como arrastar; o conteúdo acompanha (o poço do chat cresce). Lógica pura em `live-agents-hex.ts` (`clampSize`, `resizeFrom`, `windowSize`).
- **Abrir em nova aba** (no lugar de maximizar, que saiu do laboratório junto com o Esc para restaurar; no tema Thinker os botões de maximizar e de vista curta do componente oficial são escondidos por CSS e o duplo clique é ignorado): o botão "Open in a new tab" chama `window.open('/lab/live-agents/watch/<id>', '_blank')`. **A janela do mural continua onde estava** (decisão: fechar sozinha confundiria com o fechamento automático; ela segue com as regras normais). A página `/lab/live-agents/watch/:sessionId` (só em desenvolvimento, como o laboratório; `LiveAgentsWatch.tsx`) mostra a sessão na aba inteira com o mesmo conteúdo de janela, no tema escolhido no laboratório (lido de `thinker.lab.liveAgents.settings` e atualizado quando muda na aba do laboratório), título da aba = título da sessão, sem fechamento automático, com Chat, Details e Inspector acompanhando ao vivo. Quando a sessão termina a página fica aberta com o aviso "Session ended" (e fecha o stream para liberar a conexão). Fechar tenta fechar a aba.
- **Dados entre abas** (`live-agents-bridge.ts`): as sessões simuladas só existem na memória da aba do laboratório, então ela roda um `BridgeHost` sobre a `Fleet` num `BroadcastChannel` `thinker.lab.liveAgents`, e a página de acompanhamento usa um `BridgeClient` com `EventSource` e `fetch` falsos que passam pelo canal, para o `LiveSessionFeed` oficial funcionar sem mudança. O cliente manda um ping por segundo (com a sessão que quer); o host responde dizendo se tem a sessão. Abrir um stream (com `lastEventId` opcional) recebe `opened`, o snapshot (ou só os eventos perdidos) e os eventos um a um; `fail` quando a frota recusa ou esquece a sessão; `ended` quando ela termina. O `fetch` (sonda da URL ao vivo e histórico do replay) é pedido e resposta. Sem resposta do host em 2 s no início, 3 s de silêncio depois, ou `bye` do host (aba fechada ou recarregada), a página mostra "The simulation runs in the lab tab — keep it open" com Retry e um link para o laboratório; o próprio `LiveSessionFeed` tenta de novo a cada 3 s e, quando o mesmo host volta, retoma com `lastEventId`. Um laboratório recarregado é uma simulação nova: a sessão some e a página diz que ela não está mais na simulação. Várias abas de acompanhamento funcionam ao mesmo tempo (cada stream conta no limite de 20 conexões da frota); com várias abas de laboratório abertas, o cliente escolhe a que tem a sessão. O host derruba os streams de uma aba que parou de pingar há 10 s. Um host que disse `bye` nunca é usado de novo pelo cliente, e o host para de responder no `pagehide` (uma página saindo ainda pode receber mensagens; sem isso a página de acompanhamento voltava a ela e ficava parada em "Streaming"); se o navegador restaurar a página do cache de voltar/avançar, o host assume um id novo. Limite: o navegador reduz os timers de abas escondidas, então a simulação anda aos solavancos com a aba do laboratório em segundo plano; para acompanhar fluido, deixe as duas abas visíveis (por exemplo em janelas lado a lado). Testes em `tests/pages/lab/live-agents-bridge.test.ts` (com um dublê de `BroadcastChannel`).
- **Tema "anoma-ly-hex"** (padrão do laboratório; "Thinker" mostra a janela atual do produto dentro da mesma cascata): tokens traduzidos da referência hex-ui em `live-agents-hex.css`, escopados em `.lab-hex` (claro) e `.dark .lab-hex` (escuro, seguindo o tema do painel). Dentro do mural os tokens do painel (`--bg-elev`, `--surface-*`, `--text-*`, `--border`) são remapeados para a paleta hex, então as views Chat, Details e Inspector compartilhadas assumem o tema sem mudança. A fonte continua a do painel (DM Sans); a Inter da referência não foi copiada. A janela (`HexLiveWindow.tsx`) segue o cartão OpenCode: superfície com raio 16, aro de 1 px e sombra; cabeçalho com o ícone da plataforma do harness (ou um glifo neutro), título da sessão e subtítulo mono `harness · id da sessão`, depois as abas Chat, Details e Inspector em ícones (decisão: saíram da linha do chip, que deixou de existir, e ficam no canto superior direito do cabeçalho, separadas por um traço fino dos botões), e fixar, abrir em nova aba e fechar; o corpo é a view ao vivo dentro do "poço"; o **rodapé** tem à **esquerda** o estado ao vivo (Transmitindo, Executando ferramentas, Turno concluído, Tentando de novo…) com a contagem de requisições e chamadas de ferramenta, a grade 2×2 e o "closes in Ns", **sem fundo nem pílula** (só texto e glifo em cinza; o verde a cada evento fica só na cor do texto e do glifo; erro em vermelho), e à **direita** o provedor / modelo e o esforço, cada um com a setinha (decisão: o esforço fica; com a janela estreita o modelo encolhe com reticências antes do estado). Sem área de texto nem botão de enviar. O aro brilha verde por um instante quando um turno termina. Sem barra de replay neste tema. **Sem vista curta (compacta)** nos dois temas: o botão, o modo e o controle "Compact windows" saíram; configurações salvas com a chave antiga `layout.compact` carregam normalmente (a chave é ignorada). No tema Thinker a janela é o componente oficial: só a vista curta (e o maximizar) somem; o estado continua no lugar original, porque mover o rodapé pede mudar o `LiveSessionWindow` do produto.
- **Rodapé:** modelo = provedor / modelo da última tentativa que respondeu (depois de fallback), por exemplo "OpenAI / gpt-5.5-mini", com reticências quando longo (o nome do provedor perde o sufixo de modo de acesso, como "(subscription)"). Esforço lido do corpo da requisição dessa tentativa (só existe com gravação ligada): `reasoning_effort` (OpenAI Chat), `reasoning.effort` (Responses), `output_config.effort` ou `thinking.budget_tokens` da Anthropic (menos de 4096 = Low, menos de 16000 = Medium, acima = High; `disabled` = Off) e `thinkingConfig` do Gemini; "—" quando não se sabe.
- **Fechamento automático:** decidido pelo **último item** da conversa da sessão. Resposta do assistente (turno concluído sem chamada de ferramenta pendente, ou sessão cancelada ou que falhou sem rota) fecha a janela em **10 s**; chamada de ferramenta (o assistente pediu uma ferramenta ou o resultado aguarda a próxima requisição do harness) em **60 s**; enquanto o provedor responde não há contagem. Qualquer evento novo reinicia o tempo. Janelas fixadas nunca fecham sozinhas; passar o mouse, arrastar ou redimensionar pausa a contagem. Uma linha fina na base da janela encolhe até zero e o rodapé mostra "closes in Ns". A mesma regra vale quando a sessão sai do conjunto em execução (substitui a carência de 60 s do mural; se o último item não é uma resposta, usa o tempo de ferramenta). Uma sessão fechada sozinha só volta se tiver atividade nova (`last_at` mudou ou `in_flight > 0`); fechar abre na hora a próxima sessão que esperava pelo limite de conexões. Lógica pura em `live-agents-hex.ts` (`cascadePosition`, `AutoCloser`, `lastItemKind`, `effortOf`, `finalAttempt`), testada em `tests/pages/lab/live-agents-hex.test.ts`.
- `LiveAgentsLab.tsx`: a página com o painel de controle (janela flutuante arrastável e recolhível, com o filtro de harness e a troca de tema claro/escuro):
  - **Simulação:** número de agentes (1 a 40), intervalo entre sessões de cada agente, turnos (requisições) por sessão (0 toca o cenário como está), velocidade, janela "em execução" depois do fim da sessão (a API usa 5 min), pausar, retomar, reiniciar e abrir uma sessão na hora.
  - **Falhas:** % de requisições com 429 seguido de fallback e % com stream cortado no meio (502) seguido de fallback.
  - **Limite de conexões:** HTTP/1.1 (3), HTTP/2 (16), personalizado (N) ou sem limite.
  - **Contadores ao vivo:** em execução, quadros ao vivo, aguardando, quadros encerrados, sessões encerradas e conexões SSE abertas.
  - **Layout:** tema (Thinker ou anoma-ly-hex), largura e altura da janela, aba padrão (Chat, Detalhes, Inspetor), barra de replay visível ou não (só no tema Thinker).
  - **Fechamento automático:** "Close after assistant (s)" (10) e "Close after tool call (s)" (60).
  - **Tempos do mural:** intervalo de polling, estabilização (settle) e proteção de interação.
  - **Decisões:** notas livres e o botão "Copy current settings as JSON".
  - Os controles (inclusive tema e fechamento automático) ficam no `localStorage` em `thinker.lab.liveAgents.settings`, entram no JSON copiado, e as notas em `thinker.lab.liveAgents.notes`; "Restore defaults" volta aos padrões do laboratório.

**Regra de portabilidade:** o laboratório não muda o produto. Uma decisão tomada nele (anotada em Decisões, com o JSON das configurações) é portada **à mão** para `src/pages/LiveAgents.tsx`, com os testes em `tests/pages/LiveAgents.test.tsx` atualizados. Altura do quadro e barra de replay são sobrepostas por CSS no laboratório; no produto viram propriedades do `LiveSessionWindow`.

**Mural de produção (`/live-agents`, `pages/LiveAgents.tsx`):** porta o layout em cascata com faixa de chips no topo (incluindo vínculo com subagentes), o orçamento de conexões (3 em HTTP/1.1, 16 em HTTP/2, `autoShow` opcional), o visual hex (`HexLiveWindow`) e o fechamento automático configurável (`closeAfterAnswerSec: 10`, `closeAfterToolSec: 60`, pausa no hover e desativação ao fixar, exceção registrada na ADR 0015). O estado do mural é isolado da lista de janelas flutuantes do shell e reinicia caso a organização ativa mude.

## Experiência

### Onde abre

- **Sessões** (`/sessions`): botão "Watch live" na linha das sessões ativas (atividade nos últimos 5 minutos, a regra que já existe) e um ponto vermelho pulsando enquanto há requisição em andamento.
- **Detalhe da sessão** (`/sessions/:id`): botão "Watch live" (ativa) ou "Replay" (terminada), que abre a mesma janela.
- **Requisições**: no detalhe de uma requisição com sessão, "Open session" abre a janela já posicionada naquela requisição.

### Janela

- Flutuante, sobre qualquer página do dashboard; continua aberta ao navegar (o gerenciador de janelas fica no shell, não na página).
- Arrastar pelo título e redimensionar pelo canto.
- Botões no título, da esquerda para a direita: **minimizar** e **fechar** (modo curto e maximizar foram removidos). A tecla `Esc` fecha a janela ao vivo no topo da pilha quando não há modal, menu ou `FloatingWindow` acima dela.
- **Várias janelas**: até 4 abertas ao mesmo tempo (uma por sessão; abrir de novo a mesma sessão traz a janela para a frente). Abrem em cascata; clicar numa janela a traz para a frente. Posição, tamanho, modo e aba de cada sessão ficam no `localStorage` por organização (`thinker.liveWindows.<orgId>`), e as janelas abertas voltam depois de recarregar a página.
- Indicador no título: vermelho pulsando enquanto o provedor está respondendo, verde quando parado, amarelo quando a conexão caiu, roxo durante o replay.
- Status da sessão (chip): `Waiting for provider`, `Streaming`, `Retrying`, `Harness running tools`, `Turn finished`, `Cancelled`, `Failed`, `Waiting for request`.
- Rolagem: acompanha o fim enquanto o usuário está no fim; se ele rolar para cima, para de seguir e mostra "Follow live" / "Jump to latest".
- Conexão caída: faixa "Connection lost. Reconnecting…" no topo; ao voltar, os eventos perdidos chegam e a faixa some.

### Aba Chat

O que a pessoa que usa o harness viu, como numa tela de chat:

- Prompts do usuário em bolhas à direita; respostas do assistente em markdown à esquerda, renderizadas enquanto chegam (um bloco de código aberto já aparece como código).
- System prompt e resultados de ferramenta não aparecem como mensagens.
- Thinking: uma linha discreta, "Thinking…" enquanto chega (com as últimas linhas visíveis) e "Thought for 3.2s" depois; abre com um clique.
- Ferramentas: etiqueta "Using Grep listModels" / "Used Grep …"; o clique mostra o resultado.
- Tentativas que falharam ficam invisíveis: se o stream de uma tentativa foi cortado e o fallback respondeu, a resposta parcial some e entra a do fallback; durante o retry aparecem os três pontos de "digitando".
- Cancelamento pelo harness: "Interrupted." abaixo do texto parcial.
- Falha sem rota restante: mensagem de erro amigável com o status.
- Todas as tentativas entre dois prompts do usuário formam um único turno do assistente (o ciclo de ferramentas inteiro).

### Aba Details

A visão do operador do gateway:

- System prompt recolhido; cada tentativa como um bloco com modelo, provedor, rota (tier, modelo virtual, fallback) e o número da tentativa.
- Thinking em bloco próprio, com cronômetro; recolhe ao terminar (opção do usuário).
- Chamadas de ferramenta com os argumentos em JSON chegando ao vivo e o resultado dentro do mesmo cartão (ligado pelo id da chamada); "running in harness…" enquanto o resultado não vem.
- Falha antes do stream: cartão vermelho com status, mensagem e "trying the next route" ou "no route left".
- Stream cortado: o texto parcial fica, com o aviso "Stream interrupted".
- Cancelamento: "Cancelled by the harness (client closed the connection) after 2.2s".
- Linha do tempo por tentativa: espera até o primeiro token, thinking, texto e argumentos de ferramenta em cores próprias, com as durações; abaixo, `stop_reason`, tokens (entrada, cache, saída, raciocínio) e custo.
- Totais da sessão na barra: requisições, tokens, custo, modelo atual. Opções "Thinking" e "Metrics" ligam e desligam o que aparece.

### Aba Inspector

O que passou no fio com o provedor, por tentativa:

- **Request to provider**: método, endpoint, cabeçalhos (credenciais mascaradas) e o corpo **depois** do roteamento e da tradução (o protocolo pode ser diferente do que o harness falou: um Claude Code roteado para o OpenRouter aparece em `chat/completions`).
- **Response from provider**: status, cabeçalhos e o stream nativo do provedor, chegando ao vivo; erro HTTP como JSON; stream cortado ou cancelado com a marca do motivo.
- Depende da gravação do harness estar ligada (a mesma de hoje). Com a gravação desligada, a aba mostra "Recording is off for this harness" e as outras abas continuam funcionando com os eventos normalizados.

### Barra de replay

No rodapé da janela, em todas as abas:

- Um controle deslizante sobre os eventos da sessão, com marcas para prompts (azul), requisições (verde) e falhas (vermelho).
- Arrastar mostra a sessão naquele instante (cronômetros congelados no tempo do evento); ▶ reproduz a partir dali, no ritmo original (pausas longas limitadas a 0,8 s); "LIVE" / "4.7s → live" volta ao vivo.
- Numa sessão terminada a barra é o único modo, começando do início.

## Transporte: SSE

**Server-Sent Events**, não WebSocket. O fluxo é de mão única (servidor → janela); o NestJS já tem `@Sse` e o dashboard já usa `EventSource` em `/api/v1/events`; a reconexão com `Last-Event-ID` vem pronta no navegador; atravessa proxies HTTP sem configuração especial.

### Endpoint

`GET /api/v1/sessions/:id/live`

- Autenticação e escopo como `GET /api/v1/sessions/:id`: sessão de cookie do dashboard, organização ativa, a sessão tem que pertencer a um harness da organização. Quem não pode ver as requisições da sessão recebe 404.
- `@SkipThrottle()`, como `/api/v1/events`.
- Cabeçalhos da resposta: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`. O `compression-filter` não comprime esta rota.
- Primeira linha `retry: 3000`. Heartbeat: comentário `: hb` a cada 15 s.
- Sem `Last-Event-ID`: o primeiro evento é `snapshot`. Com `Last-Event-ID` ainda no buffer: só os eventos depois dele. Com um id que saiu do buffer: `snapshot`.
- Limite de 20 conexões ao vivo por organização (a 21ª recebe 429 com mensagem clara). Cliente lento: se o buffer de saída de uma conexão passar de 1 MB, o servidor fecha a conexão e o navegador reconecta com `Last-Event-ID`.
- **HTTP/1.1 e múltiplas abas**: em HTTP/1.1 (navegadores limitam a 6 conexões por host entre todas as abas), o `LiveSessionWindowsProvider` limita a restauração automática a no máximo 2 janelas ao vivo somadas entre abas (coordenadas via `localStorage`), restaura janelas minimizadas ou já conectadas em outra aba em modo pausado (botão *Retomar*), e o mural embutido desconta o SSE do shell e as janelas flutuantes do orçamento. Em produção, recomenda-se terminar TLS com HTTP/2 no proxy reverso.

### Histórico (replay)

`GET /api/v1/sessions/:id/events?after=<id>&until=<id>&limit=<n>&snapshot=<id>`

- JSON `{ session, events: WireEvent[], next_after: number | null, snapshot: string }`, mesmo escopo do endpoint ao vivo, sujeito ao `ThrottlerGuard` padrão (somente `/live` e `/glance` usam `@SkipThrottle()`).
- A primeira página retorna um token `snapshot` (cache em memória por 5 min, teto de 32 snapshots, isolado por organização/sessão/nível de cabeçalhos) que o cliente reenvia nas páginas seguintes para evitar ressíntese enquanto a sessão segue ativa; os corpos (`withBodies`) são carregados em sequência e interrompidos assim que o orçamento de 8 MB da página se esgota.
- Do buffer em memória quando a sessão está nele; senão, sintetizado a partir de `requests` (mais `requests.timeline`) e das gravações das tentativas, com o mesmo normalizador do ao vivo (ver [Replay de sessões terminadas](#replay-de-sessões-terminadas)).

### Formato do evento

```
id: 42
event: block.delta
data: {"ts":1794754201259,"requestId":"…","attemptId":"…","index":1,"delta":"I'll find"}
```

- `id`: inteiro crescente **por sessão**, sem buracos. É o `Last-Event-ID`.
- `event`: o tipo (tabela abaixo).
- `data`: JSON com `ts` (relógio do servidor, epoch ms, UTC) mais os campos do tipo.

## Protocolo de eventos

| Evento | Quando | Campos |
| --- | --- | --- |
| `snapshot` | Ao entrar sem `Last-Event-ID` (ou com um id expirado) | `session` (id, título, harness, agente, modelo pedido, protocolo), `state` (o estado do redutor até o `id` do evento) |
| `message.appended` | Mensagem nova na conversa, descoberta no corpo de uma requisição do harness | `seq`, `role` (`system`, `user`, `tool`), `text`, e para `tool`: `toolCallId`, `name`, `isError` |
| `conversation.reset` | O harness reescreveu o histórico (compactação, edição, rewind) | `messages`: a conversa inteira normalizada |
| `request.started` | Uma tentativa vai ao provedor | `requestId`, `attemptId`, `attempt` (1, 2…), `model`, `provider`, `route`, `upstream` (protocolo falado com o provedor), `endpoint`; `headers` e `body` só para quem tem acesso às gravações e com a gravação ligada |
| `block.started` | Começa um bloco da resposta | `attemptId`, `index`, `type` (`thinking`, `text`, `tool_use`), e para `tool_use`: `name`, `toolCallId` |
| `block.delta` | Pedaço de um bloco | `attemptId`, `index`, `delta` (texto; em `tool_use`, um pedaço do JSON dos argumentos) |
| `block.stopped` | Fim de um bloco | `attemptId`, `index` |
| `request.completed` | A tentativa terminou bem | `attemptId`, `stopReason`, `usage` (`input`, `output`, `cacheRead`, `cacheWrite`, `reasoning`), `costUsd`, `ttftMs`, `latencyMs` |
| `request.failed` | A tentativa falhou | `attemptId`, `status`, `message`, `errorClass`, `interrupted` (o stream já tinha começado), `next` (`fallback` ou `give_up`) |
| `request.cancelled` | O harness fechou a conexão | `attemptId`, `reason` (`client_closed`), `latencyMs`, `usage` parcial quando houver |

Regras:

- A ordem dos eventos de uma tentativa é sempre `request.started` → (`block.started` → `block.delta`* → `block.stopped`?)* → um entre `request.completed`, `request.failed` e `request.cancelled`. Num stream cortado ou cancelado o último bloco fica sem `block.stopped`.
- Requisições concorrentes na mesma sessão (subagentes, ferramentas em paralelo) intercalam eventos; cada evento carrega o seu `attemptId`.
- `block.delta` é agregado no servidor em janelas de 50 ms por bloco (um delta por janela), para não mandar centenas de eventos por segundo. O texto final é idêntico.
- Assinaturas de thinking (`signature`), `encrypted_content` e `redacted_thinking` não vão para a janela. Thinking só criptografado vira um bloco `thinking` com `text` vazio e `redacted: true` ("Reasoning is encrypted by the provider").
- Imagens base64 nas mensagens viram um marcador, como já fazem as gravações.
- O redutor do cliente (`applyEvent` no laboratório) é a definição do estado. Ele vai para `packages/shared`, porque o backend usa o mesmo redutor para montar o `snapshot`.

## Backend

### Hub de sessões ao vivo

`LiveSessionHubService` (novo módulo `live-session/`), em memória:

- Uma entrada por sessão com atividade: o buffer de eventos (no máximo 5000 eventos ou 4 MB, descartando os mais antigos), o próximo `id`, o estado do redutor (para o `snapshot`) e os assinantes.
- A entrada é criada na primeira requisição da sessão e descartada 10 minutos depois da última atividade se não houver assinante.
- O hub só guarda eventos de sessões detectadas (`detectHarnessSession`); requisições sem sessão não geram nada.
- Custo de memória limitado: com o hub cheio, as sessões sem assinante são as primeiras a sair.

### Captura no proxy

O ponto de captura é onde o stream do provedor já é lido e interpretado: `pipeStream` / `pipePassthrough` em `routing/proxy/stream-writer.ts`, ao lado do `StreamProtocolObserver` e da captura de gravação (`attempt-recording-capture.ts`).

- Um `LiveAttemptTap` por tentativa recebe cada evento SSE já parseado do provedor e o normaliza para eventos de bloco. O tap **nunca** lança exceção para o proxy, não aguarda nada (sem `await` no caminho do chunk) e não atrasa o repasse ao harness; em erro, ele se desliga e registra um aviso.
- Respostas sem stream (JSON) geram os mesmos eventos de uma vez quando a resposta chega.
- Início e fim da tentativa vêm dos pontos que já alimentam `requests.timeline` (`provider_request`, `first_chunk`, `provider_error`, `response_completed`) e da lógica de uso parcial em cancelamentos (`attachPartialUsage`).
- Normalização por formato de fio (confirmar cada linha no `### Formato na rede` do dossiê da entidade em `docs/externos/` antes de implementar):

| Formato | thinking | text | tool_use |
| --- | --- | --- | --- |
| Anthropic Messages | `content_block_start` `thinking` + `thinking_delta` | `text` + `text_delta` | `tool_use` + `input_json_delta` |
| OpenAI Responses | `response.reasoning_summary_text.delta` (só o resumo) | `response.output_text.delta` | `function_call` + `response.function_call_arguments.delta` |
| OpenAI Chat Completions | `delta.reasoning_content` / `delta.reasoning` | `delta.content` | `delta.tool_calls[i]` (um bloco por `index`) |
| Gemini | `parts[].thought: true` | `parts[].text` | `parts[].functionCall` (argumentos inteiros num delta só) |

### Reconstrução da conversa

Cada requisição do harness traz o histórico inteiro. No `request.started` da tentativa 1, o hub normaliza as mensagens do corpo **de entrada** (o que o harness mandou, antes da tradução) e compara com a conversa que já conhece:

- Se a conversa conhecida é prefixo da nova (comparação por hash de cada mensagem normalizada), emite `message.appended` só para o que veio depois: tipicamente os resultados de ferramenta e o novo prompt do usuário.
- Se não é prefixo (compactação, `/clear`, edição de mensagem, rewind), emite `conversation.reset` com a conversa inteira.
- A resposta do assistente não é tirada do histórico: ela já veio pelos blocos da tentativa. A mensagem `assistant` do histórico apenas confirma o prefixo.
- O system prompt entra como `message.appended` com `role: system` na primeira vez e em `conversation.reset` quando muda.

### Replay de sessões terminadas

Sem buffer em memória, `GET /sessions/:id/events` sintetiza os eventos a partir do banco:

- Uma tentativa por linha de tentativa de `requests`, na ordem de `timeline.received`.
- Os blocos vêm de passar a gravação da resposta (`raw_sse` ou JSON) pelo mesmo normalizador do ao vivo; as mensagens, do corpo gravado da requisição (com a mesma comparação de prefixo).
- Tempos: início, primeiro chunk, último chunk e fim vêm de `requests.timeline`; os deltas de um bloco são distribuídos por igual entre o primeiro e o último chunk (a gravação não guarda o tempo de cada chunk).
- Sem gravação (desligada ou expirada pela retenção), o replay mostra só a estrutura: prompts ausentes, tentativas com modelo, status, tokens, custo e tempos, e o aviso "Content not recorded".

### Segurança e privacidade

- Mesmas regras de acesso das gravações: quem não vê o conteúdo das requisições de um harness não abre a janela dele.
- Cabeçalhos com credencial (`authorization`, `x-api-key`, cookies, tokens de assinatura) sempre mascarados; nunca vão para o evento.
- Nada sai do servidor além do que já é gravado; nenhuma chamada externa nova (regra de sem phone-home).
- Conteúdo ao vivo não é persistido pelo hub: o que fica no banco é o que a gravação de hoje já guarda.

## Frontend

O código do laboratório vira o produto assim:

| Laboratório | Produto |
| --- | --- |
| `applyEvent`, tipos `Live*` (`live-session-sim.ts`) | `packages/shared/src/live-session/` (redutor e tipos, usados também pelo backend) |
| `SimServer` | removido; o servidor real |
| `FeedClient` (`live-session-feed.ts`) | `src/services/live-session-feed.ts`, sobre `EventSource` e `GET /sessions/:id/events` |
| `LiveSessionViews.tsx` | `src/components/live-session/` (Chat, Details, Inspector, RequestTimeline) |
| `LiveSessionWindow.tsx` | `src/components/live-session/LiveSessionWindow.tsx` |
| controle de janelas da página do lab | `LiveSessionWindowsProvider` no shell (`App.tsx`), com `openLiveSession(id)` |

- Um `EventSource` por janela aberta; janela minimizada continua conectada; janela fechada fecha a conexão.
- Os eventos atualizam um estado mutável e o React renderiza uma vez por frame (`requestAnimationFrame`), como no laboratório.
- Markdown ao vivo pelo `MarkdownContent` que o dashboard já usa.
- Textos da interface em inglês, pelas chaves de tradução (`check-i18n`), como o resto do dashboard.

## Entregas

1. **Ao vivo básico**: hub, captura no proxy (Anthropic, Responses, Chat Completions), reconstrução da conversa, `GET /sessions/:id/live`, janela com Chat e Details, um "Watch live" em Sessões e no detalhe da sessão.
2. **Inspector e replay**: `headers`/`body` no `request.started`, aba Inspector, `GET /sessions/:id/events` (buffer e síntese a partir do banco), barra de replay, Gemini.
3. **Várias janelas e mural**: gerenciador no shell, persistência por organização no `localStorage`, "Open session" a partir de uma requisição e mural `/live-agents`.

Cada entrega sai com `scripts/ship.sh`. A 1 mexe no hot path do proxy: roda a suíte e2e e o `qa-docker` (ADR 0005).

## Testes

- **Normalizador** por formato de fio, com fixtures de streams capturados de verdade (os mesmos das specs dos adapters): thinking, texto, ferramentas em paralelo, stream cortado, erro no meio do stream.
- **Redutor** (`packages/shared`): sequência de eventos → estado, snapshot no meio de um bloco, replay com `Last-Event-ID`, `conversation.reset`.
- **Reconstrução da conversa**: prefixo, resultados de ferramenta, compactação, subagente na mesma sessão.
- **Endpoint**: escopo de organização, 404 de sessão de outra organização, snapshot, retomada, limite de conexões, que o tap não altera os bytes repassados ao harness.
- **Frontend**: Chat esconde tentativas com falha, timeline por tentativa, Esc fecha a janela do topo e janelas ficam isoladas por organização.

## Questões em aberto

1. **Resumo de raciocínio no Responses/Codex**: o resumo só vem quando o harness pede `reasoning.summary`. O Thinker não deve mudar o pedido do harness só para a janela; sem resumo, o bloco fica "Reasoning is encrypted by the provider".
2. **Subagentes**: na primeira entrega, a janela da sessão principal mostra só as requisições dela, com uma linha "Subagent <nome>" que abre a janela do subagente. Intercalar as conversas na mesma janela fica para depois.
3. **Várias instâncias**: se o Thinker passar a rodar com réplicas, o hub precisa de um canal entre elas (PostgreSQL `LISTEN/NOTIFY` ou Redis). Até lá, uma instância só.
4. **Tempo de cada chunk na gravação**: guardar o tempo relativo de cada chunk deixaria o replay de sessões antigas fiel ao ritmo real. Custa espaço na gravação; decidir na entrega 2.

## Diferenças entre o laboratório e esta especificação

O laboratório ainda não simula: `conversation.reset`, subagentes, blocos `redacted`, `cacheWrite` e `errorClass`, agregação de deltas em 50 ms, limites de conexão, sessão sem gravação e persistência das janelas no `localStorage`. Simule ali o que for mudar a janela antes de implementar.

## Implementação do backend

O backend desta especificação está em `packages/backend/src/live-session/` (resumo no [guia](guia.md#sessões)). Decisões tomadas onde a especificação deixava em aberto:

- **Ids**: os ids ao vivo começam no instante (ms) em que a entrada do hub nasce, sem buracos dali em diante; um `Last-Event-ID` de antes de um reinício nunca cai dentro do buffer e recebe `snapshot`. O `/events` sintetizado do banco numera 1, 2, 3… (estável para os mesmos dados).
- **Snapshot**: quando a entrada do hub nasceu no meio da sessão (reinício, sessão parada), o estado inclui na frente o que o banco tem das requisições anteriores (mesma síntese do `/events`). Só as 10 tentativas mais recentes guardam `headers`/`body` no estado; o estado tem no máximo 3000 itens.
- **Conversa**: uma requisição com outro system prompt e histórico menor que o conhecido é tratada como requisição lateral do harness (título, resumo) e não gera `conversation.reset`. Responses com `previous_response_id` acrescenta os itens recebidos. A linha `x-anthropic-billing-header` do system prompt do Claude Code é ignorada no hash. Texto de mensagem limitado a 64 KB.
- **`request.started`**: `route` vem do tier (`tier: default`) ou do modelo virtual, mais `fallback #n` nas tentativas seguintes; `endpoint` tem credenciais de query mascaradas; `body` acima de 1 MB vira um marcador. `attempt` conta só chamadas reais ao provedor (pulos locais por cooldown não contam).
- **`stopReason`**: o nativo do provedor; em Responses e Gemini, `tool_calls` quando a resposta tem chamada de ferramenta.
- **Custo**: `request.completed` sai quando o custo da tentativa é calculado (mesmo cálculo da linha gravada), em até 2 s; depois disso vai com `costUsd: null`.
- **`session` (meta)**: além de `sessionId`, `agentName` e `harness`, leva `title` (primeira linha do primeiro prompt do usuário, até 80 caracteres) quando há.
- **Heartbeat**: comentário `: hb` a cada 15 s.

## Implementação do frontend

A janela está em `packages/frontend/src/components/live-session/` e o cliente do feed em `src/services/live-session-feed.ts` (resumo no [guia](guia.md#dashboard-console)). Diferenças em relação ao laboratório e ao texto acima:

- **Organização**: o `EventSource` não manda cabeçalhos, então a URL ao vivo leva `?organization=<id>` (aceito só nessa rota, com a mesma checagem de membro do cabeçalho); o histórico usa o cabeçalho normal.
- **Título**: o `title` da sessão (primeiro prompt); sem ele, o nome do harness ou o id curto da sessão.
- **Conexão**: quando o `EventSource` desiste, o cliente consulta o status: 404 mostra "não encontrada", 429 mostra "janelas demais" com botão de tentar de novo, o resto tenta outra vez em 3 s com `?lastEventId=`. Ids repetidos depois de uma reconexão são descartados.
- **Replay**: o histórico só carrega no primeiro uso da barra (os ids ao vivo não começam em 1, então o clique antes da carga guarda a posição relativa e a aplica quando o histórico chega). Sessão terminada abre no começo, tocando. "Open session" de uma requisição abre a janela parada no fim daquela requisição (ao vivo se a requisição está pendente ou tem menos de 5 minutos).
- **Thinking** recolhe sempre ao terminar (a opção do laboratório não foi exposta).
- **Camada**: as janelas ficam logo abaixo dos modais (z-index 66–69), para um modal cobrir a janela.
- **Tamanho salvo**: só o redimensionamento pelo canto grava o tamanho, para uma tela estreita não virar o tamanho salvo.
- **Entradas**: "Watch live" nas linhas ativas de Sessões (ponto vermelho quando há requisição em andamento), "Watch live"/"Replay" no detalhe da sessão (também por `?watch=live|replay&request=<id>`), "Open session" no drawer e na página da requisição (lê `session_id` de `GET /messages/:id/details`).
