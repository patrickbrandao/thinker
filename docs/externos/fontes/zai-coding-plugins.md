---
nome: zai-coding-plugins
origem: https://github.com/zai-org/zai-coding-plugins (e o pacote npm @z_ai/coding-helper)
versao: main@0446d0b (plugins) e @z_ai/coding-helper 0.2.1
commit: 0446d0bb0bc537d97d3ab3664c4b8b9c4a0e1254
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/zai-coding-plugins
---

# Mapa do código-fonte: ferramentas oficiais do GLM Coding Plan

Mantido pelo agente `sub-zai` ([dossiê](../assinatura/sub-zai.md)). A Z.ai **não tem agente de código próprio com fonte pública** (o ZCode é fechado). O que existe de oficial e público são duas ferramentas auxiliares, ambas da `zai-org`:

- **`zai-coding-plugins`**: plugins do Claude Code. O `glm-plan-usage` é a **única fonte oficial em código** do endpoint de cota (`/api/monitor/usage/quota/limit`). Repositório sem tags; lido no commit acima (2026-02-22, anterior ao plano por créditos de 30/07/2026).
- **`@z_ai/coding-helper`** (CLI `coding-helper`/`chelper`): assistente que grava a configuração do plano no Claude Code, Codex, OpenCode, Crush e Factory Droid. Pacote npm com JS compilado legível (não minificado). Extraído em `tmp/fontes/zai-coding-helper/package/`.

Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
rm -rf tmp/fontes/zai-coding-plugins
git clone --depth 1 https://github.com/zai-org/zai-coding-plugins tmp/fontes/zai-coding-plugins
git -C tmp/fontes/zai-coding-plugins log -1 --format='%H %ci'

npm view @z_ai/coding-helper version
rm -rf tmp/fontes/zai-coding-helper && mkdir -p tmp/fontes/zai-coding-helper
(cd tmp/fontes/zai-coding-helper && npm pack @z_ai/coding-helper@<versão> && tar xzf z_ai-coding-helper-<versão>.tgz)
```

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `zai-coding-plugins/plugins/glm-plan-usage/` | Plugin `/glm-plan-usage:usage-query`: comando, agente, skill e `scripts/query-usage.mjs` |
| `zai-coding-plugins/plugins/glm-plan-bug/` | Plugin de envio de feedback (`scripts/submit-feedback.mjs`) |
| `zai-coding-helper/package/dist/lib/` | Gerenciadores por ferramenta (`claude-code-manager.js`, `codex-manager.js`, `opencode-manager.js`, `crush-manager.js`, `factory-droid-manager.js`), `mcp-manager.js`, `api-validator.js`, `model-registry.js` |
| `zai-coding-helper/package/dist/commands/` | Subcomandos `auth`, `doctor`, `lang`, `config` |

## Onde fica

| Tema | Arquivo:linha | Nota |
|---|---|---|
| Login/OAuth e refresh | n/a | Não há OAuth: só chave de API colada (`commands/auth.js`, `lib/wizard.js:177-210` apontam para a página de chaves) |
| Validação da chave | `zai-coding-helper/package/dist/lib/api-validator.js:9-33` | `GET {coding/paas/v4}/models` com `Authorization: Bearer`; 401 = chave inválida |
| Construção da inferência | `zai-coding-helper/package/dist/lib/claude-code-manager.js:108-120` | Grava `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` (`/api/anthropic`), `API_TIMEOUT_MS=3000000`, `CLAUDE_CODE_MAX_CONTEXT_TOKENS=1000000` |
| Base URLs por ferramenta | `lib/codex-manager.js:87-88,192` (Responses `/api/v1`, `wire_api: responses`); `lib/tool-manager.js:336-337`, `lib/crush-manager.js:61-62` (`/api/coding/paas/v4`); `lib/factory-droid-manager.js:93-99` | Nenhum User-Agent ou cabeçalho próprio é injetado |
| Modelos e contexto | `zai-coding-helper/package/dist/lib/model-registry.js:12-41` | Padrão `glm-5.3-flash`; todos os ids conhecidos com 1M; `glm-5.4` com autocompactação em 512K no Claude Code |
| MCPs do plano | `zai-coding-helper/package/dist/lib/mcp-manager.js:35-60,193-195` | `/api/mcp/web_search_prime/mcp`, `/api/mcp/web_reader/mcp`, `/api/mcp/zread/mcp`, com `Authorization: Bearer` |
| **Leitura de cota/uso** | `zai-coding-plugins/plugins/glm-plan-usage/skills/usage-query-skill/scripts/query-usage.mjs:44-53` (URLs), `:65-85` (janela `startTime`/`endTime`), `:87-109` (interpretação de `limits[]`), `:111-124` (cabeçalhos), `:166-170` (ordem das chamadas) | `GET /api/monitor/usage/{model-usage,tool-usage,quota/limit}` no mesmo host da base URL; `Authorization: <chave crua>` (sem `Bearer`) |
| Exibição ao usuário | `query-usage.mjs:87-109,138-147` | Renomeia `TOKENS_LIMIT` para "Token usage(5 Hour)" e `TIME_LIMIT` para "MCP usage(1 Month)"; imprime JSON cru |
| Erros 429/402/cota | n/a | Nenhuma das duas ferramentas trata erros de inferência |
| Retries | n/a | Nenhum |
| Telemetria | `zai-coding-helper/package/dist/lib/claude-code-manager.js:101,111` | Grava `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` no Claude Code |
| Feedback | `zai-coding-plugins/plugins/glm-plan-bug/skills/case-feedback-skill/scripts/submit-feedback.mjs:79-90` | `/api/monitor/feedback/case` |
