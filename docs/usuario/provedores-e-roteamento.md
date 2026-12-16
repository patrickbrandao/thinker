# Provedores e roteamento

## Conectar provedores

Em **Providers** no dashboard:

| Tipo | Quando usar |
| --- | --- |
| **Usage-based** | Chave de API do provedor (OpenAI, Anthropic, Google, DeepSeek, Mistral, OpenRouter e outros). As chaves ficam cifradas com `THINKER_ENCRYPTION_KEY`. |
| **Subscriptions** | Reaproveita um plano pago (ChatGPT Plus/Pro, Claude Max/Pro, Copilot, planos de código de Kimi, GLM, MiniMax e outros) por OAuth, código de dispositivo ou token. Veja [Provedores por assinatura](../providers/subscription-based-providers.md). |
| **Local** | Ollama, LM Studio, llama.cpp, vLLM, SGLang e qualquer outro servidor compatível com a OpenAI. |
| **Custom** | Qualquer endpoint compatível com `/v1/chat/completions` ou `/v1/messages`. |

Ao salvar a conexão, o Thinker busca a lista de modelos na API do próprio provedor; se ela falhar ou vier vazia, usa o catálogo público do OpenRouter como apoio (desligado com `THINKER_CATALOG_SYNC=false`, quando valem só os dados embutidos). Cada harness habilita os provedores que pode usar.

