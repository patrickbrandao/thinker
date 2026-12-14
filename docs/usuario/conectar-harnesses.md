# Conectar harnesses

Todo harness usa a chave `thk_` do seu harness e o endereço do gateway. Os exemplos usam `http://localhost:2099`; troque pelo endereço da sua instância. O modelo `auto` pede ao Thinker que escolha (veja [Provedores e roteamento](provedores-e-roteamento.md)).

O dashboard gera estes mesmos trechos já com a sua chave, no assistente de configuração do harness. As superfícies expostas são:

| Rota | Formato |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions |
| `POST /v1/responses` | OpenAI Responses |
| `POST /v1/messages` | Anthropic Messages |
| `GET /v1/models` | Lista de modelos do harness |

A chave pode ir em `Authorization: Bearer thk_...` ou em `x-api-key: thk_...`. Se os dois cabeçalhos chegam com valores diferentes, o gateway responde `M006`.

O nome de um harness segue a regra de um nome de DNS: só letras minúsculas, números e hífen (`a-z`, `0-9`, `-`), sem hífen no começo nem no fim, com até 63 caracteres. Ao digitar na janela **Conectar harness**, maiúsculas viram minúsculas, espaços e `_` viram hífen, acentos são removidos e os demais caracteres são descartados. A API (`POST /api/v1/agents`, renomear e duplicar) recusa com 400 um nome fora da regra. Harnesses criados antes da regra mantêm o nome.

## Claude Code

O Claude Code usa a API Anthropic Messages. Em `~/.claude/settings.json`:

```json
{
  "model": "auto",
  "env": {
    "ANTHROPIC_BASE_URL": "http://localhost:2099",
    "ANTHROPIC_AUTH_TOKEN": "thk_SUA_CHAVE",
    "CLAUDE_CODE_MAX_CONTEXT_TOKENS": "200000"
  }
}
```

A URL base **não** leva `/v1`: o cliente Anthropic acrescenta `/v1/messages`. Defina **só uma** variável de credencial: `ANTHROPIC_AUTH_TOKEN` (vira `Authorization: Bearer`) ou `ANTHROPIC_API_KEY` (vira `x-api-key`). Com as duas definidas e valores diferentes, o gateway responde `M006`.

Desde a versão 2.1.323 o Claude Code assume uma janela de 1M para nomes que não conhece, como `auto`. `CLAUDE_CODE_MAX_CONTEXT_TOKENS` declara a janela verdadeira, para ele compactar antes do estouro. O trecho do dashboard já traz a menor janela entre as rotas do `auto`; copie de novo se mudar as rotas.

Um modelo fixado (no `/model`, em `ANTHROPIC_MODEL` ou nos subagentes, que pedem `claude-haiku-*`) é uma rota explícita e **não tem fallback**. Para manter a cascata num nome fixo, crie um modelo virtual com esse nome (veja [`model` explícito](provedores-e-roteamento.md#model-explícito)).

### Login no navegador, sem copiar chave

O Claude Code também entra no Thinker com `/login`. Em `~/.claude/settings.json` (2.1.295 ou mais novo):

```json
{
  "forceLoginMethod": "gateway",
  "forceLoginGatewayUrl": "http://localhost:2099/claude-code"
}
```

Abra o Claude Code, execute `/login` e aprove no navegador: o dashboard mostra o código do terminal e pergunta de qual harness é a sessão. O Thinker cria uma chave extra nesse harness (`Login: Claude Code`, válida por 90 dias), que aparece na lista de chaves e pode ser revogada ali; `/logout` também a revoga.

A sessão recebe as **configurações do Claude Code** do harness: o modelo `auto` com a janela real e o que você escrever em **Configurações → Configurações do Claude Code**, no formato do `managed-settings.json` (permissões, hooks, variáveis). `null` em uma chave remove o valor do Thinker.

> **Só em rede local ou privada.** O próprio Claude Code recusa este login quando o endereço do gateway é público. Funciona em `localhost`, em rede privada ou por VPN; para um Thinker na internet, use a chave de API.

## Codex

O Codex usa a API Responses. Em `~/.codex/config.toml`:

```toml
model = "auto"
model_provider = "thinker"
model_context_window = 128000

[model_providers.thinker]
name = "Thinker"
base_url = "http://localhost:2099/v1"
env_key = "THINKER_AGENT_KEY"
wire_api = "responses"
```

No terminal que inicia o Codex:

```bash
export THINKER_AGENT_KEY="thk_SUA_CHAVE"
```

**Catálogo de modelos (Codex 0.174 ou mais novo).** Quando o `base_url` é HTTPS, o Codex busca sozinho `GET {base_url}/models?client_version=...` e o Thinker responde no formato nativo dele: o seletor `/model` mostra o `auto`, os modelos virtuais e os modelos das conexões do harness, cada um com a janela de contexto real, os níveis de raciocínio e as modalidades de entrada. Com `base_url` em HTTP (só aceito em `localhost`), aponte o catálogo à mão, dentro de `[model_providers.thinker]`:

```toml
model_catalog_url = "http://localhost:2099/v1/models"
usage_url = "http://localhost:2099/v1/usage/me"
```

- O catálogo que o Codex aceita tem no máximo 1 MiB, e cada modelo leva as instruções base do Codex. O Thinker lista, na ordem, o `auto`, os virtuais e os modelos das conexões até esse limite (algo perto de 40 modelos). Um modelo fora da lista continua funcionando com `-m`, com os metadados de fallback do Codex.
- `usage_url` faz o `/status` do Codex mostrar o gasto do harness no mês e o limite mensal de custo, quando existe um limite com ação de bloqueio. As respostas de `/v1/responses` também levam os dois limites mais consumidos do harness nos cabeçalhos `x-thinker-primary-*` e `x-thinker-secondary-*`, que o Codex mostra no mesmo lugar.
- Essas duas chaves não existem em versões antigas do Codex, que recusam chave desconhecida no `config.toml`: use só a partir da 0.174 (`model_catalog_url`) e da 0.175 (`usage_url`).

Sem o catálogo (Codex antigo, ou HTTP sem `model_catalog_url`), o Codex usa metadados de fallback para `auto` e para os modelos virtuais (janela de 272 mil tokens e o aviso "Model metadata ... not found") e, sem `model_context_window`, compacta tarde demais quando a rota cai num modelo de contexto menor, e o provedor responde `context_length_exceeded`. O trecho fixa 128000, um valor seguro; troque pela menor janela de contexto por trás do modelo, que aparece na aba **Modelos** do harness. A chave fica no topo do arquivo, antes da tabela `[model_providers.thinker]`.

**Login no navegador, sem `export` de chave.** Troque a linha `env_key` pela tabela abaixo e abra o `codex`: na primeira mensagem ele mostra um endereço e um código para aprovar no navegador (`codex login` é só para contas da OpenAI). O dashboard pergunta de qual harness é a sessão e o Thinker cria uma chave extra nele (`Login: Codex`, 90 dias). As versões antigas do Codex não conhecem `gateway_oauth`.

```toml
[model_providers.thinker.gateway_oauth]
authorization_url = "http://localhost:2099/connect"
token_url = "http://localhost:2099/connect/oauth/token"
device_authorization_url = "http://localhost:2099/connect/oauth/device_authorization"
client_id = "codex"
```

## OpenCode

Em `~/.config/opencode/opencode.json`, no formato do OpenCode 2 (`providers`, `package`, `settings`; o formato antigo, com `provider`, `npm` e `options`, era do OpenCode 1). A configuração proposta no dashboard já traz o `auto` e os modelos virtuais ativos do harness:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "thinker": {
      "package": "aisdk:@ai-sdk/openai-compatible",
      "name": "Thinker",
      "settings": {
        "baseURL": "http://localhost:2099/v1",
        "apiKey": "thk_SUA_CHAVE"
      },
      "models": {
        "auto": { "name": "Thinker Auto" },
        "rapido": { "name": "Thinker rapido" }
      }
    }
  },
  "model": "thinker/auto"
}
```

Na aba **Conexão** do harness, a configuração sugerida tem duas guias. A **Simples** é a de cima. A **Detalhada** declara, para `auto` e para cada modelo virtual, o que o Thinker publica em `GET /v1/models` (que o OpenCode não lê de um provedor customizado): janela, saída, ferramentas, entrada de imagem e níveis de esforço de raciocínio.

```json
"rapido": {
  "name": "Thinker rapido",
  "limit": { "context": 200000, "output": 64000 },
  "capabilities": {
    "tools": true,
    "input": ["text", "image"],
    "output": ["text"],
    "reasoning": { "supported": true, "effort": ["low", "medium", "high", "max"] }
  }
}
```

O OpenCode cria uma variante por nível de `effort`: escolha com `thinker/rapido#high` (em `/models`, `--model`, num agente ou comando) e ele manda `reasoning_effort: "high"`. Sem variante escolhida ele não manda `reasoning_effort`, e o modelo usa o padrão dele. Na configuração simples, sem a lista, o OpenCode oferece `low`, `medium` e `high` para todo modelo, existam ou não.

