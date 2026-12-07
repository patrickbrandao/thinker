---
nome: mmx-cli
origem: https://github.com/MiniMax-AI/cli
versao: v1.0.31
commit: 95de8fee916b1f1ae1d96069b31b9d7be05ed391
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/mmx-cli
---

# Mapa de fontes: MiniMax CLI (`mmx`)

CLI oficial da MiniMax (TypeScript/Bun), dono: `sub-minimax`. Faz login por device code, chat pela rota Anthropic, geração de mídia, busca e **consulta de cota do M Plan** (`mmx quota`). O app oficial MiniMax Code (desktop/web/mobile) é fechado; este é o único cliente oficial com fonte pública.

## Como atualizar

```bash
rm -rf tmp/fontes/mmx-cli
git clone --depth 1 --branch <tag> https://github.com/MiniMax-AI/cli tmp/fontes/mmx-cli
gh api repos/MiniMax-AI/cli/releases --jq '.[0].tag_name'   # tag mais nova
```

Nunca execute nem instale dependências. Depois de atualizar, revise as linhas abaixo (`grep -n` pelas âncoras).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `src/auth/` | device code OAuth, refresh, resolução da credencial (chave ou OAuth) |
| `src/client/` | `http.ts` (headers, erros em HTTP 200), `endpoints.ts` (todas as URLs), `stream.ts` (SSE) |
| `src/commands/` | um arquivo por comando (`quota/show.ts`, `text/chat.ts`, `auth/login.ts`, ...) |
| `src/config/` | regiões e hosts (`schema.ts`), carga de config (`loader.ts`), detecção de região (`detect-region.ts`), modelo padrão (`models.ts`) |
| `src/output/` | renderização (tabela de cota `quota-table.ts`, saldo `balance.ts`) |
| `src/utils/quota.ts` | desambiguação de `*_usage_count` (usado vs restante) |
| `src/errors/api.ts` | mapeamento de status HTTP e `base_resp.status_code` para erros |
| `src/agent/` | `mmx agent setup`: grava configs de harnesses (Claude Code, OpenCode, Pi, Zed, DeepSeek Harness...) com modelos e janelas |
| `src/sdk/` | SDK programático (mesmas chamadas da CLI) |

## Onde fica

| Assunto | Local (v1.0.31) |
|---|---|
| Hosts de API e OAuth por região (`api.minimax.io` / `api.minimax.cn`; `account.minimax.io` / `account.minimaxi.com`) | `src/config/schema.ts:1-14` |
| Device code: client id, escopos | `src/auth/oauth.ts:6-8` |
| Device code: `POST /oauth2/device/code` e polling `POST /oauth2/token` | `src/auth/oauth.ts:43`, `:81` |
| Refresh (`grant_type=refresh_token`, buffer de 5 min, mantém refresh antigo se vier vazio) | `src/auth/refresh.ts:14`, `:30-85`, `:102` |
| Credencial ativa (chave colada vs OAuth) | `src/auth/resolver.ts:9` |
| Base URL efetiva (OAuth usa `resource_url` como base) | `src/config/loader.ts:85-90` |
| Headers comuns: `User-Agent: mmx-cli/<versão>`, `Authorization: Bearer` | `src/client/http.ts:103`, `:117` |
| Erro dentro de HTTP 200 (`base_resp.status_code != 0`) | `src/client/http.ts:188` |
| Inferência: URL `{base}/anthropic/v1/messages` | `src/client/endpoints.ts:1-2` |
| Inferência: chat usa `x-api-key` (não Bearer) | `src/commands/text/chat.ts:244-252`, `src/sdk/text/index.ts:17` |
| Modelo padrão (`MiniMax-M3.1-Flash`) | `src/config/models.ts:1` |
| Catálogo para harnesses (M4: 1M contexto, 131072 saída) | `src/agent/types.ts:21-53` |
| **Cota: URL `{base}/v1/token_plan/remains`** | `src/client/endpoints.ts:57-59` |
| **Saldo pay-as-you-go: `{base}/account/query_balance` (só chave `sk-api-`)** | `src/client/endpoints.ts:61-91` |
| **Cota: tipos da resposta (`model_remains[]`, `AccountBalanceResponse`)** | `src/types/api.ts:399-433` |
| **Cota: comando `mmx quota show`** | `src/commands/quota/show.ts:20-71` |
| **Cota: usado vs restante em `*_usage_count`** | `src/utils/quota.ts:18-51` |
| **Cota: tabela, janela (5h/1w), status 3 "ilimitado", "fora do plano"** | `src/output/quota-table.ts:50-111`, `:209-245` |
| Cota exibida logo após o login | `src/commands/auth/login.ts:64-68` |
| Endpoint de cota usado como sonda de região/credencial | `src/config/detect-region.ts:20-60` |
| Erros 401/403, 429, 402, 2068 | `src/errors/api.ts:68-99` |
| Retries | só no refresh (5xx/rede): `src/auth/refresh.ts:27` |
| Verificação de atualização (1x/24 h) | `src/update/checker.ts:53-60` |
| Telemetria | nenhuma encontrada (`grep -rn telemetry src` vazio) |