**Provedores de serviço.** Cohere, Deepgram, ElevenLabs, Jina AI, Tavily e Voyage AI entram em **Usage-based** como os demais, mas (fora a Cohere, que também tem chat) só atendem as rotas de serviço: embeddings, rerank, voz, transcrição, classificação, segmentação, busca na web e extração de páginas. Os modelos deles aparecem em `GET /v1/models` com o tipo, nunca nas listas de modelos de chat. O que cada rota aceita está em [Conectar harnesses](conectar-harnesses.md#embeddings-rerank-transcrição-ocr-moderação-e-outras-rotas). A Voyage e o Tavily não publicam uma listagem de modelos: o Thinker traz a lista documentada embutida. No Tavily, cada "modelo" é uma profundidade de busca ou de extração, cobrada em créditos (US$ 0,008 cada).

### Modelos locais

Em Providers, **Local**, cada tipo (Ollama, LM Studio, llama.cpp, vLLM, SGLang, OpenAI-compatible, SearXNG) lista os seus **servidores**, e cada tipo aceita vários: por exemplo "Ollama GPU-1" em `192.168.1.20:11434`, "Ollama GPU-2" em `192.168.1.21:11434` e "llama.cpp Mac Studio" em `192.168.1.30:9931`. **Add server** abre o formulário já preenchido com os padrões do tipo; todos os campos podem ser alterados: nome, esquema (`http`/`https`), host, porta, prefixo de caminho (proxy reverso ou `--api-prefix` do llama-server), chave de API opcional (enviada como `Authorization: Bearer`, guardada cifrada), timeout da requisição (padrão 600 s, porque a primeira chamada pode esperar o modelo carregar) e timeout do teste (padrão 10 s). **Test connection** usa os endpoints do próprio software e mostra os modelos com contexto, capacidades (ferramentas, visão, raciocínio) e se estão carregados; escolha os que entram no roteamento e salve. **Edit** muda as configurações, os modelos ou remove o servidor.

O nome distingue os servidores no seletor de modelos, nas rotas e nos logs. Modelos locais nunca são tarifados (preço zero). O host padrão de um servidor novo é o do container (`host.docker.internal`, `host.containers.internal` no Podman, `localhost` fora de container); as variáveis abaixo, quando definidas, só pré-preenchem o formulário:

<!-- gen:local-ports -->
| Tipo | Variável de pré-preenchimento | Porta padrão | Health | Modelos |
| --- | --- | --- | --- | --- |
| Ollama | `OLLAMA_HOST` | `11434` | `/api/version` | `/api/tags` |
| LM Studio | `THINKER_LMSTUDIO_BASE_URL` | `1234` | `/api/v1/models` | `/api/v1/models` |
| llama.cpp | `THINKER_LLAMACPP_BASE_URL` | `9931` | `/health` | `/v1/models` |
| vLLM | `THINKER_VLLM_BASE_URL` | `8000` | `/version` | `/v1/models` |
| SGLang | `THINKER_SGLANG_BASE_URL` | `30000` | `/model_info` | `/v1/models` |
| OpenAI-compatible | `THINKER_LOCAL_OPENAI_BASE_URL` | `8080` | `/v1/models` | `/v1/models` |
| SearXNG | `THINKER_SEARXNG_BASE_URL` | `8080` | `/config` | `/search?format=json` |
<!-- /gen:local-ports -->

Do lado do servidor (ligue-o em `0.0.0.0`, não em `127.0.0.1`, senão o Thinker não o enxerga):

- **Ollama:** `OLLAMA_HOST=0.0.0.0:11434 ollama serve` e `ollama pull llama3.1:8b`. Porta padrão 11434. O Ollama roda cada modelo com uma janela de contexto própria (4096 tokens por padrão) e **corta o prompt sem erro** quando ele passa disso; o máximo do modelo não vale. Suba a janela com `OLLAMA_CONTEXT_LENGTH=32768 ollama serve` ou com `PARAMETER num_ctx` num Modelfile. O teste de conexão mostra a janela efetiva quando o modelo está carregado (ou o `num_ctx` do Modelfile), e é ela que o Thinker usa para o roteamento ciente de contexto.
- **LM Studio:** ligue "Serve on Local Network" (ou `lms server start --bind 0.0.0.0 --port 1234 --cors`). Porta padrão 1234; com "Require Authentication", informe o token como chave de API.
- **llama.cpp:** `./llama-server -m modelo.gguf --host 0.0.0.0` (porta padrão 9931 nas versões a partir de outubro de 2026; builds antigos e as imagens Docker de exemplo usam 8080). `--api-key` vira a chave de API do servidor.
- **vLLM:** `vllm serve <modelo> --host 0.0.0.0` (porta padrão 8000). Chamadas de ferramenta exigem `--enable-auto-tool-choice --tool-call-parser <parser>`, e o raciocínio separado exige `--reasoning-parser <parser>`. `--api-key` vira a chave do servidor.
- **SGLang:** `python -m sglang.launch_server --model-path <modelo> --host 0.0.0.0` (porta padrão 30000), com `--tool-call-parser` e `--reasoning-parser` para ferramentas e raciocínio.
- **OpenAI-compatible:** qualquer servidor que responda `GET /v1/models` e `POST /v1/chat/completions` (porta sugerida 8080). O contexto só aparece quando o servidor o informa na listagem; senão, digite-o no modelo.
- **SearXNG:** `docker run -p 8080:8080 searxng/searxng`. É um buscador, não um servidor de modelos: atende só `POST /v1/search`. A resposta em JSON vem desligada; no `settings.yml` dele, ponha `json` em `search.formats` (ao lado de `html`) e reinicie. O teste de conexão avisa quando isso falta.

No vLLM, no SGLang e no tipo genérico, os modelos de embeddings, rerank e transcrição que o servidor identifica entram com esse tipo e atendem `/v1/embeddings`, `/v1/rerank` e `/v1/audio/transcriptions`, fora das listas de chat.

Provedores customizados e servidores locais com URLs `http://`, de LAN ou de loopback seguem a política `THINKER_PROVIDER_PRIVATE_URLS` (padrão `admin-only`: apenas admin da instância e owner da organização; `allow` libera para admins da organização e `deny` bloqueia destinos privados — veja [Configuração](configuracao.md#provedores-locais)). O endereço também precisa resolver de dentro do container (no Podman, o host é `host.containers.internal`). Endereços de metadata de nuvem (como `169.254.169.254`) são sempre recusados em qualquer modo; uma URL recusada em tempo de execução falha a tentativa com HTTP 502 e `error.code: "provider_url_blocked"`, sem impedir os fallbacks.

**Formato da API.** Um provedor customizado fala um destes formatos, escolhido no formulário:

| Formato | O que o Thinker chama | Chave padrão |
|---|---|---|
| OpenAI | `<base>/chat/completions` | `Authorization: Bearer` |
| Anthropic | `<base>/v1/messages` | `x-api-key` |
| Responses | `<base>/v1/responses` (para servidores que só têm a API Responses) | `Authorization: Bearer` |
| Google | `<base>/v1beta/models/{modelo}:generateContent` (API nativa do Gemini) | `x-goog-api-key` |
| Azure OpenAI | `<recurso>/openai/v1/chat/completions`; informe só a URL do recurso (`https://nome.openai.azure.com`) | `api-key` |

**Começar de um provedor.** Ao criar um provedor customizado, **Start from a provider** traz os provedores do models.dev que falam um destes formatos e não são nativos do Thinker. A escolha preenche nome, URL, formato e modelos (com preço e contexto); falta só a chave. A lista vem do catálogo já sincronizado (ou do embutido na imagem, com `THINKER_CATALOG_SYNC=false`); nada é buscado ao abrir o formulário, e sem catálogo o campo não aparece.

**Cabeçalho da chave.** Em **Key header** dá para trocar como a chave é enviada: `Authorization: Bearer` (padrão), `Authorization: Key`, `api-key`, `x-api-key`, `x-goog-api-key` ou um cabeçalho com o nome que você informar (letras, números, `-` e `_`). Serve para gateways e proxies corporativos que esperam a chave em outro lugar.

**API de decisão.** Um provedor customizado que hospeda modelos de decisão no formato da TypeSafe (System One) é marcado em **Decision API**, com o caminho da rota quando não é o padrão.

Cada provedor customizado tem um **alias**, o prefixo que seus modelos mostram em `GET /v1/models` (por exemplo `meu-vllm/qwen-3-14b`). O campo `model` aceita o alias.

### Azure OpenAI e Azure AI Foundry

Em **Usage-based**, o cartão **Azure OpenAI / Foundry** pede a URL do recurso (`https://nome.openai.azure.com` ou `https://nome.services.ai.azure.com`; o caminho é ignorado), a chave de API e as **implantações**. A chave do recurso não lista implantações, então cada uma é digitada: o nome que você deu a ela e o modelo que ela serve. O modelo define o contexto, o preço e a API usada: Claude vai para `/anthropic/v1/messages`, os modelos da OpenAI para Chat Completions ou Responses (conforme o modelo e o pedido) e os demais para Chat Completions. Sem modelo informado, vale o nome da implantação. Cada recurso é uma conexão própria, guardada como provedor customizado do formato Azure; um modelo novo entra em **Edit custom provider**. Login pelo Entra ID ainda não é aceito.

### AWS Bedrock e Vertex AI com credenciais da nuvem

- **Bedrock** aceita a chave de API do Bedrock ou uma **chave de acesso** da AWS (ID e segredo, com token de sessão e ARN de uma role opcionais). Com a chave de acesso, o Thinker assina cada requisição (SigV4) e, se houver role, a assume pelo STS e renova a credencial temporária. A identidade precisa de permissão para invocar e listar os modelos.
- **Vertex AI** aceita a chave de API (express ou projeto) ou o JSON de uma **conta de serviço**, com `projeto/localização` (padrão `<projeto>/global`). Só a conta de serviço atende os modelos de parceiros no Vertex: **Claude**, **Mistral** (em `us-central1` ou `europe-west4`), **Grok** e os abertos (Llama, DeepSeek, GLM, gpt-oss), cada um habilitado antes no Model Garden; a chave de API só atende o Gemini. A conta precisa do papel Vertex AI User.

Essas credenciais são cifradas como as chaves de API, e o painel não as revela depois de salvas.

### Várias chaves em um provedor customizado (key pool)

Cada conexão recebe um nome `<provedor>-N` (`anthropic-1`, `opencode-2`; `custom-N` nos provedores customizados), com o menor N livre entre as conexões daquele provedor, em todos os tipos de autenticação. Removida a `anthropic-1`, a próxima conexão volta a ser `anthropic-1`. O nome pode ser trocado no formulário. Os servidores locais ficam com `Default`, porque têm uma conexão só. Na atualização, as conexões com os nomes gerados antes (`Default`, `Key N`) são renomeadas para o padrão, junto com as rotas fixadas nelas e o histórico de requisições.

Um provedor customizado com chave de API aceita até 5 chaves, cada uma com um rótulo, todas cifradas com `THINKER_ENCRYPTION_KEY` e restritas à organização. No dashboard, abra o provedor (**Edit custom provider**) e use **Add another key**, as setas para reordenar e a lixeira para remover.

As chaves formam um pool, tentado em ordem: começa pela chave fixada na rota (ou pela primeira da lista) e, se o provedor recusar a chave (401 ou 403) ou limitar a taxa (429), a mesma requisição passa para a próxima chave, antes de ir para o fallback do tier. Uma chave que recebeu 429 fica em espera pelo `Retry-After` (15 s sem o cabeçalho) e uma que recebeu 401 fica de fora por 5 minutos; nesse tempo o Thinker pula essas chaves sem chamar o provedor, a não ser que não sobre outra. Cada chave tentada aparece como uma tentativa no log, com o rótulo da chave.

Pela API (papel `admin` ou acima), as chaves usam os mesmos endpoints dos provedores nativos, com `provider` igual a `custom:<id>`: `POST /api/v1/routing/:agent/providers` (com `apiKey` e `label`) adiciona, `PUT .../providers/custom:<id>/keys/order` (com `labels`) reordena, `PATCH .../providers/custom:<id>/keys/:label` renomeia e `DELETE .../providers/custom:<id>?label=<rótulo>` remove. `GET .../custom-providers` lista o pool de cada provedor em `keys`, na ordem em que é tentado.

## O modelo `auto` e o tier Default

O roteamento de cada harness é configurado na página de roteamento do harness. O cartão **`auto`** é o tier `default`: um modelo principal e até **9 modelos de fallback**. Quando o cliente envia `"model": "auto"`, o Thinker usa sempre essa cadeia.

### O tier `default` precisa de um modelo

**O tier `default` precisa ter um modelo.** Sem ele, `auto` não tem para onde ir e a requisição falha com `M101`, cuja mensagem diz o que falta.

O Thinker não escolhe o modelo pelo conteúdo do pedido: o roteamento por complexidade e o roteamento por tarefa foram removidos ([ADR 0018](../adr/0018-remover-roteamento-por-complexidade-e-tarefa.md)). Para mandar trabalhos diferentes a modelos diferentes, crie [modelos virtuais](#modelos-virtuais) e aponte cada harness (ou cada agente do harness) para o nome certo.

### Ordem de resolução

1. Modelo virtual ativo cujo nome é igual ao `model` (veja [Modelos virtuais](#modelos-virtuais)).
2. `auto` (ou `model` ausente): o tier `default`.
3. Qualquer outro `model`: rota explícita para esse modelo real.
4. Resolução do provedor e do modelo, e encaminhamento.

### `model` explícito

`auto` pede para o Thinker rotear. Qualquer outro valor é uma escolha explícita: o Thinker procura o modelo entre os descobertos do harness (use os IDs de `GET /v1/models`). Um ID qualificado pelo provedor (`openai/gpt-novo`) ainda pode ser roteado por esse provedor se a credencial dele estiver habilitada no harness, mesmo fora do catálogo. Se o modelo não está disponível para o harness, a resposta é `M302`.

Uma rota explícita **não tem fallback**: é só aquele modelo, na conexão fixada pelo tier (o rótulo da chave vem do tier, os fallbacks não). Se ela falha, ou está em espera depois de um 429 (`Provider route temporarily cooling down after an upstream 429`), o cliente recebe esse erro direto, sem cabeçalho `X-Thinker-Fallback-*`. A afinidade de sessão e os cabeçalhos do cliente não mudam isso: o que decide é o `model` do corpo.

Isso pega o **Claude Code**, que manda sempre um ID concreto (`claude-sonnet-5-5`, `claude-haiku-5-5` para subagentes e tarefas leves) quando não está configurado com `auto`. Para dar cascata a esses nomes sem mexer no cliente, crie um [modelo virtual](#modelos-virtuais) com o **mesmo nome** do ID: o virtual vence o ID explícito e roteia pela própria cadeia (ou, com Continue on Default, pela do tier `default`).

## Fallback

Quando uma tentativa ao provedor falha (resposta HTTP 4xx ou 5xx, timeout, resposta em streaming que não começa dentro de `STREAM_WARMUP_MS`, silêncio maior que `STREAM_IDLE_TIMEOUT_MS`, resposta 200 sem conteúdo e com zero tokens, resposta 200 que só traz um erro, erro no início do streaming antes de qualquer conteúdo), o Thinker tenta o próximo modelo de fallback do tier, na ordem configurada. A primeira tentativa que der certo atende a requisição; o cliente vê um único resultado.

- Cada tentativa fica registrada separadamente (provedor, modelo, status, custo). A requisição conta como "recuperada por fallback" quando termina com sucesso depois de uma tentativa falha.
- Se **todas** as tentativas falham, o cliente recebe o erro do provedor da última tentativa. Isso é um erro do provedor, não um código `M###`.
- Deixe `PROVIDER_TIMEOUT_MS` abaixo do timeout do cliente para o fallback ter tempo de rodar.
- Um erro transitório (500, 502 ou 503) na última rota da cadeia é repetido uma vez na mesma rota, depois de 1 s, antes de chegar ao cliente (`THINKER_UPSTREAM_RETRY_MODE`; veja [configuração](configuracao.md)).

**Warm-up do streaming.** A espera pelo primeiro trecho de uma resposta em streaming pode ser ajustada por conexão de provedor (botão de gerenciar na página da conexão; para provedores customizados, no formulário de edição), no campo opcional "Stream warm-up (seconds)", de 1 a 600 segundos. Vale o mais específico: o valor da conexão que atende a tentativa, depois `THINKER_LOCAL_STREAM_WARMUP_MS` (padrão 60 s) para runners locais e, por fim, `STREAM_WARMUP_MS` (padrão 15 s). Campo vazio herda o próximo nível. Na API, o campo é `stream_warmup_ms` em milissegundos (1000 a 600000; `null` limpa): `PATCH /api/v1/providers/connections/:id/stream-warmup` e `PUT /api/v1/routing/:agente/custom-providers/:id`. Só administradores da organização alteram esses valores.

**Idle do streaming.** No mesmo lugar, o campo opcional "Stream idle timeout (seconds)" (1 a 3600 s) define a maior pausa aceita entre dois trechos de uma resposta em streaming antes de a tentativa falhar. Vazio herda o `request_timeout_ms` do servidor local (para conexões locais) e, depois, `STREAM_IDLE_TIMEOUT_MS` (padrão 180 s). Na API: `stream_idle_timeout_ms` em milissegundos (1000 a 3600000; `null` limpa), em `PATCH /api/v1/providers/connections/:id/stream-idle` e no `PUT` de custom provider.

**Fixar o provedor do OpenRouter.** Numa rota do OpenRouter, o diálogo de parâmetros do modelo tem a seção "Provider routing": ordem de provedores (`order`), só estes (`only`), ignorar (`ignore`), permitir outros (`allow_fallbacks`), ordenação (`sort`), coleta de dados e retenção zero, e um JSON avançado para as demais chaves (quantizações, preço máximo, latência e vazão preferidas). Vale só para essa rota; os fallbacks seguem o roteamento normal do OpenRouter. Se o cliente mandar o próprio objeto `provider`, ele substitui o da rota por inteiro. Uma ordem manual desliga a afinidade de sessão do OpenRouter, e com ela o cache de prompt aquecido. Para conferir qual provedor atendeu, veja "Served by" no detalhe da mensagem.

**Modelo fora do catálogo.** Quando o provedor deixa de listar o modelo de uma rota, a linha da rota mostra o aviso "Not in catalog": os pedidos pulam para a próxima rota até você trocar o modelo.

## Modelos virtuais

Um **modelo virtual** é um nome público que você cria em um harness, com uma cadeia própria de modelos. O harness manda esse nome no campo `model`, e o Thinker roteia pela cadeia, sem cabeçalho. Serve para harnesses que escolhem o modelo pelo nome (Claude Code, seletores de modelo de editores) e para dar fallback a um nome que o cliente não deixa trocar. Na página **Roteamento** do harness, a cadeia `auto` aparece como o card "Modelo virtual: `auto`", na mesma grade dos modelos virtuais, e o botão **Criar modelo virtual** fica na barra de ações, à esquerda de **Atualizar modelos**.

Um harness pode ter quantos virtuais quiser. Eles aparecem em `GET /v1/models` logo depois de `auto` e valem em `/v1/chat/completions`, `/v1/responses` e `/v1/messages`.

### Criar pelo dashboard

Na página **Roteamento** do harness, clique em **Criar modelo virtual** na barra de ações:

1. Digite o nome. O dashboard valida enquanto você digita.
2. Escolha o modelo principal e até <!-- gen:max-fallbacks -->9<!-- /gen:max-fallbacks --> fallbacks (no modal de criação ou depois, no card do virtual). Sem modelos, o virtual responde `M301`, a menos que Continue on Default cubra a falta.
3. Se quiser, ligue **Continue on Default** (veja abaixo) e escolha o modo de resposta (`buffered` ou `stream`).

O card mostra o título "Modelo virtual: `<nome>`" e a cadeia. Os interruptores **Ativo**, **Continue on Default** e **Stream** ficam no modal de edição (menu do card, **Edit virtual model**), não no card. O ícone de script antes do nome, também presente no card `auto`, abre um exemplo para copiar com a URL base do harness, a chave e o nome.

Cada rota é validada ao salvar: um modelo que o harness não consegue rotear (provedor não habilitado, modelo desconhecido, rótulo de chave inexistente) é recusado com HTTP 400. Os cartões podem ser reordenados por arraste; essa ordem vale também em `/v1/models`. Pela linha de comando, veja [CLI](cli.md#modelos-virtuais).

Um provedor usado pela cadeia de um virtual (principal ou fallback, com o virtual ativo ou desativado) não pode ser desconectado, desabilitado no harness nem removido, no caso de um provedor custom, até a rota sair do virtual: a operação responde 409 e cita o virtual, como já acontece com os tiers. As rotas que o virtual herda pelo Continue on Default não contam, porque já são protegidas pelo tier `default`.

### Regras de nome

- De 1 a 64 caracteres entre letras, números, `.`, `_`, `:`, `-` e `/`.
- A `/` separa partes (`deepseek/flash`), mas não pode abrir nem fechar o nome, nem aparecer duas vezes seguidas. Sem espaços nem aspas.
- Único por harness, **sem diferenciar maiúsculas**: `DeepSeek` e `deepseek` são o mesmo nome. Um virtual desativado também ocupa o nome. Repetir um nome responde 409.
- `auto` é reservado, em qualquer grafia.
- O nome é guardado com a grafia que você digitou, e o Thinker o devolve assim em `X-Thinker-Virtual-Model`. O casamento com o `model` da requisição ignora maiúsculas, mas não faz nenhuma outra normalização.

### Sombreamento de IDs reais

Um virtual pode ter o mesmo nome de um modelo real, e isso é permitido. Enquanto o virtual estiver ativo, o pedido com esse `model` usa o virtual, e o modelo real some de `GET /v1/models`. O casamento é pela string enviada:

- Um virtual `openai/gpt-5.5` sombreia o ID público `openai/gpt-5.5`.
- Um virtual `claude-sonnet-4-5` (sem prefixo) sombreia o ID nativo que os clientes Anthropic mandam em `/v1/messages`, mesmo que ele não apareça em `/v1/models`.
- Grafias diferentes do mesmo modelo não se sombreiam: `gpt-5.5` não captura `openai/gpt-5.5`.

O dashboard mostra um aviso (**Shadows** na listagem, **This name matches** ao digitar) com os IDs reais afetados. A lista é calculada a cada leitura, então um virtual criado sem colisão pode passar a sombrear um modelo quando um provedor novo entra. A cadeia do virtual pode conter o próprio modelo sombreado, o que é útil para dar fallback a um nome fixo. Desativar o virtual devolve o ID real.

### Cadeia, fallbacks e Continue on Default

A cadeia é o **principal** seguido de **até <!-- gen:max-fallbacks -->9<!-- /gen:max-fallbacks --> fallbacks**. Rotas cujo provedor, modelo ou credencial não está mais disponível saem da cadeia na hora do pedido. Em tempo de execução vale o mesmo [fallback](#fallback) dos tiers: se a primeira tentativa falha, o Thinker tenta a próxima.

A cadeia só tem modelos concretos: um virtual não aponta para outro virtual nem para `auto`.

**Continue on Default**, desligado por padrão, acrescenta ao fim da cadeia do virtual a cadeia do tier `default` (principal e fallbacks, sem duplicar rotas que já estão na cadeia). Ele entra nos dois casos:

- na montagem, quando as rotas do virtual estão indisponíveis: a primeira rota que sobra, que pode ser a do `default`, vira o principal;
- em tempo de execução, quando as rotas do virtual falham: a parte do Default é tentada como fallbacks comuns.

O modo de resposta do virtual vale para a cadeia inteira, inclusive a parte do Default. Com as duas partes, a cadeia tem no máximo <!-- gen:max-combined-attempts -->20<!-- /gen:max-combined-attempts --> tentativas. A cadeia de um virtual é sempre a mesma, e a parte do Default é a do tier `default`.

### Precedência e virtual desativado

Para cada requisição, o Thinker aplica nesta ordem a primeira regra que casa:

1. **Modelo virtual ativo** com o nome igual ao `model`.
2. **`auto`** (roteamento do Thinker) ou **ID explícito** do modelo. Um ID desconhecido responde `M302`.

O passo 1 não roda quando `model` falta ou é `auto`.

Um virtual **desativado** é invisível: não aparece em `/v1/models`, não casa com pedidos e não sombreia nada. O pedido segue para o passo 2, e o ID real volta a resolver ou o pedido recebe `M302`.

### Sem rota: M301

Se nenhuma rota da cadeia está disponível, o Thinker responde [`M301`](../erros.md#m301), com o nome do virtual na mensagem. Não há queda silenciosa para `auto` nem para outra regra, para que uma configuração quebrada não envie o tráfego a um modelo que você não escolheu. Isso vale com Continue on Default ligado, se o `default` também estiver sem rota. Um virtual criado sem principal também responde `M301`, a menos que Continue on Default cubra a falta. Se todas as tentativas chegam ao provedor e falham, vale o comportamento de qualquer fallback esgotado: o cliente recebe o status e o erro do provedor principal, com `X-Thinker-Fallback-Exhausted: true`.

### Parâmetros por modelo

Os parâmetros por modelo (por exemplo `reasoning.effort`, que você edita no dashboard ou com `thinker routing params`) se aplicam aos virtuais, com escopo próprio: o que você salva para o virtual vale para as rotas da cadeia dele, por modelo. As rotas que entram pelo Continue on Default usam os parâmetros do tier `default`. Um pedido para um virtual não é uma rota explícita, então os parâmetros salvos são aplicados. Apagar o virtual apaga os parâmetros dele. Pela CLI, use `thinker routing params get|set --virtual <nome>`.

### Modelos virtuais globais

Um **modelo virtual global** é definido uma única vez para a organização, em **Modelos de IA → Modelos virtuais**, e usado por quantos harnesses você quiser ([ADR 0019](../adr/0019-modelos-virtuais-globais.md)). Serve para não repetir a mesma cadeia harness por harness: crie o global `haiku` uma vez e vincule-o onde for preciso.

- **Vincular:** na página **Roteamento** do harness, **Vincular modelo global** cria um modelo virtual **vinculado**. O card mostra o selo "Vinculado" e o nome do global. A cadeia e as opções (Continue on Default, modo de resposta, capacidade, esforço) são lidas do global e não podem ser editadas no harness.
- **Apelido:** o vínculo tem o seu próprio nome no harness, que pode ser diferente do global (por exemplo `haiku-low-cost` apontando para `haiku`). É esse nome que o harness manda em `model`, que aparece em `/v1/models` e que fica nos logs. As regras de nome são as mesmas dos virtuais do harness. O vínculo também tem a sua ordem e o seu interruptor Ativo.
- **Todos os harnesses:** na janela **Harnesses** do global, a opção "Todos os harnesses" vincula o modelo a todo harness, inclusive os criados depois. O harness pode renomear ou desativar o vínculo, mas não removê-lo. Quando o harness já tem um virtual com o mesmo nome, o vínculo nasce desativado como `<nome>.global`.
- **Provedores:** a cadeia de um global pode usar qualquer conexão da organização, mesmo que o harness não tenha habilitado aquele provedor. Enquanto o vínculo está ativo, o harness passa a alcançar essa conexão: os outros modelos dela também ficam disponíveis e listados naquele harness.
- **Edição:** mudar o global vale na hora para todos os harnesses vinculados. Desativar o global tira o nome de todos eles. Apagar o global apaga os vínculos (a confirmação lista os harnesses).
- **Continue on Default** de um global usa o tier `default` de cada harness.
- **Promover a global:** no menu de um virtual do harness, transforma-o em global e deixa no lugar um vínculo com o mesmo nome. Os parâmetros por modelo do virtual não vão junto.
- **Desvincular como cópia:** no menu de um vínculo, troca-o por um virtual do harness com a cadeia atual do global, editável dali em diante. Rotas de provedores que o harness não habilitou aparecem fora de serviço.

Os parâmetros por modelo não se aplicam aos globais nesta versão.

### Exemplo: `deepseek/flash`

Um virtual `deepseek/flash` que usa o modelo barato e cai no `default` se ele falhar:

```bash
thinker routing virtual create meu-app --name deepseek/flash \
  --model deepseek-chat --fallback deepseek-reasoner --continue-on-default
```

O harness usa o nome no campo `model`:

```bash
curl -i http://localhost:2099/v1/chat/completions \
  -H "Authorization: Bearer thk_SUA_CHAVE" \
  -H "Content-Type: application/json" \
  -d '{"model":"deepseek/flash","messages":[{"role":"user","content":"Olá"}]}'
```

A resposta traz `X-Thinker-Reason: virtual-model` e `X-Thinker-Virtual-Model: deepseek/flash`. O modelo que vai ao provedor é sempre o da rota escolhida: o nome do virtual nunca chega ao upstream.

## Ferramentas, arquivos, áudio e imagens em rotas traduzidas

Quando o provedor da rota fala outra API (por exemplo, o Claude Code em `/v1/messages` atendido por um modelo da OpenAI), o Thinker traduz a requisição e a resposta, com e sem stream.

**Ferramentas que o seu cliente executa** viram funções comuns no provedor, e a chamada volta no formato original: `bash_*`, `text_editor_*`, `memory_*`, `computer_*` e `computer_toolset_*` da Anthropic; `shell` (local), `local_shell`, `apply_patch`, `computer` e `custom` (com gramática) da OpenAI. A gramática vai na descrição da função: o modelo a vê, mas o provedor não a impõe.

**Ferramentas hospedadas**, que só o provedor original executa (`web_search`, `web_fetch`, `code_execution`, `code_interpreter`, `file_search`, `image_generation`, `mcp`), não rodam em uma rota traduzida. O Thinker não as emula. Se a cadeia tem uma rota que recebe a requisição sem tradução, ela passa a ser a primeira. Fora dela vale a opção **Ferramentas hospedadas**, em **Configurações** de cada harness:

| Opção | O que acontece |
|---|---|
| **Remover e avisar** (padrão) | A ferramenta sai da requisição, a resposta traz `X-Thinker-Dropped-Tools` com os tipos removidos e o registro da tentativa mostra `tool <tipo> removed`. |
| **Recusar (400)** | Só as rotas que executam as ferramentas são usadas. Sem nenhuma, a resposta é [`M310`](../erros.md#m310). |

O Codex envia `web_search` em quase toda requisição. Em uma cadeia que mistura provedores, isso leva as requisições dele para a rota com a API Responses nativa, mesmo que ela não seja a principal.

**Arquivos, áudio e imagens geradas:**

| Conteúdo | O que é traduzido |
|---|---|
| PDF em base64 | `file` (Chat), `input_file` (Responses) e `document` (Messages) entre si e para o Gemini. |
| Áudio de entrada | `input_audio` (Chat e Responses) para o Gemini, a Responses e os provedores Chat. A Messages e o Kiro não têm áudio: essas rotas são puladas e, sem outra, a resposta é [`M311`](../erros.md#m311). |
| Imagem na resposta | Peça com `modalities: ["text", "image"]` (e, se quiser, `image_config`) a um modelo de imagem do Gemini ou do OpenRouter. No Chat ela chega em `message.images[]` (`delta.images[]` no stream); na Responses, como item `image_generation_call`; na Messages, como bloco `image` com `source` em base64, porque a API da Anthropic não define imagem na resposta. |

A imagem gerada pode voltar no histórico: o Thinker a move para a próxima mensagem do usuário, onde todos os provedores a leem.

## Passthrough: a API nativa do provedor

`/passthrough/{provedor}/<caminho>` repassa a chamada para a API do próprio provedor, sem tradução, com a chave guardada no Thinker. Serve para recursos que as rotas `/v1` não cobrem (batches, files, cached contents, `converse` do Bedrock) e para SDKs nativos. Autentique com a chave `thk_` do harness, no cabeçalho que o cliente já usa (`Authorization`, `x-api-key` ou `api-key`), e escreva o caminho como na documentação do provedor:

```bash
curl http://localhost:2099/passthrough/openai/v1/batches -H "Authorization: Bearer thk_..."
curl http://localhost:2099/passthrough/anthropic/v1/messages/count_tokens \
  -H "x-api-key: thk_..." -H "anthropic-version: 2023-06-01" -H "content-type: application/json" \
  -d '{"model":"claude-haiku-4-5","messages":[{"role":"user","content":"oi"}]}'
curl http://localhost:2099/passthrough/gemini/v1beta/models -H "Authorization: Bearer thk_..."
```

- `{provedor}` é o id ou apelido de um provedor nativo, ou o alias de um provedor customizado ou servidor local (ou `custom:<id>`). Nestes, o caminho é somado à URL cadastrada, sem o `/v1` do fim.
- Só entram conexões por **chave de API** habilitadas no harness; assinaturas, nunca.
- O corpo e a resposta passam em streaming. A chave do cliente, cookies e cabeçalhos de conta são retirados; o host é sempre o da conexão e redirecionamentos são recusados.
- Caminhos de administração (organização, usuários, chaves, projetos, cobrança, créditos, uso, tokens temporários) respondem 403. `DELETE` só vale para arquivos, batches, respostas e dados parecidos. Em servidores locais, também ficam de fora baixar, carregar ou apagar modelos.
- A requisição entra no log com `api_mode` `passthrough`, conta nos limites do harness e tem tokens e custo quando a resposta de um `POST` traz o uso. Não há roteamento, fallback nem modelos virtuais.

## Cabeçalhos de resposta X-Thinker

Toda resposta roteada pelo Thinker informa o que foi decidido. Os cabeçalhos valem para respostas normais e em streaming, e `thinker routing test` lê os mesmos.

| Cabeçalho | Valor |
| --- | --- |
| `X-Thinker-Tier` | `default` para `auto` e para os modelos virtuais, `direct` para um ID explícito. |
| `X-Thinker-Model` | Modelo escolhido pela rota (`thinker` nas respostas de erro do próprio Thinker). |
| `X-Thinker-Provider` | Provedor da rota (`thinker` nas respostas de erro do próprio Thinker). |
| `X-Thinker-Confidence` | Confiança da decisão, de 0 a 1. É `1` para virtuais e IDs explícitos. |
| `X-Thinker-Reason` | Motivo da decisão (tabela abaixo). |
| `X-Thinker-Virtual-Model` | Nome do virtual, com a grafia cadastrada. Só aparece quando um virtual atendeu. |
| `X-Thinker-Output-Modality` | Modalidade de saída da rota (`text` por padrão). |
| `X-Thinker-Response-Mode` | `buffered` ou `stream`. |
| `X-Thinker-Fallback-From` | Sempre o modelo **principal** (que falhou), quando a resposta veio de um fallback. |
| `X-Thinker-Fallback-Index` | Posição do fallback que respondeu (a partir de 0), junto com `Fallback-From`. |
| `X-Thinker-Context-Skipped` | Modelos da cadeia pulados antes de qualquer tentativa porque o pedido estimado passa de 95% da janela de contexto deles (separados por vírgula). Só aparece quando algum outro modelo da cadeia comporta o pedido. |
| `X-Thinker-Limit-Skipped` | Modelos da cadeia pulados antes de qualquer tentativa porque o harness passou de um limite de **custo** com bloqueio: só as rotas de custo zero (modelos locais e modelos com preço de entrada e saída US$ 0) continuam atendendo. Se não sobrar nenhuma, a requisição é bloqueada (`M200`). Limites de tokens bloqueiam tudo. |
| `X-Thinker-Dropped-Tools` | Tipos das [ferramentas hospedadas](#ferramentas-arquivos-áudio-e-imagens-em-rotas-traduzidas) removidas porque a rota não as executa (separados por vírgula). |
| `X-Thinker-Fallback-Exhausted` | `true` quando todas as tentativas falharam. O status HTTP e o erro são os do provedor **principal**, e o objeto `error` do corpo traz `primary_model`, `primary_provider` e a lista `attempted_fallbacks`, com uma entrada por tentativa. |

Valores de `X-Thinker-Reason`:

| Valor | Quando |
| --- | --- |
| `virtual-model` | O `model` casou com um modelo virtual ativo. |
| `default` | Pedido `auto`, atendido pelo tier `default`. |
| `direct` | O `model` nomeou um modelo real (ID explícito). |

As respostas de erro que o Thinker gera depois de começar a rotear (`M100`, `M101`, `M102`, `M200`, `M301` e `M302`, veja [Erros](../erros.md)) saem com os mesmos cabeçalhos. `X-Thinker-Reason` traz o motivo: `no_provider_key` (`M100`), `no_provider` (`M101`), `subscription_credentials_unusable` (`M102`), `limit_exceeded` (`M200`), `virtual_model_unavailable` (`M301`) ou `model_not_available` (`M302`). `X-Thinker-Tier` vale `default`, que também traz `X-Thinker-Virtual-Model`. `X-Thinker-Provider` e `X-Thinker-Model` valem `thinker`.

Os demais erros chegam **sem** cabeçalhos `X-Thinker-*`: autenticação (`M001` a `M006`, inclusive chave expirada), limite de taxa (`M201` a `M203`), corpo inválido (`M300`) e erro interno (`M500`). O motivo deles fica no log de mensagens.

## Limites e custos

Os custos vêm dos preços dos catálogos (veja `THINKER_CATALOG_SYNC` em [Configuração](configuracao.md)). Limites de uso e notificações por e-mail são configurados na página de limites do harness; estourar um limite responde `M200`.

- **Limite de tokens** conta a entrada sem as leituras de cache, mais a saída. Escritas de cache contam. Agentes leem quase tudo do cache, e contar essas leituras cheias esgotava o limite muito antes do uso real.
- **Limite de custo** soma o custo gravado em cada requisição. Quando o catálogo não tem preço de leitura de cache para o modelo, a leitura é estimada em 10% do preço de entrada (Anthropic, OpenAI, Google, DeepSeek) ou 25% (demais provedores e provedores custom), em vez do preço cheio. Cadastre o preço de cache de um provedor custom para ter o valor exato. Requisições gravadas antes da versão 0.47.9 mantêm o custo calculado na época.
