---
id: harness-zapier
categoria: harness
entidade: Zapier
agente: harness-zapier
thinker_ids: [zapier]
revisado_em: 2026-12-09
versao_observada: help center Zapier 2026-12-09 (artigos atualizados até 2026-12-04); Zapier é SaaS, sem versão
---

# Zapier (harness)

Especificação mantida pelo agente `harness-zapier` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

## Resumo

- Identificação: o harness é o **Zapier** (zapier.com, SaaS de automação). Zapier é **fechado e hospedado**: não há repositório do cliente; a verdade é o help center (`help.zapier.com`) e os docs da Plataforma (`docs.zapier.com`). Tudo abaixo vem de documentação; relatos de comunidade estão marcados `(não confirmado)`.
- **Nenhum app de IA nativo do Zapier aceita Base URL personalizada** (conferido de novo em 2026-12-09). O app ChatGPT (OpenAI) conecta só com API key (+ Organization ID); o AI by Zapier tem modelos embutidos e BYOK só para provedores fixos; os apps diretos (OpenRouter, Groq, DeepSeek, Mistral, xAI etc.) usam a chave do próprio provedor. O Zapier **não é um cliente OpenAI-compatível apontável para um gateway**.
- Dois caminhos genéricos alcançam o Thinker, ambos com `POST /v1/chat/completions` montado à mão:
  1. **Webhooks by Zapier > Custom Request** (todos os planos): chave `thk_` digitada em Headers de cada Zap. É o que o guia do Thinker ensina.
  2. **API by Zapier > API Request** (beta, novo, só planos pagos): a chave fica numa conexão reutilizável (`Static Headers`), com `Domain filter` e `Test URL`. Não coberto pelo Thinker (G4, #713).
- Restrições comuns: Thinker em **URL pública** (execução na nuvem do Zapier), **30 s** por ação (sem `stream`, modelo rápido), payload até 5 MB.
- Sem cabeçalho de sessão; só `x-session-key` fixo posto pelo usuário. `User-Agent` padrão `Zapier` `(não confirmado)`; o Thinker classifica como `unknown` (G3, #709).

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Zapier help center (semente confirmada) | <https://help.zapier.com> | 2026-12-09 |
| Send webhooks in Zaps (Webhooks by Zapier) | <https://help.zapier.com/hc/en-us/articles/8496326446989-Send-webhooks-in-Zaps> | atualizado 2026-12-01 |
| How to get started with API by Zapier (conexões) | <https://help.zapier.com/hc/en-us/articles/44391660158733> | atualizado 2026-12-01 |
| Send API requests in Classic Zaps (API by Zapier) | <https://help.zapier.com/hc/en-us/articles/44391650357005> | atualizado 2026-12-01 |
| Troubleshooting API by Zapier | <https://help.zapier.com/hc/en-us/articles/44391666408077> | atualizado 2026-06-29 |
| ChatGPT (OpenAI) on Zapier | <https://help.zapier.com/hc/en-us/articles/14860148802829-How-to-get-started-with-ChatGPT-OpenAI-on-Zapier> | atualizado 2026-12-04 |
| Use your own AI accounts in Zapier (Enterprise) | <https://help.zapier.com/hc/en-us/articles/44335174141581-Use-your-own-AI-accounts-in-Zapier> | atualizado 2026-11-16 |
| Which AI models can you automate on Zapier? (blog) | <https://zapier.com/blog/ai-models-on-zapier/> | atualizado 2026-11 |
| Timeouts de ação (Plataforma) | <https://docs.zapier.com/platform/build/troubleshoot-action-timeouts> | 2026-12-09 (sem data na página) |
| Static IP para Zapier | <https://help.zapier.com/hc/en-us/articles/15406083674509-Use-a-static-IP-address-to-connect-to-Zapier> | 2026-11-03 (não relido) |
| Zapier MCP (Zapier como servidor MCP) | <https://docs.zapier.com/mcp/get-started/connect> | 2026-11-03 (não relido; fora do escopo do gateway) |
| Comunidade: User-Agent do Webhooks | <https://community.zapier.com/code-webhooks-52/how-to-change-user-agent-in-header-10938> | lido 2026-12-09 (não confirmado) |

Descartada: integração Helicone x Zapier (exemplo de terceiro, sem informação nova sobre o Zapier).

## Contrato

### Configuração do gateway

- **Apps nativos de IA:** sem campo de URL base.
  - ChatGPT (OpenAI): API Key + Organization ID opcional (help, 2026-12-04). Ações recomendadas agora usam a **Responses API** (Conversation, Analyze Images, Analyze Text, Extract Structured Data); as de Chat Completions viraram "Legacy". Há uma ação avançada **API Request** que reusa a autenticação da conexão, mas presa ao domínio do app (filtro de domínio por conexão; não serve para apontar ao Thinker, `(não confirmado)` para este app especificamente). Ações de Assistants API param em 2026-08-26.
  - AI by Zapier: modelos embutidos cobrados em tasks (OpenAI, Anthropic, Google, Moonshot, Z.ai, Meta, DeepSeek) ou BYOK com OpenAI, Anthropic, Google, Azure OpenAI e Amazon Bedrock (blog, 2026-11). Sem endpoint custom.
  - Apps diretos: Gemini (Vertex), DeepSeek, Grok, Mistral, OpenRouter, Groq, AssemblyAI, Bedrock, Azure OpenAI (blog, 2026-11).
- **Admin Center (Enterprise) "Use your own AI accounts":** só AWS Bedrock (Vertex e Foundry ainda não); vale para Agents e Knowledge (help, 2026-11-16). Sem endpoint custom.
- **Webhooks by Zapier > Custom Request:** URL, método, Headers e Data (corpo bruto enviado sem reformatar; validar o JSON antes). Se Data ficar vazio, o Zapier manda todos os campos do passo anterior (help, 2026-12-01). O `Content-Type: application/json` deve ser posto à mão em Headers `(não confirmado em doc; a página manda escolher o tipo de payload)`. Para o Thinker: `POST https://<host>/v1/chat/completions` com `Authorization: Bearer thk_...`.
- **API by Zapier > API Request (beta, Professional/Team/Enterprise, app premium):**
  - Conexão com auth `None`, `Static Headers (API key)` (pares `Nome: valor` por linha), `Query Parameter (API key)` ou `OAuth2`; campos `Domain filter` (lista por vírgula, aceita `*.dominio`) e `Test URL` opcional que deve responder 2xx com credencial válida (help 44391660158733, 2026-12-01).
  - Ação: método (GET/POST/PUT/PATCH/DELETE), URL completa (precisa casar o Domain filter, senão "Domain not allowed"), query params, Headers extras (auth vem da conexão), Body JSON; `Content-Type: application/json` é posto automaticamente quando o corpo é JSON válido (help 44391650357005, 2026-12-01).
  - Para o Thinker: conexão Static Headers `Authorization: Bearer thk_...`, Domain filter = host do Thinker, Test URL `https://<host>/v1/models`; ação POST `/v1/chat/completions`.
- **App privado (Plataforma CLI):** possível, custo de manutenção alto; não avaliado.
- **Alcance de rede:** nuvem do Zapier (AWS us-east-1). Plano pago pode usar IP estático (`44.214.195.64/28`, `18.246.81.208/28`, lido em 2026-11-03). `localhost`/LAN inalcançável sem túnel.

### Seleção de modelo

- Nos caminhos Webhooks e API by Zapier, `model` é uma string do corpo: `auto` ou um modelo virtual do Thinker. O Zapier não chama `GET /models` (exceto se o usuário puser `/v1/models` como Test URL da conexão API by Zapier).

### Cabeçalhos e sessão

| Cabeçalho | Valor | Quando |
|---|---|---|
| `User-Agent` | `Zapier` (valor nu) `(não confirmado: comunidade)`; um `User-Agent` com essa capitalização em Headers substitui o padrão | Webhooks by Zapier; API by Zapier não verificado |
| `Authorization` | `Bearer thk_...` | Headers (Webhooks) ou conexão Static Headers (API by Zapier) |
| `Content-Type` | posto pelo usuário (Webhooks) ou automático `application/json` (API by Zapier) | sempre que há corpo |
| `x-session-key` | fixo por Zap, se o usuário puser | opcional |

- Não há id de sessão, de Zap nem de execução no tráfego. Mapear valor dinâmico em Headers `(não confirmado)`.

### Outros endpoints

- Nenhum além do POST configurado. Exceção opcional: `Test URL` da conexão API by Zapier (GET) ao criar/validar a conexão.

### Recursos usados

- Só o que o usuário puser no corpo (`messages`, `temperature`, `response_format`, `tools`), sem laço de ferramentas: o Zapier não executa `tool_calls`. A resposta vira campos parseados para o passo seguinte; SSE não é tratado, então `stream` deve ficar desligado.
- Limite de **30 s** por ação, inalterável; erro no editor "The app did not respond in-time" (docs Plataforma, lido 2026-12-09).
- Payload máximo de 5 MB nas ações de webhook (help, 2026-12-01).

### Erros e retentativas

- 4xx/5xx fazem o passo falhar; o corpo de erro aparece no Zap History. O troubleshooting do API by Zapier sugere passo Delay para 429 e retentativa manual para 500/502/503; nenhuma retentativa automática documentada para esses apps (help 44391666408077, 2026-06-29). Autoreplay depende do plano `(não confirmado)`.

### Snippet de setup do Thinker

- Webhooks Custom Request: o snippet e o guia atuais estão corretos (POST, URL pública `/v1/chat/completions`, `Authorization`, `Content-Type`, `x-session-key` opcional, sem `stream`, ler `choices[0].message.content`).
- Falta a alternativa API by Zapier para planos pagos (G4).

### Formato na rede

O Zapier fala [OpenAI Chat Completions](../api/api-openai.md#formato-na-rede) só porque o usuário monta o corpo à mão; não há cliente que gere ou exija campos próprios.

#### POST /v1/chat/completions (diferenças em relação a OpenAI Chat Completions)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Corpo JSON livre digitado pelo usuário, enviado sem reformatar (Webhooks) ou validado como JSON (API by Zapier). Mínimo: `{model, messages}`. Nenhum campo extra, `metadata` ou cabeçalho de sessão do próprio Zapier. Valores mapeados de passos anteriores podem quebrar o JSON (aspas) | doc https://help.zapier.com/hc/en-us/articles/8496326446989 (2026-12-09); doc https://help.zapier.com/hc/en-us/articles/44391650357005 (2026-12-09) | não verificado em produção |
| Resposta | Exige JSON não-stream; o Zapier expõe os campos parseados (ex. `choices[0].message.content`) ao passo seguinte. Ignora campos desconhecidos | doc https://help.zapier.com/hc/en-us/articles/8496326446989 (2026-12-09) | não verificado em produção |
| Uso | n/a (o Zapier não lê `usage`) | — | não verificado em produção |
| Stream | Não suportado: `stream` deve ser omitido/`false`; resposta precisa terminar em 30 s | doc https://docs.zapier.com/platform/build/troubleshoot-action-timeouts (2026-12-09) | não verificado em produção |
| Ferramentas | Só se o usuário puser `tools`; `tool_calls` chegam como dados, sem execução nem segundo turno | doc (inferência das páginas acima, 2026-12-09) | não verificado em produção |
| Raciocínio | n/a | — | não verificado em produção |
| Erro | Qualquer 4xx/5xx falha o passo; o corpo (`error.message`) aparece no Zap History; sem retentativa automática | doc https://help.zapier.com/hc/en-us/articles/44391666408077 (2026-12-09) | não verificado em produção |

## Como o Thinker implementa hoje

Estado conferido no código em 2026-12-09:

- Registro: id `zapier` (`packages/shared/src/agent-type.ts:32`), superfície `chat_completions` (`:86`), rótulo `Zapier` (`:115`), categoria `automation` (`:138`), ícone `/icons/zapier.svg` (`:151`).
- Endpoint: `POST /v1/chat/completions` (`packages/backend/src/routing/proxy/proxy.controller.ts:645`); stream só se `body.stream === true` (`:694`); `GET /v1/models` existe (`:318`) e serviria de Test URL.
- Sessão: `x-session-key` lido em `packages/backend/src/routing/proxy/harness-session.ts:5`; sem ele, sessão `default`.
- Classificação: `classifyCaller` não tem regra para `Zapier` e devolve `sdk: 'unknown'` (`packages/backend/src/routing/proxy/caller-classifier.ts:154`); o padrão de UA nu já existe para o Nod (`:129`).
- Snippet: `getZapierSnippet` com Webhooks Custom Request, `Authorization`, `Content-Type`, `x-session-key` opcional, aviso de 30 s e sem stream (`packages/shared/src/setup-snippets.ts:528-546`, registrado em `:565`); teste em `packages/shared/__tests__/setup-snippets.spec.ts:115-125`.
- Guia: `ZapierSetup` (Method, URL, Authorization, Content-Type, corpo, dica de `x-session-key`) em `packages/frontend/src/components/ZapierSetup.tsx`, ligado em `packages/frontend/src/components/SetupStepAddProvider.tsx:154-155`; textos em `packages/frontend/src/i18n/locales/{en,pt-BR}/harnesses.ts` (chaves `zapier`, `zapierBody`, `zapierSession`).
- Docs: seção "Zapier" em `docs/usuario/conectar-harnesses.md:386-397` e `:456`, `:486`. Nenhuma menção a API by Zapier.

Pontos no código:

- `packages/shared/src/agent-type.ts`
- `packages/shared/src/setup-snippets.ts`
- `packages/shared/__tests__/setup-snippets.spec.ts`
- `packages/backend/src/routing/proxy/proxy.controller.ts`
- `packages/backend/src/routing/proxy/harness-session.ts`
- `packages/backend/src/routing/proxy/caller-classifier.ts`
- `packages/frontend/src/components/ZapierSetup.tsx`
- `packages/frontend/src/components/SetupStepAddProvider.tsx`
- `packages/frontend/src/i18n/locales/en/harnesses.ts`, `pt-BR/harnesses.ts`
- `packages/frontend/tests/components/HarnessGuides.test.tsx`
- `docs/usuario/conectar-harnesses.md`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | Sem snippet, guia nem seção de docs do Zapier. | frontend-dev, docs-ptbr | [#391](https://github.com/patrickbrandao/thinker/issues/391) | resolvida em #463 (`f0b19a6d`) |
| G2 | degradação | Sem cabeçalho de sessão; só `x-session-key` fixo em Headers. | frontend-dev | [#380](https://github.com/patrickbrandao/thinker/issues/380) | resolvida em #463 (snippet e guia com `x-session-key`) |
| G3 | oportunidade | O Webhooks envia `User-Agent: Zapier` (comunidade, não confirmado); `classifyCaller` devolve `unknown` (`caller-classifier.ts:154`). Sugestão: casar `^zapier$` (case-insensitive) e devolver `sdk: 'zapier'`, como o Nod. | backend-dev | [#709](https://github.com/patrickbrandao/thinker/issues/709) | aberta |
| G4 | oportunidade | API by Zapier (beta, planos pagos) guarda a chave numa conexão `Static Headers` com Domain filter e Test URL, sem expô-la no Zap; o guia e o snippet só ensinam Webhooks. Sugestão: acrescentar a alternativa (Test URL `/v1/models`). | frontend-dev, docs-ptbr | [#713](https://github.com/patrickbrandao/thinker/issues/713) | aberta |

## Histórico

- 2026-11-03: primeira revisão completa, só documentação pública (sem acesso ao código do Zapier). Identidade do harness confirmada; conclusão central: nenhum app de IA nativo aceita Base URL, só Webhooks Custom Request ou app privado. Lacunas G1 a G3; G1 aberta como #391, G2 vinculada a #380.
- 2026-12-09: revisão periódica (corte 2026-11-03). Novo caminho API by Zapier (beta, planos pagos: conexão Static Headers, Domain filter, Test URL) vira G4 (#713). User-Agent padrão do Webhooks identificado como `Zapier` (comunidade, não confirmado); G3 ganha issue #709. App ChatGPT passou a destacar ações via Responses API e ganhou ação API Request (presa ao domínio da OpenAI); sem Base URL. G1 e G2 confirmadas resolvidas no código (#463). `### Formato na rede` escrito (nível doc).
