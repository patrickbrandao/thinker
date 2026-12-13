---
id: harness-antigravity
categoria: harness
entidade: Google Antigravity
agente: harness-antigravity
thinker_ids: [antigravity]
revisado_em: 2026-12-13
versao_observada: App 2.40.0 (2026-12-11); CLI `agy` 1.5.16 (2026-11-24); IDE 2.10.0 (2026-12-04)
---

# Google Antigravity (harness)

Especificação mantida pelo agente `harness-antigravity` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- **Viável, por um caminho oficial.** O Google documenta o "Antigravity Enterprise Gateway": o App, a CLI `agy` e as extensões de IDE mandam toda a inferência para uma URL própria, com chave do gateway e **sem login Google**.
- Dois protocolos, à escolha: `genai` (Gemini nativo em `/v1beta/models/...`, o padrão) e `openai` (`POST /v1/chat/completions`). JetBrains e Zed só aceitam `genai`.
- **Com `openai`, o Thinker atual já tem a rota necessária.** Para App, CLI, VS Code e Visual Studio falta testar e documentar.
- **Com `genai`, o Thinker em `main` não atende.** Não há rota de entrada Gemini em `c50075c1`; `/v1beta/...` só existe como chamada de saída. A entrada nativa está pronta em branch não publicado (`97990aef`, já juntado em `responses-state`) e cobre quase tudo.
- O que falta nos dois casos: responder `200 {}` à telemetria `POST /v1beta:*`.
- Gateway remoto precisa de **HTTPS**.
- O `/v1/antigravity` do OmniRoute e o `/antigravity/code-assist` da LiteLLM servem a outra coisa: usar a **assinatura Google** pelo protocolo interno do Cloud Code. Esse repasse já foi recusado no Thinker (P12 em [comunidade LiteLLM](../../referencia/litellm/comunidade.md)) e não é necessário aqui.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Google Cloud: conectar ao gateway | <https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/connect-enterprise-gateway> | atualizada 2026-12-10 |
| Google Cloud: implantar o gateway (contrato das rotas) | <https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/deploy-enterprise-gateway> | atualizada 2026-12-10 |
| Versões | <https://antigravity.google/api/releases.json> | App 2.40.0, IDE 2.10.0, CLI 1.5.16, VS Code 1.14.0, JetBrains, Zed e Xcode 1.5.0, SDK 0.1.24 |
| Changelog | <https://antigravity.google/changelog> | CLI até 1.5.16 |
| CLI: instalação, referência e settings | <https://antigravity.google/docs/install/?tab=cli>, <https://antigravity.google/docs/cli/reference/> | lidas 2026-12-13 |
| Modelos e chave própria | <https://antigravity.google/docs/models/> | lida 2026-12-13 |
| SDK | <https://antigravity.google/docs/sdk/authentication/>, <https://antigravity.google/docs/sdk/local-models/> | 0.1.24 |
| LiteLLM, docs do modo gateway | <https://docs.litellm.ai/docs/integrations/antigravity_gateway.md> | 2026-12-11 (v1.114.0+) |
| LiteLLM, fonte | <https://github.com/BerriAI/litellm/tree/d143aad4a62cc616f050c98d46cc8c22f2dbdbb0> | `d143aad4` (2026-12-13) |
| OmniRoute, fonte | <https://github.com/cheaper-inference/OmniRoute/blob/9a00b7035317afc51eea6d4d127b18cb1256b639/src/app/api/v1/antigravity/route.ts> | `9a00b703` (2026-12-13) |

## Contrato

### Formas de apontar para outro servidor

| Caminho | Clientes | Protocolo | Situação |
|---|---|---|---|
| Enterprise Gateway (`AGY_LLM_GATEWAY_*` ou `admin_settings.json`) | App, CLI, VS Code, Visual Studio, JetBrains, Zed | `genai` ou `openai` | oficial; é o caminho para o Thinker |
| Chave Gemini com `GOOGLE_GEMINI_BASE_URL` | só CLI (e SDK) | Gemini nativo | oficial |
| SDK Python `LocalOpenAIAgentConfig(base_url=...)` | apps próprios | Chat Completions | oficial; não repassa chave, então não serve para o Thinker |
| `CLOUD_CODE_URL` ou interceptação de DNS/TLS | CLI, IDE | Cloud Code `v1internal` | não documentado; exige conta Google; recusado (P12) |

