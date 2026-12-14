---
nome: fastino-cli
origem: https://www.npmjs.com/package/@fastino-ai/cli
versao: 1.0.0
commit: "npm @fastino-ai/cli-darwin-arm64@1.0.0 shasum 0a17a10dbc92b498d074784d2f4ccc1370e07bd1 (wrapper @fastino-ai/cli@1.0.0 a54bf7504d99f22af8c8ee83d9c297dfeeab446e)"
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/fastino-cli
---

# Mapa de fontes: Fastino CLI (`fastino`, alias `pioneer`)

CLI oficial da Fastino (ex-Pioneer), dono: `api-pioneer`. Fecha o código (`UNLICENSED`), sem repositório público: o pacote npm `@fastino-ai/cli` é um wrapper Node que escolhe um binário Bun compilado por plataforma (`@fastino-ai/cli-<os>-<arch>`). O JavaScript do app vai embutido em texto puro no binário, então dá para ler com `strings`/`grep` sem executar. O foco da CLI é o Fine-Tune Agent (runs, projetos, jobs, time e **cobrança/créditos**); não faz inferência de chat.

## Como atualizar

```bash
rm -rf tmp/fontes/fastino-cli && mkdir -p tmp/fontes/fastino-cli && cd tmp/fontes/fastino-cli
npm view @fastino-ai/cli version                     # versão mais nova
npm pack @fastino-ai/cli@<versão> @fastino-ai/cli-darwin-arm64@<versão>
for t in *.tgz; do d=${t%.tgz}; mkdir -p "$d" && tar -xzf "$t" -C "$d"; done
# extrai o bundle JS embutido (do último "// @bun" até "export{... as run")
python3 -I -c "b=open('fastino-ai-cli-darwin-arm64-<versão>/package/bin/fastino','rb').read();e=b.rfind(b'export{');s=b.rfind(b'// @bun',0,e);open('bundle.js','wb').write(b[s:e+200])"
```

Nunca execute o binário nem instale o pacote. O bundle é minificado (linhas de centenas de KB): use as âncoras abaixo com `grep -o '.\{200\}<âncora>.\{400\}' bundle.js`.

## Estrutura

| Arquivo | Conteúdo |
|---|---|
| `fastino-ai-cli-1.0.0/package/bin/fastino.cjs` | wrapper: resolve o pacote de plataforma, auto-update |
| `fastino-ai-cli-1.0.0/package/bin/pioneer.cjs` | alias legado `pioneer` (chama o mesmo launcher) |
| `fastino-ai-cli-darwin-arm64-1.0.0/package/bin/fastino` | binário Bun com o app (Ink/React) |
| `bundle.js` | JS extraído do binário (gerado pelo comando acima) |

## Onde fica

| Assunto | Âncora em `bundle.js` (1.0.0) |
|---|---|
| Base URL e ambientes | `Y3="https://api.fastino.ai"`, `Ex={"api.fastino.ai":"production","api-stg.fastino.ai":"staging","api-dev.fastino.ai":"dev"}`; override por env `FASTINO_API_URL` (aceita o legado `PIONEER_API_URL`; `function Ir(`, `function Z3(`) |
| Prefixo `/v1` automático | `function V3(e,t="/v1")`; exceções em `mx=new Set([...])` e `px=["/.well-known/","/incident-alerts/","/v1/"]` |
| Login (chave colada, sem OAuth) | `fastino auth login` grava em `~/.fastino/config.json`; validação via `async function xd(` → `GET /teams` (lê `teams[0]`, `app_url`) |
| Cabeçalhos de toda chamada | `function Aa(`: `User-Agent: fastino-cli/<versão>`, `X-Fastino-Client: fastino-cli`, `X-Fastino-Client-Version`, `X-Fastino-Client-Type: cli`, `X-Fastino-Client-Transport: rest`, `X-API-Key` |
| Cliente HTTP e erros | `async function We(` (loga `x-request-id`; corpo de erro lido por `function $c(`: `code`, `type`, `next`, `retryable`, `userActionRequired`) |
| CLI bloqueada/antiga | `Hx="cli_disabled"`, `kk="cli_outdated"` |
| **Saldo** | `async function Mc(){return We("GET","/billing/ledger/balance")}`; exibido como `["Balance",Jr(e.balance.total)]` (USD) |
| **Status de cobrança** | `Nd=(e,t)=>\`/billing/team/${Wt(e)}${t}\``: `/full-status` (cartões), `/overage-settings` (auto-refill, centavos), `/spend-limits` e `/projects/{id}/spend-limits`; render em `function P9(`, `function W8(`, `function O9(`, `function Jc(` |
| Permissão exigida | `yi=(e)=>Ku(e,"MANAGE_BILLING")`; sem ela mostra `needs the MANAGE_BILLING permission` (`Ph=`) |
| **Gasto do mês** | `async function m9(e){return We("GET",\`/billing/team/${Wt(e)}/usage\`)}`; render em `function BI(` (`total_usage`, `members[].total_credits` em centavos, "this month (UTC)") |
| Compra de crédito / teto | `/purchase-credits` (`async function Sh(`), `PUT .../spend-limits` (`async function Eh(`), `PATCH .../overage-settings` (`async function wh(`) |
| Telemetria | `Qx="/cli/telemetry"`; desliga com `FASTINO_TELEMETRY=false` |
| Inferência de chat | não há; a única menção a `/v1/chat/completions` é um exemplo de curl em `function XL(` |
| Modelos | `uF={...models:"base-models"}` (lista de base models para projetos) |
| Retries 429/402 | nenhum tratamento específico: erros viram mensagem + `next` |
