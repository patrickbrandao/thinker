# Agentes do Thinker

O Thinker é desenvolvido por agentes do Claude Code. O **Principal** é a sessão guiada pelo [`CLAUDE.md`](../CLAUDE.md): ele conversa com você, planeja e delega. Os subagentes ficam em [`.claude/agents/`](../.claude/agents/).

| Agente | Arquivo | Modelo | Responsabilidade | Pode alterar código? |
|---|---|---|---|---|
| Principal | `CLAUDE.md` | sessão | Recebe pedidos, implementa e publica conforme o [ADR 0005](adr/0005-modo-autonomo.md) | Sim |
| Manifest | `manifest-tracker.md` | Sonnet | Acompanha o upstream e abre issues `upstream` | Não (só `upstream/`) |
| LiteLLM | `litellm-expert.md` | Sonnet | Estuda o código atual do LiteLLM Proxy (clone raso em `~/.cache/thinker/litellm`), responde como ele faz X e ranqueia recursos que o Thinker não tem, em [`docs/referencia/litellm/`](referencia/litellm/) | Não (só `docs/referencia/litellm/`) |
| OmniRoute | `omniroute-expert.md` | Sonnet | Estuda o código atual do OmniRoute (`cheaper-inference/OmniRoute`, o "omni router"; clone raso em `~/.cache/thinker/omniroute`), responde como ele faz X e ranqueia recursos que o Thinker não tem, em [`docs/referencia/omniroute/`](referencia/omniroute/) | Não (só `docs/referencia/omniroute/`) |
| Portkey | `portkey-expert.md` | Sonnet | Estuda o código atual do AI Gateway da Portkey (`Portkey-AI/gateway`; clone raso em `~/.cache/thinker/portkey`) e a documentação da plataforma hospedada, responde como ele faz X e ranqueia recursos que o Thinker não tem, em [`docs/referencia/portkey/`](referencia/portkey/) | Não (só `docs/referencia/portkey/`) |
| Bifrost | `bifrost-expert.md` | Sonnet | Estuda o código atual do Bifrost (`maximhq/bifrost`, Go; clone raso em `~/.cache/thinker/bifrost`), responde como ele faz X e ranqueia recursos que o Thinker não tem, em [`docs/referencia/bifrost/`](referencia/bifrost/) | Não (só `docs/referencia/bifrost/`) |
| QA Docker | `qa-docker.md` | Sonnet | Build da imagem e testes no Docker local | Não |
| Revisor | `reviewer.md` | herda | Revisão sob demanda: bugs, segurança, isolamento | Não |
| Backend | `backend-dev.md` | herda | NestJS, TypeORM, proxy, CLI, MCP | Sim |
| Frontend | `frontend-dev.md` | herda | Dashboard React | Sim |
| Provedores | `providers.md` | herda | Adaptadores, catálogos, preços, assinaturas | Sim |
| Arquiteto | `architect.md` | herda | Desenho de features e ADRs | Só `docs/` e issues (também planeja milestones e abre as issues) |
| DevOps | `devops.md` | herda | CI, imagem multi-arch, Docker Hub, releases | Sim (infra) |
| Docs PT-BR | `docs-ptbr.md` | Sonnet | Documentação e notas de release | Só docs |
| Pesquisadores de sistemas externos (73) | `api-*.md`, `sub-*.md`, `local-*.md`, `harness-*.md` | herda | Um por entidade externa: mantém o dossiê em [`docs/externos/`](externos/README.md) e abre issues `externo` | Não (só o próprio dossiê) |

## LiteLLM

