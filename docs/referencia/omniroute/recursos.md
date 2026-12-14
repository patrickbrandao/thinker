# Recursos do OmniRoute que o Thinker não tem

Revisão de 2026-12-09, OmniRoute `b090769d42d5` (3.8.56 em desenvolvimento; última release `v3.8.55`, 2026-12-06). O clone é raso, então a comparação com o SHA anterior (`bc4b0c5f5190`, 3.8.55 em desenvolvimento) vem do `CHANGELOG.md` (seções `[Unreleased]`, `3.8.55`) e de `changelog.d/`, não de `git log`. Origem: CHANGELOG (D) e, quando indicado, código (V). A ausência no Thinker foi conferida por grep em `packages/backend/src`.

Fora do escopo ou já cobertos: chaves com validade (existe `AddApiKeyExpiresAt`), reasoning_effort, `prompt_cache_key`, checagem de janela de contexto (`routing/proxy/context-window-fit.ts`), retenção de gravações (`database/request-recording-retention.service.ts`). Novos provedores gratuitos do OmniRoute (Cloudflare AI Playground, Logfare, cursor-api, TabiToken) são assunto do agente `providers`.

Ordem: melhor relação valor/esforço primeiro.

## 1. Cabeçalho por requisição para não gravar payload (`x-omniroute-no-log`)
- **O que é:** o cliente envia o cabeçalho e a chamada grava só timestamp, modelo, status, duração e tokens, sem corpo (CHANGELOG 3.8.55, #20096; V: `open-sse/handlers/chatCore.ts`, `chatCore/headers.ts`).
- **Valor:** alto (privacidade pontual sem desligar logs globais). **Esforço:** P.
- **Encaixe:** coerente com ADR 0003 (nada sai); sem conflito.
- **Onde:** `packages/backend/src/routing/proxy/attempt-recording*.ts` (não gravar o payload quando o cabeçalho `x-thinker-no-log` vier).

## 2. Orçamento global de tentativas por requisição, configurável (`maxGlobalAttempts`)
- **O que é:** teto compartilhado de tentativas do combo (antes fixo em 30), configurável de 1 a 200 (D, Unreleased).
- **Valor:** médio (falhar rápido com pool morto). **Esforço:** P.
- **Encaixe:** sem conflito. Não achei teto equivalente configurável no Thinker.
- **Onde:** `packages/backend/src/routing/proxy/` (laço de fallback) e a config de virtual models.

## 3. Sondas `/livez` (processo vivo) separada de `/healthz`, e aviso por lag do event loop
- **O que é:** `GET/HEAD /livez` e `/healthz` que avisa quando o loop está atrasado ≥200 ms (D, Unreleased). Também `GET /api/health` sem chave.
- **Valor:** médio (Docker/k8s). **Esforço:** P.
- **Encaixe:** sem conflito.
- **Onde:** `packages/backend/src/health/`.

## 4. Quebra de falhas por família de erro na análise de uso (`call_logs.error_type` + `errorBreakdown`)
- **O que é:** classificador de erro persistido por chamada e exposto no endpoint de uso (D, #10670).
- **Valor:** médio. **Esforço:** M (migração). Verificar antes: o Thinker já tem `analytics/controllers/errors.controller` e `errorType` no `RequestDrawer`, então pode ser só ajuste.
- **Onde:** `packages/backend/src/analytics/`.

## 5. API de autoatendimento para o portador da chave (`/v1/me/usage`, `/v1/me/quota`, `/v1/me/sessions/{id}/messages`)
- **O que é:** o portador da chave consulta o próprio uso e custo por dia/modelo/provedor, a cota e as mensagens de uma sessão (D, 3.8.55; `QUOTA_SELF_PANEL`, `AGENT_SESSION_MESSAGES_ENABLED`). Há também página `/quota/{provider}` e porta dedicada `QUOTA_PANEL_PORT`.
- **Valor:** médio (multiusuário/organizações). **Esforço:** M.
- **Encaixe:** sem conflito; hoje o Thinker só tem painel do dono.
- **Onde:** novo controller sob `packages/backend/src/auth/` ou `analytics/`, autenticado por `thk_`.

## 6. Overrides por conexão: `maxWaitMs`, `timeoutMs`, intervalo de checagem de credencial
- **O que é:** espera máxima na fila de rate limit, timeout de upstream e `healthCheckInterval` por conexão (D, Unreleased, #11251). Nenhum dos três no Thinker (grep).
- **Valor:** médio. **Esforço:** M. **Encaixe:** sem conflito.
- **Onde:** `packages/backend/src/routing/routing-core/provider.service.ts` e a entidade de conexão (migração).

## 7. `expiry-first` com ordem por prazo (`expiryFirstOrder: "deadline"`) e revalidação diária de cota (`QUOTA_DAILY_REVALIDATION`)
- **O que é:** gastar primeiro a conta cuja cota vence antes; tratar reset vencido como recarregado; reabrir modelos travados por cota de mais de um dia (D, 3.8.55).
- **Valor:** médio para quem usa várias assinaturas. **Esforço:** M. **Encaixe:** sem conflito.
- **Onde:** `packages/backend/src/quota/` e `routing/routing-core/`.

## 8. Regras de erro por provedor definidas pelo operador (`settings.providerErrorRules`)
- **O que é:** classificação de erro (escopo de cooldown, terminal ou não) configurável sem mexer no catálogo (D, Unreleased).
- **Valor:** médio-baixo. **Esforço:** M. **Onde:** `routing/proxy/credential-rejection-cooldown.ts` e config.

## 9. Cooldown conjunto de conexões que dividem IP de saída (família opencode)
- **O que é:** um 429 de cota esfria todas as conexões do mesmo IP antes do rodízio (D, #10920).
- **Valor:** baixo-médio (só com várias contas opencode). **Esforço:** M.

## 10. `STRICT_ZERO_COST` (`freeAccessPolicy: "strict"`)
- **O que é:** só despacha para candidatos verificados como gratuitos e com cota viva, e restringe as contas verificadas (`docs/routing/STRICT_ZERO_COST.md`; V).
- **Valor:** médio-baixo (exige catálogo curado de orçamentos gratuitos, custo alto de manutenção). **Esforço:** G.
- **Encaixe:** viável, mas aumenta a manutenção para um único mantenedor.

## 11. Plano de admissão por faixas (lane-aware) para fan-out, leases de sessão exclusivas, router `decision`
- **O que é:** admissão com probes para combos fusion/chaos, leases duráveis de conta por sessão e estratégia "decider escolhe o modelo" (D).
- **Valor:** baixo-médio. **Esforço:** G. Só vale se o Thinker virar multi-agente concorrente.

## 12. `omniroute launch <ferramenta>` e config consciente de container
- **O que é:** inicia 19 ferramentas de código já ligadas ao gateway, com token de sessão de curta duração (D, 3.8.55).
- **Valor:** baixo-médio (o Thinker já gera snippets por harness, ver `OpenCodeSetup.tsx`). **Esforço:** M. **Onde:** `packages/cli/`.

## 13. Itens de baixo valor ou conflitantes
- **Radar** (feed assinado de ofertas, notícias, insights, banner de lançamento; D, Unreleased): **conflita com o ADR 0003** (tráfego de saída fora dos dois catálogos públicos). Não trazer.
- **Telemetria de saúde `sd_notify`/systemd Type=notify:** valor baixo para Docker.
- **Bridge de vídeo via FFmpeg, ElevenLabs/STT/TTS, imagens Leonardo/Cursor:** fora do foco de gateway de chat.
- **`agent-guard` (bloquear clientes não oficiais em `claude`/`anthropic`):** relacionado a política de uso de assinatura; avaliar com o agente `sub-*`, não por valor técnico.
- **Plugins sob permission model do Node, sidebar Essentials, painel de requisições recentes:** não prioritários.

## Não verificado
- Detalhes de implementação dos itens marcados (D) não foram lidos no código; só o `x-omniroute-no-log` e `STRICT_ZERO_COST` foram localizados na árvore.
- Sem histórico git (clone raso): a lista "novo desde o SHA anterior" é a seção `[Unreleased]` e `3.8.55` do CHANGELOG, que mistura itens de antes do SHA anterior.
