---
nome: claude-code
origem: https://www.npmjs.com/package/@anthropic-ai/claude-code
versao: 2.1.337
commit: 880a43ce831a9c306f0191847d8afc895dd017e8
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/claude-code
---

# Mapa do código-fonte: Claude Code (`@anthropic-ai/claude-code`)

Cliente oficial da assinatura Claude Pro/Max/Ultra (dono: `sub-anthropic`). Código fechado. Desde a série 2.1.3xx o pacote npm é só um invólucro (`install.cjs`, `cli-wrapper.cjs`, `sdk-tools.d.ts`) que copia um **binário nativo Bun** de um pacote opcional por plataforma (`@anthropic-ai/claude-code-<os>-<arch>`). O JavaScript do cliente vai embutido no binário, minificado, e é lido como texto com `strings`. Não há linhas estáveis: use as **strings âncora** abaixo (`grep -aF`). Versão 2.1.337: `BUILD_TIME 2026-12-04T04:46:11Z`, `GIT_SHA 880a43ce…` (constantes no próprio binário), Bun 1.4.6, `process.version` = `v26.12.1`.

O repositório GitHub `anthropics/claude-code` só tem CHANGELOG, plugins e issues, não o código do cliente.

## Como atualizar

```sh
V=$(npm view @anthropic-ai/claude-code dist-tags.latest)
rm -rf tmp/fontes/claude-code && mkdir -p tmp/fontes/claude-code && cd tmp/fontes/claude-code
npm pack @anthropic-ai/claude-code@$V && tar xzf anthropic-ai-claude-code-$V.tgz
npm pack @anthropic-ai/claude-code-linux-x64@$V && mkdir linux-x64 && tar xzf anthropic-ai-claude-code-linux-x64-$V.tgz -C linux-x64
strings -n 8 linux-x64/package/claude > claude-$V.strings.txt
rm -f *.tgz
```

Nunca execute o binário nem rode `npm install` (o `postinstall` copia o executável). O grep do sistema (ugrep) recusa contexto longo em linhas enormes; use `LC_ALL=C grep -aoE '.{0,200}<âncora>.{0,400}'` com âncoras curtas ou um script Python com `mmap` (rode com `python3 -I`).

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `package/package.json` | versão, `optionalDependencies` dos binários por plataforma |
| `package/install.cjs`, `package/cli-wrapper.cjs` | escolhem e copiam o binário; nada de rede |
| `package/sdk-tools.d.ts` | tipos públicos das ferramentas do Agent SDK |
| `linux-x64/package/claude` | binário Bun (≈430 MB) com todos os chunks JS (`/$bunfs/root/chunk-*.js`) |
| `claude-<versão>.strings.txt` | texto extraído do binário (≈98 MB), onde se faz a busca |

## Onde fica

| Assunto | Âncora (`grep -aF`) | O que mostra |
|---|---|---|
| Hosts e client id do OAuth | `CLAUDE_AI_AUTHORIZE_URL:"https://claude.com/cai/oauth/authorize"` | objeto com `BASE_API_URL`, `CONSOLE_AUTHORIZE_URL`, `TOKEN_URL`, `MANUAL_REDIRECT_URL`, `CLIENT_ID` |
| Escopos | `n=[iK,jD,NKe,"user:mcp_servers","user:file_upload"]` | `user:profile`, `user:inference`, `user:sessions:claude_code`, … ; `org:create_api_key` no login de Console |
| URL de autorização (PKCE) | `function ARi({codeChallenge` | `code=true`, `client_id`, `redirect_uri`, `scope`, `code_challenge` S256, `state`; `inferenceOnly` → escopo só `user:inference` (é o `setup-token`) |
| Troca de código | `grant_type:"authorization_code",code:e` | `POST TOKEN_URL` em JSON com `state` e `code_verifier`; `expires_in` opcional |
| Refresh | `grant_type:"refresh_token",refresh_token:e,client_id` | envia `scope` junto; refresh token pode rotacionar |
| Validade do `setup-token` | `var tXe=31536000` | 1 ano (segundos) |
| Cabeçalho de auth nas APIs OAuth | `"anthropic-beta":uh}}` | `Authorization: Bearer` + `anthropic-beta: oauth-2025-04-20` |
| User agent | `return\`claude-cli/${` | `claude-cli/<versão> (external, <entrypoint>[, agent-sdk/…][, client-app/…])` |
| Versão Stainless | `var aG="0.128.0"` | `X-Stainless-Package-Version` |
| Cabeçalhos Stainless | `"X-Stainless-Runtime-Version"` | lang, OS, arch, runtime |
| Registro de betas | `var lYt=A("claude_code","claude-code-20250219")` | todos os flags `anthropic-beta` que o cliente conhece |
| `metadata.user_id` | `function PGt({agentContext` | JSON serializado com `device_id`, `account_uuid`, `session_id` |
| Lista de modelos | `/v1/models?` | listagem paginada de modelos |
| **Uso do plano (`/usage`)** | `function yt(e){switch(e.read)` | `GET /api/oauth/usage` e variantes de query (`skip_spend=1`, …) |
| Busca do uso | `fetchUtilization: GET` | timeout 5 s, refresh OAuth, tratamento de 401 |
| Esquema da resposta de uso | `five_hour:e.nullish(),seven_day:e.nullish()` | `five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`, `extra_usage`, `limits[]` |
| Cache do uso | `var Di=3600000,ir=60000` | reaproveita resposta por 60 s; descarta após 1 h |
| Exibição do `/usage` | `title:"Current session"` | barras "Current session", "Current week (all models)", "(Sonnet only)", por modelo |
| Formato do percentual | `function $3o(e)` | `utilization` do endpoint é 0–100 |
| Cabeçalhos `unified` por janela | `var $6e=[["five_hour","5h"]` | `anthropic-ratelimit-unified-{5h,7d,7d_oi,overage}-{utilization,reset,surpassed-threshold,status}` |
| Cabeçalhos `unified` gerais | `function Lt(e,o){let s=e.get("anthropic-ratelimit-unified-status")` | `status`, `reset`, `fallback`, `representative-claim`, `overage-*`, `upgrade-paths` |
| Zona de graça (wrap-up) | `anthropic-ratelimit-unified-grace-status` | `grace-5h-utilization`, `grace-7d-utilization` |
| Sonda de cota | `source:"quota_check"` | `messages.create` com `max_tokens:1` e texto `quota` para ler cabeçalhos |
| Erro "precisa de créditos" | `error_code!=="credits_required"` | `error.details.{error_code,disabled_reason,can_user_purchase_credits}` |
| Motivos de overage desligado | `org_level_disabled` | `out_of_credits`, `org_spend_cap_reached`, … |
| Versão mínima por modelo | `claude_code_version_too_old` | 400 "Claude Code X does not support this model; version Y or newer is required" |
| Erro 429 | `"type":"rate_limit_error"` | detecção de 429 e mensagens de limite |
| Retries | `CLAUDE_CODE_MAX_RETRIES`, `x-should-retry` | política de retry |
| Evento headless de limite | `rate_limit_event` | evento do SDK com `status`, `resetsAt`, `rateLimitType`, `utilization` |
| Telemetria | `/api/event_logging` | eventos `tengu_*` |