O `litellm-expert` responde tudo sobre o [LiteLLM Proxy](https://github.com/BerriAI/litellm) a partir do código atualizado do GitHub (um clone raso compartilhado entre worktrees, atualizado quando tem mais de um dia). Ele grava em `docs/referencia/litellm/` um índice (`README.md`, com o SHA revisado), o ranking `recursos.md` (recursos que o Thinker não tem, com valor, esforço, encaixe nos ADRs e onde ficariam no código) e um `<tema>.md` por pergunta. Não abre issues nem faz commit; o Principal revisa o diff e publica (`docs(litellm): ...`).

## Outros gateways

O `omniroute-expert`, o `portkey-expert` e o `bifrost-expert` seguem o mesmo molde do `litellm-expert`: cada um lê um clone raso do código atual em `~/.cache/thinker/<nome>`, grava em `docs/referencia/<nome>/` um índice com o SHA revisado, o ranking `recursos.md` e um `<tema>.md` por pergunta, e não abre issues nem faz commit. Recursos que só existem na plataforma hospedada da Portkey ou na edição enterprise do Bifrost são marcados como tal e julgados pela documentação.

## Comunidade dos gateways

Os quatro especialistas em gateways (LiteLLM, OmniRoute, Portkey e Bifrost) também acompanham a comunidade de cada projeto: Discussions, pull requests e issues no GitHub. Eles catalogam sugestões de recursos, pedidos de correção e melhoria, funcionalidades novas e bugs, conferem cada item contra o código do Thinker (inclusive se o mesmo bug pode acontecer aqui) e mantêm `docs/referencia/<nome>/comunidade.md`. O procedimento comum está em [`.claude/community-research.md`](../.claude/community-research.md).

As descobertas são só relatórios. O que pode virar algo no Thinker entra como proposta `P<n>`, com valor, esforço, impacto e a recomendação do agente, e fica `pendente`. Sempre que uma rodada cria ou reabre propostas, o Principal entrevista você sobre todas as pendentes, com a recomendação e a análise de impacto dele, e registra a decisão (`aceita`, `recusada` ou `adiada`) no próprio relatório. Só uma proposta aceita vira issue ou mudança.

## Pesquisadores de sistemas externos

Cada provedor (por forma de acesso: API ou assinatura), runtime local e harness suportado tem um agente próprio que estuda a fonte da verdade e mantém uma especificação para o Principal. O procedimento comum está em [`.claude/external-research.md`](../.claude/external-research.md); a lista completa, o formato do dossiê e como acionar estão em [`docs/externos/README.md`](externos/README.md). Todo dossiê termina o contrato com `### Formato na rede`: a estrutura de pedido, resposta, stream, ferramentas e erros de cada API, com a fonte de cada linha e se ela foi vista na rede ([detalhes](externos/README.md#formato-na-rede)). Uma entidade nova ganha agente, dossiê e linha no índice de `docs/externos/`, não nesta tabela.

## Execuções agendadas

| Agente | Gatilho | Saída |
|---|---|---|
| Manifest | Rotina semanal na nuvem (Claude Code) + sob demanda | Issues `upstream` + PR atualizando `upstream/STATE.md` |

A rotina na nuvem é apenas um invólucro fino: o procedimento completo (fontes, cortes, deduplicação, branch e PR) vive em [`.claude/agents/manifest-tracker.md`](../.claude/agents/manifest-tracker.md). Para mudar o comportamento da rotina, edite o arquivo do agente, não a configuração da rotina.

## Entrega

Modo autônomo ([ADR 0005](adr/0005-modo-autonomo.md)): o Principal tira as dúvidas só no início do pedido, implementa direto, roda testes mínimos e publica com `scripts/ship.sh "<mensagem>"`, que integra na `main`, sobe a versão e empurra a tag. O workflow Release publica `tmsoftbrasil/thinker:latest` e o GitHub release. Não há gate de revisão; o `reviewer` e o `qa-docker` rodam só quando você pede ou quando a mudança é de risco (migração, auth, proxy).

## Como nasce um novo agente

1. O Principal identifica um tipo de trabalho recorrente que nenhum agente cobre.
2. Ele cria o arquivo `.claude/agents/<nome>.md` (papel, ferramentas, modelo, limites) e o registra nesta tabela.

## Labels

- Área: `area:backend`, `area:frontend`, `area:providers`, `area:infra`, `area:docs`
- Upstream: `upstream`, `upstream:adotar`, `upstream:adaptar`
- Prioridade: `prioridade:alta`
- Decisão: `decisão` marca issues que aguardam uma decisão do mantenedor (por exemplo, decisões de produto em aberto levantadas pelo Arquiteto). Não há labels por agente: o agente responsável vai no corpo da issue.