### Enterprise Gateway: versões

App 2.15.0+, CLI 1.2.15+ (macOS arm64 e Linux x86_64), VS Code e Visual Studio pela CLI 1.2.15+, servidor ACP (JetBrains e Zed) 1.3.0+. A versão web não suporta. A IDE Antigravity separada (2.10.0) não aparece na tabela de suporte: não verificado.

### Enterprise Gateway: configuração

| Variável | Obrigatória | Conteúdo |
|---|---|---|
| `AGY_LLM_GATEWAY_URL` | sim | URL HTTPS da raiz do gateway, sem `/v1` |
| `AGY_LLM_GATEWAY_API_KEY` | sim | chave emitida pelo gateway |
| `AGY_LLM_GATEWAY_WIRE_PROTOCOL` | não | `genai` (padrão) ou `openai` |
| `AGY_LLM_GATEWAY_MODELS` | não | ids permitidos, separados por vírgula |
| `AGY_LLM_GATEWAY_HEADERS` | não | `CHAVE: VALOR`, separados por vírgula ou linha |
| `AGY_LLM_GATEWAY_CA_CERT` | não | caminho do certificado raiz |

- Precedência: `admin_settings.json`, depois ambiente, depois `~/.antigravity/settings.json`. O arquivo do admin fica em `/Library/Application Support/Antigravity/` (macOS), `/etc/antigravity/` (Linux) ou `%ProgramData%\Antigravity\` (Windows).
- Chaves do JSON: `gateway.{enabled,url,apiKey,wireProtocol,customHeaders}`, `caCertPath`, `models.{defaultModelId, list:[{modelId}]}`.
- App aberto pelo Dock não lê variáveis do shell: usar o arquivo.
- JetBrains e Zed: só `genai`, mais `{"auth":{"type":"gateway"}}` em `~/.gemini/antigravity-acp/settings.json` e as variáveis no `acp.json` da IDE ou nas settings do Zed. Com `openai` a sessão falha ao conectar.
- HTTPS é obrigatório para gateway remoto desde a CLI 1.5.5 (changelog). Se `http://localhost` passa não é documentado.

### CLI com chave Gemini e URL própria

Em `~/.gemini/antigravity-cli/settings.json`, `{"modelProvider": "gemini"}`; no ambiente, `GEMINI_API_KEY` e `GOOGLE_GEMINI_BASE_URL`. O App não aceita URL própria nesse modo. `customModelsConfig.customModels[]` acrescenta modelos ao `/model`, com `modelName` no formato `gemini-api://<base_url>/models/<modelo>` e `label` opcional. A chave deve ir em `x-goog-api-key`, como na Gemini API (não confirmado).

### Seleção de modelo

- Os modelos vêm de `AGY_LLM_GATEWAY_MODELS` ou `models.list`; cada `modelId` precisa ser um id servido pelo gateway.
- O servidor ACP 1.4.0 (2026-10-12) trouxe descoberta dinâmica dos modelos do gateway (changelog). A rota não é documentada; `GET /v1beta/models` é a suposição natural (não confirmado).
- Todos os exemplos oficiais usam ids Gemini, e a LiteLLM também orienta escolher um modelo Gemini. A LiteLLM aceita apelido livre (`gemini-team`), sinal de que o id é opaco. Se ids como `auto` ou um virtual aparecem no seletor não foi verificado.
- O gateway responde 404 quando o modelo não existe.

### Cabeçalhos e sessão

- `Authorization: Bearer <chave>`, `User-Agent: antigravity/<versão> (aidev_client; auth_method=gateway)` e `X-Goog-Api-Client`.
- Cabeçalhos próprios por `customHeaders` ou `AGY_LLM_GATEWAY_HEADERS`: dá para fixar `x-session-key`, por máquina e não por conversa.
- Nenhum cabeçalho de sessão documentado.

### Outros endpoints