- Os níveis de um modelo virtual são a união dos níveis das rotas que ele alcança. O Thinker ajusta o nível pedido à rota que atender a requisição.
- O que o Thinker não conhece fica de fora, e o OpenCode usa o padrão dele (200.000 de contexto, 32.000 de saída, ferramentas, texto e imagem, variantes `low`, `medium` e `high`).
- A configuração é uma foto do momento: copie de novo depois de mudar as rotas de um modelo virtual.

### OpenCode com o provedor Claude Agent (opcional)

Desde a v2.2.3 o OpenCode tem o provedor embutido **Claude Agent** (`claude-agent`). Ele não chama a API direto: roda o `claude` (Claude Code) instalado na máquina, pelo Claude Agent SDK. Requisitos: `claude` no `PATH` (ou em `OPENCODE_CLAUDE_PATH`), versão 2.1.248 ou mais nova.

A config `providers.claude-agent.settings` vira as variáveis do Claude Code: `baseURL` em `ANTHROPIC_BASE_URL` e `authToken` em `ANTHROPIC_AUTH_TOKEN` (`apiKey` vira `ANTHROPIC_API_KEY`). No mesmo `opencode.json`:

```json
{
  "providers": {
    "claude-agent": {
      "settings": {
        "baseURL": "http://localhost:2099",
        "authToken": "thk_SUA_CHAVE"
      }
    }
  }
}
```

Como no Claude Code, a URL base **não** leva `/v1`, e vale definir **só uma** credencial (`authToken` ou `apiKey`), para não causar `M006`.

O que muda em relação ao provedor `thinker` acima:

