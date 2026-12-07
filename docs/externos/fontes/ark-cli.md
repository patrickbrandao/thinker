---
nome: ark-cli
origem: https://github.com/byteplus-sdk/ark-cli (skills e releases) e npm `@byteplus/ark-cli`
versao: 1.0.77 (npm latest; última release no GitHub v1.0.74)
commit: de66129888aebbdd80bb4dbf991a383cc734c5f0 (repo de skills, 2026-12-03)
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/ark-cli
---

# Mapa de fontes: Ark CLI (BytePlus)

Mantido por `sub-byteplus` ([dossiê](../assinatura/sub-byteplus.md)); `api-byteplus` só lê. CLI oficial da BytePlus (`arkcli`) para plataforma ModelArk, Coding Plan e Agent Plan: login SSO, perfis, configuração de harnesses (`arkcli helper`), consulta de planos e cotas. **Não é um agente de código**: ele configura Claude Code, Codex, OpenCode etc. para usar o plano.

O binário é Go fechado (Apache-2.0 só no wrapper npm e nas skills). O repositório público tem só `README.md` e `skills/` (documentação de comportamento escrita para agentes, com nomes de RPC e formatos JSON). As referências abaixo usam `arquivo:linha` nas skills e strings âncora no binário (`LC_ALL=C grep -a -o '<string>'` sobre `strings -n 6`). Nunca executar o binário.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker/tmp/fontes/ark-cli
npm view @byteplus/ark-cli version
rm -rf repo package byteplus-ark-cli-*.tgz
git clone --depth 1 https://github.com/byteplus-sdk/ark-cli.git repo
npm pack @byteplus/ark-cli@<versão> && tar xzf byteplus-ark-cli-<versão>.tgz
# binário (para strings): URL e sha256 em package/manifest.json, chave "linux-amd64"
curl -sSL -o bin/arkcli-<versão>-linux-amd64 <url do manifest>; shasum -a 256 bin/arkcli-<versão>-linux-amd64
strings -n 6 bin/arkcli-<versão>-linux-amd64 > /tmp/arkcli.strings
```

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `package/manifest.json` | URLs (CDN tiktokcdn + fallback GitHub release) e sha256 do binário por plataforma |
| `package/scripts/postinstall.js` | baixa o binário; não tem lógica de API |
| `repo/skills/arkcli-*/SKILL.md` | contrato de cada comando (auth, plans, usage, helper, chat, doctor...) |
| `repo/skills/arkcli-*/references/*.md` | detalhes por subcomando: RPCs, campos JSON, erros |
| `bin/arkcli-1.0.77-linux-amd64` | binário Go (só para `strings`) |

## Onde fica

| Tema | Onde |
|---|---|
| Login (SSO no navegador, AK/SK permanente), STS em `~/.arkcli-bp/` | `repo/skills/arkcli-auth/SKILL.md:60`; `repo/skills/arkcli-auth/references/auth-modes.md` (seções "Two Authentication Planes", "Control-Plane Recovery") |
| Plano de controle x plano de dados (API key só serve inferência) | `repo/skills/arkcli-shared/SKILL.md:71`; `auth-modes.md` "Two Authentication Planes" |
| Origem da chave do Coding Plan pessoal (pool comum `ListApiKeys` + `GetRawApiKey`); Team usa `GetSeatInfo.Result.ApiKey` | `auth-modes.md` (bloco "Key sources"); `repo/skills/arkcli-plans/SKILL.md` "Credential rotation" |
| Planos que a conta tem (`ListSubscribeTrade`, `GetSeatInfo`) | `repo/skills/arkcli-plans/references/arkcli-plans-get.md:62` |
| Modelos do plano (`ListCodingPlanVirtualModelID`; `direct_models[].model_name`, `context_window`) | `repo/skills/arkcli-resources/references/arkcli-resources-list.md:21`; `repo/skills/arkcli-plans/references/arkcli-plans-model-list.md:53` |
| **Cota do Coding Plan** (`GetCodingPlanUsage`, campos `Level`/`Percent`/`ResetTimestamp`/`UpdateTimestamp`) | `repo/skills/arkcli-usage/references/arkcli-usage-plan.md:56,121-134,154`; binário: `/open/GetCodingPlanUsage`, `usage.GetCodingPlanUsageRequest` |
| Saldo/cota em visão resumida (`QueryPlanUsage`), cota grátis, mídia | `repo/skills/arkcli-usage/references/arkcli-usage-balance.md:12,23-35` |
| Hosts de controle no binário | âncoras `open.byteplusapi.com`, `https://arkbff-ap-southeast1.console.byteplus.com`, `/?Action=ListEndpoints&Version=2024-01-01` |
| Inferência (data plane) | âncoras `https://ark.ap-southeast.bytepluses.com/api/v3`, `/api/plan/v3` (Agent Plan); `repo/skills/arkcli-chat/references/` |
| Erros 429/403 e cota | `repo/skills/arkcli-doctor/references/error-codes.md:49,101,125` |
| Retries | `repo/skills/arkcli-auth/references/auth-modes.md` "Rules for Agents" (no máximo 1 retry após recuperar credencial); `error-codes.md:101` (backoff só para burst/overload) |
| Gateway local que o próprio CLI instala (Claude Code Desktop, macOS, loopback) | `repo/skills/arkcli-helper/references/claude-code-desktop.md:30-34` |
| Telemetria | binário: `ARKCLI_TEA_URL`, `ARKCLI_TEA_VERBOSE`, `[tea] send FAIL` |
| User agent | binário: `User-Agent: %s`, `%s/%s (%s)` (formato exato não identificado) |
