---
nome: mimo-code
origem: https://github.com/XiaomiMiMo/MiMo-Code
versao: v0.1.18
commit: c76be68bc47877aa923f20953328c97db731623d
atualizado_em: 2026-12-07
caminho_local: tmp/fontes/mimo-code
---

# Mapa do código-fonte: MiMo Code

Mantido pelo agente `sub-xiaomi` ([dossiê](../assinatura/sub-xiaomi.md)). Agente de programação oficial da Xiaomi MiMo, TypeScript (Bun), licença MIT, derivado do OpenCode. Só leitura: nunca executar nem instalar dependências.

## Como atualizar

```sh
cd /Users/patrickbrandao/Projects/thinker
gh api repos/XiaomiMiMo/MiMo-Code/releases --jq '.[0].tag_name'
rm -rf tmp/fontes/mimo-code
git clone --depth 1 --branch <tag> https://github.com/XiaomiMiMo/MiMo-Code.git tmp/fontes/mimo-code
git -C tmp/fontes/mimo-code rev-parse HEAD
```

Depois, revalide as linhas abaixo com `grep -n` (as âncoras entre crases são pesquisáveis).

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `packages/cli/src/plugin/` | `mimo.ts`: login pelo navegador na plataforma MiMo, cabeçalho `X-Mimo-Source`, proxy Anthropic |
| `packages/cli/src/provider/` | provedores (`provider.ts`), família Xiaomi e clusters (`xiaomi-family.ts`), catálogo models.dev (`models.ts`), erros (`error.ts`) |
| `packages/cli/src/session/` | loop de chat e requisição ao modelo (`llm.ts`), retry e classificação de 429/cota (`retry.ts`) |
| `packages/cli/src/cli/cmd/tui/` | TUI: escolha de modelo (`util/model.ts`), diálogos de provedor e de termos |
| `packages/cli/src/metrics/` | telemetria |
| `packages/cli/test/` | testes; `session/retry.test.ts` traz o corpo do 429 de cota esgotada |

## Onde fica

| Assunto | Arquivo:linha (v0.1.18) |
|---|---|
| Login pelo navegador (x25519 + AES-GCM, `/authorize`, `kn=mimocode`) | `packages/cli/src/plugin/mimo.ts:14` (`PLATFORM_URL`), `:27-60` (par de chaves e `decrypt`), `:77-85` (`buildAuthorizeUrl`), `:112-195` (callback loopback e manual) |
| Refresh de token | não há: a credencial é uma chave de API criada no login, sem expiração própria |
| Cluster pela URL devolvida no login (`token-plan-cn/ams/sgp`, `api`) | `packages/cli/src/provider/xiaomi-family.ts:10-13`, `:18` (`xiaomiProviderForEndpoint`) |
| Base URL guardada na credencial | `plugin/mimo.ts:103-107` (`loader` devolve `metadata.base_url`) |
| Cabeçalhos da inferência (`User-Agent: mimocode/<versão>`, `x-session-affinity`, `x-parent-session-id`) | `packages/cli/src/session/llm.ts:755-764` |
| Cabeçalho `X-Mimo-Source: mimocode-cli` (família Xiaomi) | `plugin/mimo.ts:199-202` |
| Proxy Anthropic (remove `anthropic-beta`, corta o stream em `message_stop`) | `plugin/mimo.ts:206-240` |
| Catálogo de modelos (models.dev, ids `xiaomi-token-plan-*`) | `packages/cli/src/provider/models.ts:15`, `:28-31`; seleção pós-login em `cli/cmd/tui/util/model.ts:63` (`familyDefaultModel`) |
| **Leitura de cota/saldo e exibição** | não existe na v0.1.18 (nem `token_plan` nem `platform/` no código); pedido aberto em [MiMo-Code#2495](https://github.com/XiaomiMiMo/MiMo-Code/issues/2495) |
| **429 de cota esgotada** (`code:"429"`, `type:"limitation"`, `message:"quota exhausted"` → terminal) | `packages/cli/src/session/retry.ts:405-408`; teste em `packages/cli/test/session/retry.test.ts:29` |
| Erros do gateway MiMo (421 moderação, 441 risco, sob HTTP 400; motivo em `error.param`) | `packages/cli/src/provider/error.ts:230-264` |
| `insufficient_quota` e 402 (terminal) | `provider/error.ts:361`; `session/retry.ts:414` |
| Retry e `Retry-After`/`retry-after-ms` | `session/retry.ts:215` (`RETRYABLE_HTTP_STATUS`), `:294-303`, `:323` (`decide`) |
| Telemetria | `packages/cli/src/metrics/client.ts:1` (`https://tracking.miui.com/track/v4/o`), `:34` |