- O Thinker vê o harness como **Claude Code**: as requisições chegam em `POST /v1/messages` com a identificação do Claude Code (como `x-claude-code-session-id`), e não com os cabeçalhos `x-opencode-*`.
- Os modelos são os do Claude Code (`opus`, `sonnet`, `haiku`, que viram ids `claude-*` reais). O Thinker recebe uma rota explícita, **sem fallback**, e não `auto` nem modelos virtuais. Para manter a cascata, crie um modelo virtual com o nome do id (veja [`model` explícito](provedores-e-roteamento.md#model-explícito)). Remapear com `ANTHROPIC_DEFAULT_*_MODEL` no ambiente do OpenCode é possível em teoria, mas não foi confirmado neste caminho.
- O OpenCode mostra custo **$0** nesse caminho (URL base customizada). O custo real fica no Thinker.
- O OpenCode não retenta: quem retenta é o Claude Code.

Não confirmado: o uso de `authToken` com uma chave `thk_` segue do proxy aceitar `Authorization: Bearer`, mas este caminho ainda não foi testado ao vivo. Teste antes de depender dele. Para entender a técnica em detalhe, veja o [parecer do provedor Claude Agent](../referencia/opencode/claude-agent-provider-parecer.md).

## OpenClaw e Hermes

**OpenClaw**, como provedor OpenAI-compatible (Chat Completions):

```bash
openclaw config set models.providers.thinker '{"baseUrl":"http://localhost:2099/v1","api":"openai-completions","apiKey":"thk_SUA_CHAVE","models":[{"id":"auto","name":"Thinker Auto","input":["text","image"],"contextWindow":128000,"maxTokens":16384,"compat":{"supportsUsageInStreaming":true}}]}'
openclaw config set agents.defaults.model.primary thinker/auto
openclaw gateway restart
```

O OpenClaw só anexa imagens quando o modelo declara `"image"` em `input`, e, para um endpoint `openai-completions` que não conhece, supõe que o stream não traz `usage` e passa a estimar o contexto; `compat.supportsUsageInStreaming: true` faz ele pedir `stream_options.include_usage`, que o Thinker devolve. `contextWindow` fica em 128000, um valor seguro: troque pela menor janela por trás do modelo (aba **Modelos** do harness). O trecho do dashboard já traz uma entrada igual para cada modelo virtual ativo.

Na aba **Conexão** do harness, a guia **Detalhada** troca os valores seguros pelo que o Thinker publica para cada modelo: janela e saída reais, `"image"` só quando alguma rota tem visão, `reasoning` e os níveis de esforço aceitos em `compat.supportedReasoningEfforts`:

```json
{"id":"raciocinio","name":"Thinker raciocinio","reasoning":true,"input":["text","image"],"contextWindow":400000,"maxTokens":128000,"compat":{"supportsUsageInStreaming":true,"supportedReasoningEfforts":["none","low","medium","high","max"]}}
```

O OpenClaw ajusta o nível escolhido (`/think <nível>`) para dentro dessa lista, acrescenta `xhigh` e `max` ao menu quando estão nela, e só manda `none` para `/think off` quando o modelo aceita; sem `none`, o campo é omitido. Ela é uma foto do momento: copie de novo depois de mudar as rotas de um modelo virtual.

**Hermes**, em `config.yaml` (abra com `hermes config edit`):

```yaml
providers:
  thinker:
    api: http://localhost:2099/v1
    api_key: thk_SUA_CHAVE
    session_affinity_header: x-session-key
model:
  provider: custom:thinker
  default: auto
```

A entrada nomeada em `providers:` é a única que aceita `session_affinity_header`. Com ele o Hermes manda o id da conversa em `x-session-key` e o Thinker agrupa cada conversa (cache de prompt); sem ele tudo cai na sessão `default`.

Nanobot também fala Chat Completions; o assistente do dashboard gera o trecho certo.

## Craft Agent

No Craft, crie uma conexão por chave de API com o preset **Custom**, protocolo OpenAI Completions, URL base `http://localhost:2099/v1`, modelo padrão `auto` e a chave `thk_`. O Craft não consulta `GET /v1/models`.

Todo modelo de endpoint personalizado entra no Craft com contexto de 131072 tokens, saída de 8192 tokens (que também limita o resumo da compactação) e sem imagens, mesmo quando o `auto` roteia para um modelo de 1M ou com visão. Ajuste a saída máxima e o suporte a imagens da conexão e, para um contexto maior, edite a conexão em `~/.craft-agent/config.json` (`llmConnections[]`):

```json
{
  "customEndpoint": { "api": "openai-completions", "maxTokens": 16384, "supportsImages": true },
  "models": [{ "id": "auto", "contextWindow": 200000, "supportsImages": true }]
}
```

## Nod

O [Nod](https://github.com/n8n-io/nod), o agente pessoal da n8n, chega ao Thinker pela conexão **OpenAI-compatible** (Chat Completions, sempre em stream). No Nod, abra **Settings > Models > Add connection > OpenAI-compatible** e preencha:

| Campo | Valor |
|---|---|
| Server address | `http://localhost:2099/v1` (com o Nod em Docker e o Thinker no host, `http://host.docker.internal:2099/v1`) |
| API key | `thk_SUA_CHAVE` |

O Nod lista `auto` e os modelos virtuais por `GET /v1/models`. Numa instalação pelo fonte ou self-host, a mesma conexão vai no `.env` do Nod:

```sh
LLM_PROVIDER=compatible
OPENAI_COMPATIBLE_BASE_URL=http://localhost:2099/v1
OPENAI_COMPATIBLE_API_KEY=thk_SUA_CHAVE
LLM_MODEL=auto
```

Limites desta conexão, todos do lado do Nod:

- **Endereço final.** O Nod recusa redirecionamentos; se um proxy reverso redireciona `http` para `https`, informe direto o endereço `https`.
- **Sessão única.** O Nod não envia id de conversa, de tipo de requisição nem de canal. Chat, tarefas, agendamentos e trabalho de fundo aparecem todos na mesma sessão do Thinker.
- **Imagens.** O Nod descobre a visão de cada modelo pela API nativa do Ollama, que o Thinker responde com a mesma chave (`/api/version` e `/api/show`). Só os modelos que o catálogo confirma como multimodais recebem imagens e capturas de tela; `auto` e os modelos virtuais entram quando todas as rotas deles aceitam imagem.
- **Sem preço.** O Nod mostra o uso como "No price". O custo real continua registrado no Thinker.
- **Lista de modelos.** Depois de criar ou mudar modelos virtuais no Thinker, adicione o mesmo endereço de novo no Nod (ou use "Reload models") para recarregar a lista.

## Agent Pi

O Pi lê os provedores de `~/.pi/agent/models.json` e não consulta `GET /v1/models`. Sem metadados, cada modelo fica com contexto de 128000, saída de 16384, só texto e sem raciocínio. O trecho do dashboard já declara `auto` e os modelos virtuais ativos:

```json
{
  "$schema": "https://pi.dev/schemas/models.schema.json",
  "providers": {
    "thinker": {
      "name": "Thinker",
      "baseUrl": "http://localhost:2099/v1",
      "api": "openai-completions",
      "apiKey": "thk_SUA_CHAVE",
      "compat": { "sendSessionAffinityHeaders": true },
      "models": [
        { "id": "auto", "name": "Thinker Auto", "contextWindow": 128000, "maxTokens": 16384, "input": ["text", "image"], "reasoning": false }
      ]
    }
  }
}
```

Depois escolha o modelo com `/model` ou rode `pi --model thinker/auto`. `compat.sendSessionAffinityHeaders: true` faz o Pi mandar o id da sessão em `x-session-affinity`, que o Thinker lê como sessão. Ajuste `contextWindow` para a menor janela por trás do modelo (aba **Modelos**), ligue `reasoning` só se todas as rotas fizerem raciocínio (o Pi passa a mandar `reasoning_effort`) e tire `"image"` de `input` se alguma rota não tiver visão.

Na aba **Conexão** do harness, a configuração sugerida tem a guia **Detalhada**, que troca os valores seguros pelo que o Thinker publica para cada modelo: janela e saída reais, `"image"` só quando alguma rota tem visão, e os níveis de esforço aceitos. Os níveis vão em `thinkingLevelMap`: `null` esconde um nível do Pi, e uma string é o que ele manda em `reasoning_effort`.

```json
{ "id": "raciocinio", "name": "Thinker raciocinio", "contextWindow": 400000, "maxTokens": 128000, "input": ["text", "image"], "reasoning": true, "thinkingLevelMap": { "off": null, "minimal": null, "max": "max" } }
```

Nesse exemplo o Pi oferece só `low`, `medium`, `high` e `max`. O `off` aparece (mandando `none`) apenas quando o modelo aceita desligar o raciocínio. A guia detalhada também põe `supportsDeveloperRole: false` no `compat`, para o Pi 1.5.x continuar mandando o prompt de sistema como `system`. Ela é uma foto do momento: copie de novo depois de mudar as rotas de um modelo virtual.

## Copilot CLI

O Copilot CLI usa BYOK por `~/.copilot/providers.json` (ou o caminho em `COPILOT_PROVIDERS_CONFIG`). A chave fica em texto puro no arquivo: ele não expande `$VAR`.

```json
{
  "providers": [
    { "name": "thinker", "type": "openai", "baseUrl": "http://localhost:2099/v1", "apiKey": "thk_SUA_CHAVE", "wireApi": "completions" }
  ],
  "models": [
    { "id": "auto", "provider": "thinker", "maxPromptTokens": 128000, "maxOutputTokens": 16384 }
  ]
}
```

Reinicie o CLI e rode `copilot --model thinker/auto` (ou `/model`). A URL base leva `/v1`. `wireApi: completions` mantém o Copilot em Chat Completions por HTTP. Para modelo desconhecido o CLI assume 128000 tokens de prompt; troque `maxPromptTokens` pela menor janela por trás do modelo.

## DeepSeek Harness

O DeepSeek Harness (`dsh`) chega ao Thinker por duas rotas. Nas duas, a chave vem da variável `THINKER_AGENT_KEY` no ambiente que inicia o dsh (`export THINKER_AGENT_KEY="thk_SUA_CHAVE"`), e os modelos são declarados à mão, porque com URL base personalizada o dsh não lista modelos.

**Rota nativa** (Anthropic Messages; manda o id da sessão em `x-deepseek-harness-session-id`, que o Thinker lê). Em `$DSH_HOME/profiles/<perfil>/cordis.patch.yml` (o perfil da Web UI é `web`):

```yaml
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
  config:
    baseURL: http://localhost:2099
    apiKeyEnv: THINKER_AGENT_KEY
    models:
      - id: "auto"
        contextWindow: 128000
        maxTokens: 16384
```

A URL base vai **sem** `/v1`: o dsh acrescenta `/v1/messages`.

**Rota Custom model API** (Chat Completions), a mesma que a tela Settings > Models > Custom model API grava:

```yaml
- id: llm-pi-ai
  name: '@deepseek-ai/dsh-llm-pi-ai'
  config:
    providers:
      thinker:
        displayName: Thinker
        api: openai-completions
        baseURL: http://localhost:2099/v1
        apiKeyEnv: THINKER_AGENT_KEY
        models:
          - id: "auto"
            contextWindow: 128000
            maxTokens: 16384
```

Aqui a URL base **leva** `/v1`. Essa rota não manda cabeçalho de sessão.

Na aba **Conexão** do harness, a guia **Detalhada** declara cada modelo com a janela e a saída que o Thinker publica, as modalidades (`inputModalities` na rota nativa, `input` na Custom model API; sem `image` o dsh nunca envia imagens) e, na rota Custom model API, os níveis de esforço em `reasoningEfforts`:

```yaml
          - id: "raciocinio"
            contextWindow: 400000
            maxTokens: 128000
            input: [text, image]
            reasoningEfforts:
              low: low
              high: high
              max: max
```

Cada chave é um nível que o seletor do dsh oferece e o valor é o que vai na requisição; `off: none` aparece quando o modelo aceita desligar o raciocínio, e `reasoningEfforts: false` marca um modelo sem esforço. A rota nativa tem um único ajuste de esforço para todos os modelos (`reasoningEffort`), então não lista níveis: o Thinker ajusta o nível à rota que atende cada requisição.

## Claude Desktop

O Claude Desktop não lê `ANTHROPIC_BASE_URL` nem `settings.json`. Ele aponta para um gateway no modo de inferência de terceiros: Help > Troubleshooting > Enable Developer Mode, depois Developer > Configure Third-Party Inference, com Inference provider **Gateway** e:

| Campo | Valor |
| --- | --- |
| Gateway base URL | `http://localhost:2099` (sem `/v1`: o app acrescenta `/v1/messages`) |
| Gateway API key | a chave `thk_` |
| Gateway auth scheme | `bearer` |

A descoberta de modelos por `GET /v1/models` só mostra ids reconhecidamente Claude, então `auto` e os modelos virtuais não aparecem no seletor. Declare-os em `inferenceModels`; as mesmas chaves valem no JSON de configuração ou num perfil MDM:

```json
{
  "inferenceProvider": "gateway",
  "inferenceGatewayBaseUrl": "http://localhost:2099",
  "inferenceGatewayApiKey": "thk_SUA_CHAVE",
  "inferenceGatewayAuthScheme": "bearer",
  "inferenceModels": [
    { "name": "auto", "labelOverride": "Thinker auto", "behavesAs": "claude-sonnet-5-5" }
  ]
}
```

`behavesAs` empresta a `auto` os controles de Effort e a janela de contexto do modelo Claude citado; sem ele o app assume 200 mil tokens e esconde o Effort. Só use um modelo de 1M, como `claude-sonnet-5-5`, se todas as rotas tiverem essa janela: o trecho do dashboard escolhe sozinho entre ele e `claude-haiku-4-5` (200 mil). Clique em Apply Changes e feche e reabra o app: a configuração só é lida na abertura.

## Cursor

O Cursor chama o gateway a partir dos servidores dele. Por isso exige um Thinker **público em HTTPS**, um plano pago do Cursor e uma chave **sem restrição de IP** (não há lista de IPs de saída). A chave passa pelos servidores do Cursor: crie uma só para ele, com limite de gasto no harness.

1. Crie um modelo virtual com nome próprio, por exemplo `meu-modelo`. O Cursor não manda ao gateway nomes que começam com `claude-` nem nomes iguais aos modelos dele.
2. Em **Settings → Models → API Keys**, ligue **OpenAI API Key** e cole a chave `thk_`.
3. Ligue **Override OpenAI Base URL** com `https://SEU-THINKER/v1`.
4. Em **Add Custom Model**, adicione `meu-modelo`.

O modo Agent do Cursor manda, na rota de chat, um corpo com campos da API Responses e ferramentas em outro formato. O Thinker aceita e converte. Isso foi feito a partir do código de outros gateways e de respostas da equipe do Cursor, sem teste com o Cursor real.

Se o override não aparecer na sua versão, use **Azure OpenAI** na mesma tela: endpoint `https://SEU-THINKER`, a chave `thk_` e o nome do modelo virtual como deployment. A CLI `cursor-agent` não aceita gateway.

## Antigravity

O Antigravity (app, CLI e extensões) tem um modo de gateway, configurado por variáveis de ambiente:

```bash
export AGY_LLM_GATEWAY_URL="https://SEU-THINKER"
export AGY_LLM_GATEWAY_API_KEY="thk_SUA_CHAVE"
export AGY_LLM_GATEWAY_WIRE_PROTOCOL="genai"
```

`genai` usa a API nativa do Gemini e é o único aceito no JetBrains e no Zed; `openai` usa `/v1/chat/completions`. O Antigravity exige HTTPS em gateway remoto. Ainda não foi testado com o cliente real.

## Automação

### n8n

Use o node OpenAI Chat Model num AI Agent ou Basic LLM Chain, com uma credencial OpenAI: Base URL `http://localhost:2099/v1`, API Key `thk_` e o modelo `auto` no node.

Na versão 1.3 do node (a que o n8n 2.x cria em workflows novos), a opção **Use Responses API** vem ligada e o node chama `POST /v1/responses`. O Thinker serve essa rota, mas, para um provedor sem a API Responses, traduz a requisição para Chat Completions. Desligue a opção quando os seus provedores não tiverem Responses: o node passa a mandar Chat Completions, repassado sem tradução. As ferramentas nativas `web_search`, `file_search` e `code_interpreter` só funcionam em provedores que servem Responses de forma nativa. Nodes até a versão 1.2 sempre usam Chat Completions.

### Open WebUI

Em Admin Settings > Connections > OpenAI API, adicione uma conexão:

| Campo | Valor |
| --- | --- |
| URL | `http://localhost:2099/v1` (com `/v1`; com o Open WebUI em Docker e o Thinker no host, `http://host.docker.internal:2099/v1`) |
| API Key | a chave `thk_` |
| Headers | `{"x-session-key": "{{CHAT_ID}}"}` |
| Model IDs | vazio: o Open WebUI lista `auto` e os virtuais por `GET /v1/models` |

O cabeçalho dá a cada chat uma sessão própria no Thinker. Com `ENABLE_FORWARD_USER_INFO_HEADERS=true` o Open WebUI também manda `X-OpenWebUI-Chat-Id`, que o Thinker lê sem o cabeçalho customizado (mas essa opção também envia nome, e-mail e papel do usuário). Por ambiente, o equivalente é `OPENAI_API_BASE_URL=http://host.docker.internal:2099/v1` e `OPENAI_API_KEY=thk_SUA_CHAVE`. Dica: defina `TASK_MODEL` com um modelo mais barato, para que títulos, tags e sugestões de continuação não usem o modelo do chat.

### Chatwoot

No Chatwoot (Captain), em Super Admin > Settings > Captain:

| Campo | Valor |
| --- | --- |
| OpenAI API Key | a chave `thk_` |
| OpenAI API Endpoint | `http://localhost:2099` (**sem** `/v1`) |
| OpenAI Model | `auto` ou o nome de um modelo virtual |

O Chatwoot acrescenta `/v1` ao endpoint; um valor terminado em `/v1` vira `/v1/v1/...` e dá 404. Se o Chatwoot roda em contêiner, use um host que o contêiner alcance. Os embeddings (`/v1/embeddings`) e a transcrição de áudio (`/v1/audio/transcriptions`) do Captain usam o mesmo endpoint e passam pelo Thinker; defina o Embedding Model como um modelo que os seus provedores servem. O Chatwoot não manda cabeçalho de sessão nem aceita cabeçalhos customizados, então tudo fica na sessão `default`.

### Langflow

O Langflow chama o Thinker a partir do servidor, e a proteção SSRF dele vem ligada: bloqueia faixas privadas (e, no componente OpenAI legado, `localhost` e HTTP sem TLS) até o host ser liberado. No ambiente do servidor do Langflow:

```bash
LANGFLOW_SSRF_ALLOWED_HOSTS=<host do Thinker>
```

O valor é hostname, IP, CIDR ou `*.dominio`, separados por vírgula, sem esquema e sem porta. Reinicie o Langflow, abra Settings > Model Providers > **OpenAI Compatible** e preencha Base URL `http://<host>:2099/v1` e API Key `thk_`. Ao salvar, o Langflow valida com `GET /v1/models`; habilite os modelos descobertos (`auto` e os virtuais) e escolha um num componente Language Model ou Agent. Com o Langflow em contêiner e o Thinker no host, use `host.docker.internal`.

### Zapier

Os apps de IA do Zapier (ChatGPT, AI by Zapier) não aceitam URL base personalizada. O caminho é a ação **Webhooks by Zapier** com o evento **Custom Request**:

| Campo | Valor |
| --- | --- |
| Method | `POST` |
| URL | `https://<host público>/v1/chat/completions` |
| Headers | `Authorization: Bearer thk_SUA_CHAVE` e `Content-Type: application/json` |
| Data | `{"model": "auto", "messages": [{"role": "user", "content": "..."}]}` |

Os Zaps rodam na nuvem do Zapier, então o Thinker precisa de URL pública (HTTPS); `localhost` não serve. Deixe `stream` desligado (o Zapier não lê SSE) e escolha um modelo rápido: cada ação para depois de 30 s. A resposta fica em `choices[0].message.content`.

## SDKs

**OpenAI SDK (Python):**

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:2099/v1", api_key="thk_SUA_CHAVE")
resp = client.chat.completions.create(
    model="auto",
    messages=[{"role": "user", "content": "Olá"}],
)
```

**Anthropic SDK (Python):** sem `/v1` na URL base.

```python
import anthropic

client = anthropic.Anthropic(base_url="http://localhost:2099", api_key="thk_SUA_CHAVE")
msg = client.messages.create(
    model="auto",
    max_tokens=256,
    messages=[{"role": "user", "content": "Olá"}],
)
```

Para o SDK da Anthropic, defina só `api_key` (vira `x-api-key`) **ou** `auth_token` (vira Bearer), nunca os dois com valores diferentes (`M006`).

**Vercel AI SDK** (só TypeScript): desde o AI SDK 5, `createOpenAI(...)("auto")` chama a API Responses. Para Chat Completions use `@ai-sdk/openai-compatible`, com `includeUsage: true` para receber o `usage` final no stream (ou `createOpenAI(...).chat("auto")`):

```ts
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";

const thinker = createOpenAICompatible({
  name: "thinker",
  baseURL: "http://localhost:2099/v1",
  apiKey: "thk_SUA_CHAVE",
  includeUsage: true,
});

const { text } = await generateText({ model: thinker("auto"), prompt: "Olá" });
```

**LangChain e cURL** usam a superfície Chat Completions: URL base `http://localhost:2099/v1` e a chave `thk_`.

### Sessão

O Thinker agrupa as requisições de uma conversa (cache de prompt e o menu Sessões) pelo cabeçalho de sessão que o harness manda. Claude Code, Codex, OpenCode, DeepSeek Harness (rota nativa), Agent Pi (com `compat.sendSessionAffinityHeaders: true`) e Open WebUI (com `ENABLE_FORWARD_USER_INFO_HEADERS=true`) mandam o próprio cabeçalho, e o Thinker o lê sem configuração. Os demais não mandam nada; para eles, envie `x-session-key` com um valor por conversa:

- **Open WebUI:** nos Headers da conexão, `{"x-session-key": "{{CHAT_ID}}"}` (acima), sem expor dados do usuário.
- **LangChain:** `default_headers={"x-session-key": "<id da conversa>"}` no `ChatOpenAI` (Python) ou `configuration: { defaultHeaders: { "x-session-key": "..." } }` (JS).
- **n8n:** na credencial OpenAI, "Add Custom Header" com nome `x-session-key` e um valor fixo. O n8n só aceita um valor por credencial, então use uma credencial por workflow para separar os workflows; não existe valor por execução.
- **Hermes:** `session_affinity_header: x-session-key` na entrada `providers.thinker` (acima).
- **SDKs OpenAI e Anthropic:** `default_headers` (Python) ou `defaultHeaders` (JS) no cliente; no OpenAI SDK também vale a variável `OPENAI_CUSTOM_HEADERS`.
- **Vercel AI SDK:** `headers: { "x-session-key": "..." }` em `createOpenAICompatible` (ou `createOpenAI`).
- **Zapier:** em Webhooks, um cabeçalho `x-session-key` fixo por Zap.
- **Langflow:** os componentes padrão não aceitam cabeçalhos customizados, então as chamadas ficam na sessão `default`.
- **Nod:** a conexão OpenAI-compatible não manda id de sessão nem aceita cabeçalhos próprios, então todas as conversas ficam na sessão `default`.
- **Cline:** o provedor OpenAI Compatible do Cline não manda id de sessão nem cabeçalhos por conversa. Dá para fixar `x-session-key` nos cabeçalhos do provedor, mas o valor vale para todas as conversas daquele perfil. Sem isso, as requisições do Cline ficam na sessão `default`.

## Embeddings, rerank, transcrição, OCR, moderação e outras rotas

O `GET /v1/models` lista os modelos de embeddings, rerank, transcrição, moderação, OCR, voz e imagem das suas conexões, com o tipo em `architecture.output_modalities` (`embeddings`, `rerank`, `transcription`, `moderation`, `ocr`, `speech` ou `images`). Use o `id` listado. Modelos de servidores locais e de provedores personalizados ainda não são listados por tipo.

- `POST /v1/embeddings` gera vetores no formato da OpenAI (`{"model", "input", "dimensions", "encoding_format"}`). Além dos provedores de formato OpenAI (OpenAI, Mistral, Fireworks, NVIDIA, OpenRouter e outros), o Thinker traduz para o Gemini (`gemini/gemini-embedding-001`), Cohere, Voyage e Jina, e devolve sempre a lista da OpenAI, inclusive com `encoding_format: "base64"`. Um id sem provedor (`text-embedding-3-small`) vale quando o provedor que o nome indica está conectado.
- `POST /v1/audio/transcriptions` (multipart, campo `file`) transcreve áudio no formato da OpenAI. Provedores: OpenAI (`whisper-1`, `gpt-4o-transcribe`), Groq, Mistral (`voxtral-mini-latest`), Gemini (qualquer modelo que aceite áudio, por exemplo `gemini/gemini-3.5-flash-lite`), Deepgram e ElevenLabs. Valem `response_format` `json`, `text` e `verbose_json`, e `stream=true`: onde o provedor não transmite, o Thinker manda o texto inteiro nos eventos `transcript.text.delta` e `transcript.text.done`.
- `POST /v1/audio/speech` converte texto em áudio no formato da OpenAI: `{"model", "input", "voice", "response_format", "speed", "instructions"}`, com o áudio na resposta. Provedores: OpenAI (`tts-1`, `gpt-4o-mini-tts`, com `stream_format: "sse"`), Groq, Mistral (`voxtral-mini-tts-latest`), Gemini (`gemini-2.5-flash-preview-tts`; responde WAV, ou PCM com `response_format: "pcm"`), xAI (`xai/grok-tts`), ElevenLabs e Deepgram. As vozes são as de cada provedor: um nome de voz da OpenAI (`alloy`, `nova`) vira a voz padrão do provedor de destino. O custo é por caractere, ou por token onde o provedor informa.
- `POST /v1/images/generations` gera imagens no formato da OpenAI: `{"model", "prompt", "n", "size", "quality", "response_format"}`. Provedores: OpenAI (`gpt-image-1`), xAI (`xai/grok-imagine-image`, custo informado pelo provedor) e Gemini (`gemini/gemini-2.5-flash-image`, que sempre devolve `b64_json` e usa a proporção mais próxima do `size` pedido). `POST /v1/images/edits` (multipart, campos `image`, `prompt` e `mask` opcional) edita uma ou mais imagens nos mesmos provedores.
- `POST /v1/classify` (classificação sem treino: `{"model", "input": [...], "labels": [...]}`) e `POST /v1/segment` (divide um texto em trechos: `{"content", "return_chunks"}`) seguem o formato da Jina e vão para a Jina ou para um provedor customizado que tenha essas rotas.
- `POST /v1/search` busca na web no formato da Search API da Perplexity: `{"query", "max_results"}` (1 a 20, padrão 10), com resposta `{"object": "search", "results": [{"title", "url", "snippet", "date", "last_updated"}]}`. Atendem o **SearXNG** (o seu próprio buscador, sem custo) e o **Tavily** (por chave). O `model` é opcional: sem ele, o Thinker usa o SearXNG conectado e, se ele falhar ou nenhum motor responder, o Tavily. Para fixar um, mande `"model": "tavily/search"`, `tavily/search-fast`, `tavily/search-ultra-fast`, `tavily/search-advanced`, `<nome do servidor>/searxng` ou um modelo virtual. Filtros opcionais: `search_domain_filter` (lista de domínios; com `-` na frente, exclui), `search_recency_filter` (`hour`, `day`, `week`, `month`, `year`; `hour` vale como `day`), `search_after_date_filter` e `search_before_date_filter` (`MM/DD/YYYY` ou `YYYY-MM-DD`), `country` (duas letras), `search_language_filter` (só o primeiro idioma é usado), `max_tokens_per_page` (corta o trecho) e `topic` (`general`, `news`, `finance`). No SearXNG, domínio, datas e número de resultados são conferidos pelo Thinker na resposta, e com filtro de data um resultado sem data é descartado.
- `POST /v1/web/fetch` devolve o texto de páginas: `{"url"}` ou `{"urls": [...]}` (até 20), com `format` (`markdown` ou `text`), `query` e `max_characters` opcionais. Resposta: `{"object": "web_fetch", "results": [{"url", "content", "date"}], "failed_results": [{"url", "error"}]}`, com `url` e `content` também no topo quando foi pedida uma página só. Quem abre as páginas é o Tavily (`tavily/extract` ou `tavily/extract-advanced`), nunca o Thinker.
- `POST /v1/rerank` reordena documentos por relevância no formato Cohere/Jina: `{"model", "query", "documents": ["..."] ou [{"text": "..."}], "top_n", "return_documents"}`, com resposta `{"id", "model", "results": [{"index", "relevance_score", "document"}], "usage"}`. O `model` é resolvido como no chat (`provedor/modelo`, nome nu único ou um modelo virtual cujas rotas sejam rerankers), nunca `auto`, e não cai para modelos de chat. Provedores: OpenRouter (`openrouter/cohere/rerank-v3.5`), Eden AI (`edenai/vertex/semantic-ranker-default-004`), Qwen com chave de API (`qwen/qwen3-rerank`), Cohere (`cohere/rerank-v5.0-fast`), Voyage (`voyage/rerank-3`), Jina (`jina/jina-reranker-v3`), llama.cpp iniciado com `--reranking` e provedores custom OpenAI-compatíveis (repassado a `<base>/v1/rerank`). Cada chamada aparece em Requests com tokens e custo quando o provedor informa. Com llama.cpp, `relevance_score` é o valor bruto do modelo (pode ser negativo).
- `POST /v1/completions` é a API de texto (legada) da OpenAI: `{"model", "prompt", "suffix", "max_tokens", "stream", ...}`. Serve autocompletar de código (Continue, Tabby, plugins de editor) e modelos de instrução. Na Mistral o Thinker fala a rota FIM (`codestral-latest`, com `suffix`) e devolve a resposta no formato `text_completion`; na DeepSeek usa a rota beta de FIM; nos demais provedores OpenAI-compatíveis (Fireworks, OpenRouter, Together, vLLM, llama.cpp, provedores customizados) repassa a `/completions`. A OpenAI aposentou os modelos dessa rota. Aceita streaming.
- `POST /v1/moderations` classifica texto (e imagem, onde o modelo aceita) no formato da OpenAI. Sem `model`, usa `omni-moderation-latest`, que precisa de uma conexão OpenAI; com a Mistral, peça `mistral-moderation-latest`. A resposta sempre traz `results[].flagged`.
- `POST /v1/ocr` extrai texto de documentos e imagens no formato da Mistral: `{"model": "mistral-ocr-latest", "document": {"type": "document_url", "document_url": "..."}}` ou `{"type": "image_url", "image_url": "data:image/png;base64,..."}`. Provedores: Mistral e provedores customizados OpenAI-compatíveis que tenham a rota `/ocr`. O custo é por página processada.
- `POST /v1/audio/translations` (multipart, campo `file`) traduz fala em qualquer idioma para texto em inglês, como na OpenAI (`whisper-1`) e na Groq. O custo é por minuto de áudio.
- Todas as rotas acima são roteadas ([ADR 0020](../adr/0020-embeddings-e-transcricao-roteadas.md)): o `model` é resolvido como no chat (`provedor/modelo`, nome nu único ou um modelo virtual, com os fallbacks dele), nunca `auto`. Cada chamada aparece em Requests com seu tipo, tokens ou unidades (páginas, segundos) e custo, e a resposta leva `X-Thinker-Provider` e `X-Thinker-Cost-USD`.
- `GET /v1/systemone/models` lista os modelos de decisão no formato da TypeSafe, o mesmo de `GET /v1/models` para clientes TypeSafe.
- `POST /v1/messages/count_tokens` (SDK da Anthropic, Claude Code): com um modelo Claude e conexão Anthropic, o Thinker repassa à Anthropic; com `auto`, um virtual ou outro provedor, devolve uma estimativa (cerca de 4 caracteres por token).
- `GET /v1/models` responde no formato da Anthropic quando o cliente manda `anthropic-version`, e `GET /v1/models/{id}` devolve um modelo só.

- `POST /v1/extraction` tira campos tipados de um texto ou de até 4 imagens: `{"model", "state": "Invoice...", "fields": {"vendor": {"type": "text", "instructions": "..."}, "total": {"type": "number", "unit": "USD"}}}`, com `{"answers": {"vendor": {"type", "value", "span"}}}` na resposta. Vale qualquer modelo de chat da rota; tipos: `text`, `number`, `date`, `time`, `datetime`, `duration` e `list`. O que o texto não informa volta `null`. Não há nota de confiança, porque um modelo de chat não a fornece.

## Conversas guardadas, segundo plano e arquivos

O Thinker guarda o estado que a API Responses da OpenAI promete ([ADR 0021](../adr/0021-estado-no-gateway.md)). Como ele mesmo remonta o histórico, continuar uma conversa funciona em qualquer modelo, mesmo trocando de provedor no meio.

- **Continuar uma resposta.** Mande só o turno novo com `previous_response_id`, ou use `conversation` com as rotas `/v1/conversations`. Também valem `GET` e `DELETE /v1/responses/{id}`, `/input_items`, `/cancel` e `POST /v1/responses/input_tokens`.
- **O que fica guardado.** Toda resposta, menos as pedidas com `store: false`. Com os logs do harness desligados, só o que pede estado (`store: true`, `previous_response_id`, `conversation` ou `background`). O prazo é o da retenção de logs, e só a chave do mesmo harness lê.
- **Segundo plano.** `"background": true` devolve um id na hora; consulte em `GET /v1/responses/{id}` ou acompanhe com `?stream=true&starting_after=N`. Para as outras rotas, `POST /v1/async/<rota>` (por exemplo `/v1/async/chat/completions` ou `/v1/async/audio/transcriptions`) e `GET /v1/async/<rota>/{id}`. Uma tarefa em andamento se perde se o Thinker reiniciar.
- **Aviso ao terminar.** Com o cabeçalho `x-thinker-webhook: https://...`, o resultado é enviado a esse endereço. `X-Thinker-Signature` traz `sha256=` e o HMAC-SHA256 de `<X-Thinker-Timestamp>.<corpo>`, com a chave do harness como segredo. Endereços da rede interna são recusados, a menos que o servidor tenha `THINKER_WEBHOOK_ALLOW_PRIVATE=true`.
- **Compactação.** `POST /v1/responses/compact` e o item `compaction_trigger` (compactação remota do Codex) funcionam em qualquer rota. Em um modelo que não compacta sozinho, o Thinker pede um resumo; o modelo que o escreve pode ser fixado em **Settings → Conversation compaction** do harness. No Codex, ligue com `[model_providers.thinker.capabilities]` e `remote_compaction = "v2"`.
- **WebSocket.** `ws(s)://<thinker>/v1/responses` aceita o modo WebSocket da OpenAI, com a chave em `Authorization`.
- **Chat guardado.** `store: true` em `/v1/chat/completions` permite ler a conclusão depois em `GET /v1/chat/completions/{id}`.
- **Arquivos.** `POST /v1/files` (multipart, `file` e `purpose`) entrega o arquivo à primeira conexão por chave entre OpenAI, Anthropic, Mistral e xAI, ou à do campo extra `provider`. Com o cabeçalho `anthropic-version`, o formato é o da Anthropic. O pedido que citar o `file_id` vai para o provedor que ficou com o arquivo; se a rota não tiver um modelo dele, o erro é o `M307`. Cada harness só vê os arquivos que enviou.

## Voz em tempo real

O Thinker repassa sessões de voz por WebSocket e grava cada turno com tokens e custo:

| Endereço | Provedores | Formato |
| --- | --- | --- |
| `wss://SEU-THINKER/v1/realtime?model=...` | OpenAI e xAI | Realtime da OpenAI |
| `wss://SEU-THINKER/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent` | Gemini | Gemini Live |

A chave `thk_` vai em `Authorization: Bearer`, em `?key=` (Gemini) ou, no navegador, no subprotocolo `openai-insecure-api-key.thk_...`. O modelo é um `provedor/modelo`, um modelo virtual ou `auto`; a rota é escolhida na abertura da sessão e não muda depois. Não há tradução entre formatos: a rota precisa ser de um provedor que fale o formato pedido, por chave de API.

## Clientes Azure OpenAI e Cohere v2

Clientes que só sabem falar a URL da Azure OpenAI ou do rerank v2 da Cohere podem apontar para o Thinker sem adaptação:

- **Azure OpenAI.** Use a raiz do Thinker como endpoint (por exemplo `http://localhost:2099`) e a chave `thk_` como API key; ela é aceita no cabeçalho `api-key`. O Thinker atende `/openai/deployments/{deployment}/<rota>`, `/openai/v1/<rota>` e `/openai/<rota>` como a rota `/v1` correspondente (chat completions, responses, embeddings, transcrição, models). O nome do deployment é o modelo: pode ser `auto`, um modelo virtual ou `provedor/modelo` (com a barra codificada, `openai%2Fgpt-x`), e vence o `model` do corpo, como na Azure. `api-version` é aceito e ignorado. Vale para `AzureOpenAI` dos SDKs da OpenAI, `AzureChatOpenAI` do LangChain, os nodes Azure OpenAI do n8n e do Langflow, `type: azure` do Copilot CLI e conexões Azure do Open WebUI.
- **Cohere v2.** `POST /v2/rerank` responde como `POST /v1/rerank` (o corpo da v2 é um subconjunto do aceito). Aponte a URL base do cliente Cohere para a raiz do Thinker.

Em Requests, a requisição aparece com o caminho que o cliente chamou.

## Clientes nativos de Gemini, Ollama, Cohere, ElevenLabs, Mistral, Bedrock e Vertex

Um cliente feito para a API de outro fornecedor pode apontar para o Thinker sem adaptação: basta trocar o endereço e usar a chave `thk_`. A requisição é traduzida na entrada e segue o caminho de sempre, então valem modelos virtuais, `auto`, fallbacks, limites e custo, e o destino pode ser de outro fornecedor (o Gemini CLI falando com um Claude, por exemplo). O `model` é o `id` de `GET /v1/models`. Erros voltam no formato do próprio cliente.

| Cliente | Endereço base | Onde vai a chave | Rotas atendidas |
|---|---|---|---|
| Gemini (Gemini CLI, `google-genai`) | `http://localhost:2099` | `x-goog-api-key` (ou `?key=`) | `/v1beta/models/{modelo}:generateContent`, `:streamGenerateContent`, `:countTokens`, `:embedContent`, `:batchEmbedContents`, `GET /v1beta/models` |
| Ollama | `http://localhost:2099` | `Authorization: Bearer` | `/api/chat`, `/api/generate`, `/api/embed`, `/api/embeddings`, `/api/tags`, `/api/show`, `/api/version`, `/api/ps` |
| LM Studio (só a listagem) | `http://localhost:2099` | `Authorization: Bearer` | `GET /api/v1/models` |
| Cohere v2 | `http://localhost:2099` | `Authorization: Bearer` | `/v2/chat`, `/v2/embed`, `/v2/rerank` |
| ElevenLabs | `http://localhost:2099` | `xi-api-key` | `/v1/text-to-speech/{voz}` (e `/stream`), `/v1/speech-to-text` |
| Mistral | `http://localhost:2099` | `Authorization: Bearer` | `/v1/fim/completions`, além das rotas comuns de `/v1` |
| Bedrock Runtime | `http://localhost:2099` | `AWS_BEARER_TOKEN_BEDROCK` | `/model/{modelo}/converse`, `/converse-stream`, `/invoke`, `/invoke-with-response-stream` |
| Vertex AI | `http://localhost:2099/v1` | `Authorization: Bearer` | `/projects/{p}/locations/{l}/publishers/{google ou anthropic}/models/{modelo}:<operação>` |

Cada cliente também tem um prefixo próprio, para quem prefere um endereço por fornecedor: `/gemini`, `/ollama`, `/lmstudio`, `/cohere`, `/elevenlabs`, `/mistral`, `/bedrock`, `/vertex` e `/anthropic` (`http://localhost:2099/anthropic/v1/messages` é o mesmo que `/v1/messages`).

Gemini CLI:

```sh
export GOOGLE_GEMINI_BASE_URL=http://localhost:2099
export GEMINI_API_KEY=thk_SUA_CHAVE
gemini --model meu-modelo-virtual
```

No Gemini CLI, `auto` é um apelido resolvido pelo próprio CLI para modelos do Google; para deixar o Thinker escolher, use o nome de um modelo virtual.

O que não passa na tradução:

- **Gemini e Vertex.** Ferramentas que só o Google executa (busca, contexto de URL, execução de código), `safetySettings`, `cachedContent`, `candidateCount` e `topK` são ignorados. Vídeo e arquivos da Files API são recusados com 400. Não há Live nem Interactions.
- **Ollama.** Opções do runner local (`num_ctx`, `keep_alive`, `mirostat`…), `template`, `raw` e `context` são ignoradas. `/api/ps` responde uma lista vazia, porque o Thinker não carrega modelos. Em `/api/show`, `vision` e `thinking` só aparecem quando o catálogo confirma.
- **Cohere.** `documents` vira contexto para o modelo, sem as citações. `embedding_types` aceita `float` e `base64`.
- **ElevenLabs.** Das configurações de voz só `speed` é usada. `output_format` aceita `mp3_*`, `opus_*`, `wav_*` (a taxa de amostragem é a do provedor) e `pcm_24000`. A transcrição devolve o texto, sem tempos por palavra.
- **Bedrock.** A chave vai como bearer token; assinatura SigV4 não é aceita. `invoke` aceita só corpos do Claude (Messages); para outros modelos, use `converse`. `guardrailConfig` e `cachePoint` são ignorados (o Thinker já marca o cache do Claude).

Prefira o cabeçalho à chave em `?key=`: o Thinker tira a chave do endereço antes de gravar ou registrar qualquer coisa, mas um proxy reverso na frente dele pode guardá-la no próprio log.

## Escolher um modelo virtual

Um [modelo virtual](provedores-e-roteamento.md#modelos-virtuais) é um nome que você cria no harness (por exemplo `deepseek/flash`) e que o Thinker roteia pela cadeia dele. Em qualquer harness, ele entra no mesmo lugar do `auto`:

| Harness | Onde colocar o nome |
| --- | --- |
| Claude Code | `"model"` em `~/.claude/settings.json`, ou `/model <nome>` na sessão. |
| Codex | `model` em `~/.codex/config.toml`. |
| OpenCode | A chave `model` (`thinker/<nome>`) e uma entrada em `providers.thinker.models` (a configuração do dashboard já inclui todos). |
| OpenClaw | `agents.defaults.model.primary` (`thinker/<nome>`) e uma entrada em `models` (o trecho do dashboard já inclui todos). |
| Hermes | `default` em `config.yaml`. |
| Nanobot | `agents.defaults.model` em `~/.nanobot/config.json`. |
| Agent Pi | Uma entrada em `providers.thinker.models` de `models.json` (o trecho do dashboard já inclui todos); depois `/model thinker/<nome>`. |
| Copilot CLI | Uma entrada em `models` de `providers.json`; depois `copilot --model thinker/<nome>`. |
| DeepSeek Harness | Uma entrada em `models` do plugin, nas duas rotas. |
| Claude Desktop | Uma entrada em `inferenceModels`. |
| Craft Agent | A lista de modelos da conexão. |
| Open WebUI, Langflow, Nod | Aparecem sozinhos, porque vêm de `GET /v1/models` (no Nod, depois de recarregar a lista). |
| Chatwoot | O campo OpenAI Model do Captain. |
| SDKs, LangChain, n8n, Zapier, cURL | O parâmetro `model` da chamada. |

Exemplo no Claude Code:

```json
{
  "model": "deepseek/flash",
  "env": {
    "ANTHROPIC_BASE_URL": "http://localhost:2099",
    "ANTHROPIC_AUTH_TOKEN": "thk_SUA_CHAVE"
  }
}
```

Nos harnesses que listam os modelos pelo seletor (por exemplo o seletor de modelos de um editor), o nome aparece sozinho, porque vem de `GET /v1/models`. Os assistentes do dashboard já mostram os virtuais ativos ao lado de `auto` e explicam isso.

`GET /v1/models` devolve, para a chave do harness, nesta ordem:

1. `auto`;
2. os virtuais **ativos** do harness, na ordem do dashboard;
3. os modelos reais. Um modelo real com o mesmo ID de um virtual ativo (sem diferenciar maiúsculas) fica de fora, porque o virtual o [sombreia](provedores-e-roteamento.md#sombreamento-de-ids-reais).

```json
{ "id": "deepseek/flash", "object": "model", "created": 0, "owned_by": "thinker", "context_length": 128000 }
```

`auto` e os virtuais trazem `context_length`, a **menor** janela de contexto entre as rotas que podem atendê-los agora, para o cliente não estourar o contexto no modelo mais curto da cadeia. O campo é omitido quando a janela de alguma rota é desconhecida. Eles não trazem `capabilities`, `cost` nem metadados de rota, mesmo com `?capabilities=true` ou `?cost=true`, porque o modelo concreto muda conforme a disponibilidade. Os modelos reais não trazem `context_length`. Cada chave só vê os virtuais do próprio harness.

### Listagem de modelos

Em **Configurações** de cada harness, a opção **Listagem de modelos** decide o que `GET /v1/models` mostra:

| Opção | O que aparece |
|---|---|
| **Fechada** | Só `auto` e os virtuais ativos. |
| **Restrita** | `auto`, os virtuais ativos e os modelos reais ligados a eles por roteamento e fallback: a cadeia do Default, que o `auto` usa, e as rotas de cada virtual, incluindo a cadeia do Default quando ele continua no Default. |
| **Aberta** (padrão) | Todos os modelos disponíveis. |

A aba **Modelos** do harness, ao lado de **Roteamento**, mostra essa mesma lista, na mesma ordem e já com a listagem e o sombreamento aplicados, em uma tabela com tipo (auto, virtual ou modelo), provedor, janela de contexto, preço de entrada e saída por milhão de tokens e detalhes: para um virtual, o modelo principal, os fallbacks, se continua no `auto` e se responde por stream; para um modelo real, as capacidades. Os preços de `auto` e dos virtuais aparecem como "Varia", porque dependem do modelo que atender. Pela API do dashboard, a lista sai em `GET /api/v1/routing/:agente/model-list`.

A opção só muda a lista. Um harness ainda pode pedir pelo nome um modelo que não aparece nela.

## Servidor MCP

O Thinker expõe um servidor MCP remoto em `/api/v1/mcp` (OAuth 2.1), com ferramentas `thinker_*` para gerenciar harnesses, provedores e roteamento. Ele exige `BETTER_AUTH_URL` em HTTPS (ou localhost); veja [Instalação](instalacao-docker.md#porta-e-acesso-pela-rede).