- Telemetria: o gateway deve responder `200` com `{}` a `POST /v1beta:*`. O corpo não é documentado. A página não diz se o cliente também a envia com `openai`.
- Nada de cota ou conta Google nesse modo.

### Erros e retentativas

- SSE sem buffer: cada chunk deve sair na hora.
- O gateway deve tolerar requisições longas: a página pede limite de pelo menos 60 minutos.
- Erros no formato `{error:{code,message,status}}` em `genai`. A política de retentativa não é documentada.

### Snippet de setup do Thinker

Não existe no Thinker. Com o `main` atual (App, CLI, VS Code, Visual Studio):

```bash
export AGY_LLM_GATEWAY_URL="https://SEU_DOMINIO"
export AGY_LLM_GATEWAY_API_KEY="thk_SUA_CHAVE"
export AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai"
export AGY_LLM_GATEWAY_MODELS="auto"
agy
```

Depois de G1, basta remover `AGY_LLM_GATEWAY_WIRE_PROTOCOL` para usar `genai`, o que também atende JetBrains e Zed.

### Formato na rede

#### POST /v1beta/models/{id}:streamGenerateContent?alt=sse e :generateContent (diferenças em relação a Gemini)

Base: [Gemini](../api/api-gemini.md#formato-na-rede). O gateway também deve aceitar `POST /v1beta1/projects/{projeto}/locations/{região}/publishers/google/models/{id}:(stream)generateContent`, com o mesmo corpo.

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `contents`, `generationConfig`, `safetySettings`, `systemInstruction`. Autenticação em `Authorization: Bearer`, não em `x-goog-api-key` | doc <https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/deploy-enterprise-gateway> (2026-12-10) | não verificado em produção |
| Resposta e stream | Igual à base, SSE `data:` sem buffer | doc idem (2026-12-10) | não verificado em produção |
| Uso | `usageMetadata` da base; nada específico documentado | doc idem (2026-12-10) | não verificado em produção |
| Ferramentas | `functionDeclarations` da base. O changelog cita correções de ferramentas via gateway na CLI 1.5.6, sem detalhar | doc <https://antigravity.google/changelog> (2026-12-13) | não verificado em produção |
| Raciocínio | Partes de pensamento e `thoughtSignature` da base. A CLI 1.5.6 ganhou controle de circulação de pensamentos para modelos de gateway, sem detalhar | doc <https://antigravity.google/changelog> (2026-12-13) | não verificado em produção |
| Erro | 404 para modelo indisponível | doc <https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/deploy-enterprise-gateway> (2026-12-10) | não verificado em produção |

#### POST /v1beta:* (telemetria)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Métrica em segundo plano; nome do método e corpo não documentados | doc idem (2026-12-10) | não verificado em produção |
| Resposta | `200` com `{}` | doc idem (2026-12-10) | não verificado em produção |

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

Base: [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede).

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido, resposta, ferramentas, raciocínio, erro | Nenhuma diferença documentada. A página só fixa rota e protocolo | doc <https://docs.cloud.google.com/gemini/enterprise/docs/ai-developer-tools/deploy-enterprise-gateway> (2026-12-10) | não verificado em produção |

#### Referência: envelope do Cloud Code (assinatura, fora de escopo)

`POST /v1internal:streamGenerateContent?alt=sse` com `{model, project, request:{contents, systemInstruction, tools, generationConfig}}` e resposta `{response:{candidates, usageMetadata}}`. É o que o `/v1/antigravity` do OmniRoute recebe, alimentado por uma ponte que intercepta os domínios `cloudcode-pa.googleapis.com` na máquina do usuário. Protocolo detalhado em [sub-gemini](../assinatura/sub-gemini.md).

## Como o Thinker implementa hoje

Estado em `c50075c1` (igual a `origin/main` em 2026-12-13).

- Protocolo `openai`: `POST /v1/chat/completions` (`packages/backend/src/routing/proxy/proxy.controller.ts:886`) com `Authorization: Bearer` (`packages/backend/src/otlp/guards/agent-key-auth.guard.ts:192-243`). A rota e a autenticação batem com o contrato; nunca testado com o cliente.
- Protocolo `genai`: **sem rota de entrada**. Os controllers do proxy são `@Controller('v1')` (`proxy.controller.ts:308`) e os de decisões; `POST /v1beta/models/...` cai no 404 de `spa-fallback.filter.ts`. As ocorrências de `/v1beta` no código são chamadas de saída (`provider-endpoints.ts:662-665,829-830,944-945`).
- `x-goog-api-key` não é aceito como chave do Thinker (`agent-key-auth.guard.ts:198-200` lê `authorization`, `x-api-key` e `api-key`).
- Plataforma `antigravity` não existe em `packages/shared/src/agent-type.ts:24-48`; sem snippet nem guia.
- Tempo: o stream não tem teto de duração total. O limite de 180 s (`PROVIDER_TIMEOUT_MS`, `provider-client.ts:190-194`) vale só até a resposta começar (`:1230-1238,1289`), e há um limite de 180 s sem nenhum dado (`stream-writer.ts:66`). Sem stream, os 180 s valem para a chamada inteira, abaixo dos 60 minutos pedidos.

**Em branch, não publicado** (`97990aef` "native Gemini, Ollama, Cohere v2...", contido em `responses-state`; lido em 2026-12-13, pode mudar até chegar a `main`):

| Exigência do Antigravity | No branch |
|---|---|
| `:generateContent`, `:streamGenerateContent?alt=sse` em `/v1beta/models/{id}` | sim (`routing/protocols/gemini.ts`, `googleOperation` e `matchGemini`) |
| Caminho longo `/v1beta1/projects/.../publishers/google/models/{id}` | sim (`routing/protocols/vertex.ts`, `VERTEX_PATH`) |
| `Authorization: Bearer` e `x-goog-api-key` | sim (`API_KEY_HEADERS` no guard) |
| `GET /v1beta/models` | sim |
| Erro em formato Google | sim (`geminiError`) |
| `functionCall` / `functionResponse`, `thoughtSignature`, pensamentos | sim |
| `POST /v1beta:*` com `200 {}` | sim (`routing/protocols/gemini.ts`, `TELEMETRY_PATH`), só com chave válida e sem gravar requisição |

Pontos no código:

- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/otlp/guards/agent-key-auth.guard.ts`
- `packages/backend/src/common/filters/spa-fallback.filter.ts`
- `packages/backend/src/common/middleware/proxy-path-aliases.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | Sem entrada Gemini nativa em `main`: o protocolo padrão (`genai`) recebe 404, e JetBrains e Zed não têm alternativa. Resolvida quando a entrada do branch `97990aef` for publicada, com o caminho longo `/v1beta1/projects/...` e a chave em `x-goog-api-key`. | backend-dev | — | resolvida (`routing/protocols/gemini.ts`, `vertex.ts`) |
| G2 | degradação | `POST /v1beta:*` (telemetria) recebe 404; o contrato pede `200 {}`. Também falta no branch. Responder sem gravar requisição, sem custo e só com chave válida. O efeito do 404 no cliente não é documentado. | backend-dev | — | resolvida (`routing/protocols/gemini.ts`, `TELEMETRY_PATH`) |
| G3 | oportunidade | Sem plataforma `antigravity`, snippet nem guia. O guia precisa cobrir HTTPS, o arquivo de configuração para o App aberto pelo Dock e `genai` obrigatório em JetBrains e Zed. Reconhecer `User-Agent: antigravity/` no `caller-classifier.ts`. | frontend-dev | — | aberta |
| G4 | oportunidade | Testar `AGY_LLM_GATEWAY_WIRE_PROTOCOL=openai` com o Thinker atual, incluindo `auto` e um modelo virtual no seletor. Se passar, há suporte só com documentação. | qa-docker | — | aberta |

Capturas que faltam, todas só possíveis com a CLI instalada pelo mantenedor: uma tarefa com ferramentas em `openai` e outra em `genai`, a chamada de telemetria, a descoberta de modelos do servidor ACP e a resposta a um modelo inexistente.

## Histórico

- 2026-12-13: dossiê criado. Contrato do Enterprise Gateway lido nas páginas do Google Cloud; comparação com LiteLLM e OmniRoute pelo código. Constatado que a entrada Gemini nativa do Thinker ainda não está em `main`. Nenhuma chamada ao vivo.
