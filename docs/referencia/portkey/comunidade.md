---
projeto: Portkey-AI/gateway
revisado_em: 2026-12-09
---

# Comunidade do Portkey Gateway

Primeira rodada. Corte: 90 dias (2026-09-10), porque este arquivo não existia. SHA do código lido: `669825cb` (HEAD de 2026-05-25, tag `v1.15.2` de 2026-01-12).

**O repositório está praticamente parado.** O último commit na branch padrão é de 2026-05-25 e a última release é de 2026-01-12. Das 124 PRs mexidas no período, **nenhuma foi mergeada**. A issue [#1926](https://github.com/Portkey-AI/gateway/issues/1926) (2026-11-30) pergunta se o projeto ainda é mantido e cita uma aquisição pela Palo Alto Networks (alegação do autor, não verificada por mim). Consequência: o sinal de demanda é fraco (reações e votos quase sempre 0 a 1, no máximo 6) e nada do que aparece aqui foi aceito pelo mantenedor deles. Os bugs, porém, são úteis porque descrevem armadilhas reais de tradução entre provedores.

## Fontes e corte

| Fonte | Último item visto | Itens lidos nesta rodada | Ignorados (motivo: n) |
|---|---|---|---|
| Discussions (habilitadas) | #1944 (2026-12-08) | 14 atualizadas desde o corte (de 30 listadas) | Anúncios, "show and tell" promocionais e contato/Discord: 9 |
| Pull requests | #1945 (2026-12-09) | 124 (0 mergeadas) | Novos provedores/plugins de terceiros sem demanda de usuário: 73 (resumidos em P6); docs, bump de Docker, links: 6 |
| Issues | #1936 (2026-12-06) | 61 | Pedidos de listagem no diretório MCP da Portkey (hospedado): 11; propaganda de produtos: 4 |

Leitura de corpo: li os corpos de cerca de 20 issues e da discussão #1823. As PRs foram avaliadas só por título e metadados; o código das PRs não foi lido. Nada foi lido do plano de controle hospedado.

## Propostas para o Thinker

| ID | Título | Tipo | Valor | Esforço | Recomendação | Status |
|---|---|---|---|---|---|---|
| P1 | Ids de tool call gerados passam de 40 caracteres | bug | médio | P | implementar | aceita (2026-12-09, issue #755) |
| P2 | Preço do `service_tier` (flex/priority) da OpenAI | recurso | médio | M | considerar | adiada (2026-12-09, só importa com uso de flex/priority) |
| P3 | Guardrails locais determinísticos (JSON schema, PII por regex, aprovação humana) | recurso | médio | G | considerar | recusada (2026-12-09, decisão do mantenedor) |
| P4 | Ciclo de vida de modelos aposentados no catálogo | recurso | baixo | M | considerar | aceita (2026-12-09, issue #771) |
| P5 | Erro dentro do stream (Bedrock, desconexão) deve virar erro ou fallback | bug | médio | P | considerar | aceita (2026-12-09, issue #754) |
| P6 | Provedores nativos que o Thinker não lista (Nebius, Databricks, FriendliAI, CoreWeave, GMI Cloud, Sarvam, FlexAI) | funcionalidade | baixo | P cada | considerar | recusada (2026-12-09, já funcionam como provedor custom) |
| P7 | Ferramentas nativas do Gemini (`url_context`) e Gemini Live | funcionalidade | baixo | M | não implementar | recusada (2026-12-09, recomendação do relatório) |
| P8 | Fallback que muda o teto de contexto servido no meio da sessão | melhoria | baixo | M | não implementar | recusada (2026-12-09, recomendação do relatório) |
| P9 | Orçamento e limite de taxa por metadado | recurso | baixo | G | não implementar | recusada (2026-12-09, recomendação do relatório) |

### P1: Ids de tool call gerados passam de 40 caracteres

- **Tipo:** bug. **Fontes:** [#1062](https://github.com/Portkey-AI/gateway/issues/1062) (2025-04, 2 comentários, aberta; atualizada em 2026-09-28) e a PR [#1825](https://github.com/Portkey-AI/gateway/pull/1825) (aberta, 2026-09-28).
- **O que acontece no Portkey:** o Vertex não devolve id de tool call, o gateway gera `portkey-<uuid>` (44 caracteres) e a Azure rejeita o id numa chamada seguinte (limite de 40).
- **O Thinker hoje:** `packages/backend/src/routing/proxy/google-adapter.ts:550` e `:716` geram `call_${randomUUID()}`, que tem 5 + 36 = **41 caracteres**, acima do limite de 40 citado no erro da Azure. Só atinge quem troca de provedor no meio de uma conversa (fallback do Gemini para Azure OpenAI, por exemplo) e o Gemini não devolveu `fc.id`. Não testei contra a Azure; a conta do comprimento é minha.
- **Mudança:** gerar id com no máximo 40 caracteres (`call_` + 32 hex, sem hífens).
- **Valor:** médio (falha dura, mas em cenário específico). **Esforço:** P. **Impacto:** só o adaptador Google; sem migração. Ids já gravados em históricos continuam válidos. Risco: o cache de assinatura de pensamento (`thought-signature-cache.ts`) usa o id como chave, então a troca de formato só vale para ids novos.
- **Recomendação:** implementar; é uma linha por ponto.
- **Status:** aceita (2026-12-09, issue #755).

### P2: Preço do `service_tier` (flex/priority) da OpenAI

- **Tipo:** recurso. **Fonte:** [#1511](https://github.com/Portkey-AI/gateway/issues/1511) (2026-01-29, 3 comentários, aberta): detectar `service_tier: "flex"` em Responses e Chat Completions, marcar a requisição e calcular custo com a tabela flex (50% de desconto).
- **O Thinker hoje:** `grep` por `flex`/`priority` em `model-prices/` e `analytics/` não achou nada. O custo usa a tabela única do modelo, então requisições flex (ou priority, que custa mais) ficam com custo errado.
- **Mudança:** ler `service_tier` da resposta (campo que a OpenAI devolve com o tier efetivo), aplicar multiplicador ou tabela alternativa no cálculo de custo e guardar o tier na mensagem.
- **Valor:** médio para quem usa flex em lote. **Esforço:** M. **Impacto:** cálculo de custo, possivelmente uma coluna nova (migração); a hot path do proxy só lê um campo.
- **Recomendação:** considerar; só vale se o mantenedor usa flex/priority.
- **Status:** adiada (2026-12-09, só importa com uso de flex/priority).

### P3: Guardrails locais determinísticos

- **Tipo:** recurso. **Fontes:** dezenas de PRs/issues de plugins de terceiros (por exemplo [#1922](https://github.com/Portkey-AI/gateway/pull/1922) aprovação humana, [#1942](https://github.com/Portkey-AI/gateway/discussions/1942) redação de PII local, [#1879](https://github.com/Portkey-AI/gateway/issues/1879) bug do `jsonSchema` que trunca JSON aninhado, [#1654](https://github.com/Portkey-AI/gateway/issues/1654) firewall OPA para parâmetros de ferramenta, [#1688](https://github.com/Portkey-AI/gateway/issues/1688)). Nenhuma mergeada. É a categoria com mais volume de contribuição externa, mas quase tudo é promoção de produto próprio.
- **O Thinker hoje:** não tem guardrails. Já está catalogado em [`recursos.md`](recursos.md) (itens 6 e 11). Esta rodada só acrescenta evidência de demanda e um bug a evitar: o plugin `jsonSchema` extrai o JSON com regex não gulosa e corta objetos aninhados (#1879, PR de correção [#1899](https://github.com/Portkey-AI/gateway/pull/1899)), então uma implementação própria deve usar parser, não regex.
- **Encaixe:** guardrails locais (regex, JSON schema, limite de tamanho) não violam o ADR 0003; plugins que chamam serviço externo, sim.
- **Valor:** médio. **Esforço:** G. **Impacto:** hot path do proxy (antes e depois da requisição), UI de configuração, risco de latência.
- **Recomendação:** considerar, só a variante local, junto com o item 6 de `recursos.md`.
- **Status:** recusada (2026-12-09, decisão do mantenedor).

### P4: Ciclo de vida de modelos aposentados

- **Tipo:** recurso. **Fontes:** [#1814](https://github.com/Portkey-AI/gateway/issues/1814) (2026-09-20, 0 reações; o autor vende um dataset), PR [#1861](https://github.com/Portkey-AI/gateway/pull/1861), issue [#1752](https://github.com/Portkey-AI/gateway/issues/1752) (lista de modelos do Moonshot defasada em quatro gerações).
- **O Portkey:** `src/data/models.json` lista modelos sem nenhum campo de situação; 95 dos 126 que o autor cruzou já estavam aposentados.
- **O Thinker hoje:** o catálogo vem de OpenRouter e models.dev por `models-dev-sync.service.ts` (ADR 0003) e da descoberta por provedor em `model-discovery/`. Não verifiquei se há marcação de aposentado nem se o models.dev expõe um campo de status.
- **Mudança:** se o catálogo já traz status, esconder modelos aposentados do seletor e avisar na rota. Um feed externo novo não pode entrar (ADR 0003).
- **Valor:** baixo. **Esforço:** M. **Recomendação:** considerar, depois de checar o campo no models.dev.
- **Status:** aceita (2026-12-09, issue #771).

### P5: Erro dentro do stream deve virar erro ou fallback

- **Tipo:** bug. **Fontes:** [#1047](https://github.com/Portkey-AI/gateway/issues/1047) (2025-04, 6 reações, 10 comentários, a mais votada do período), [#1832](https://github.com/Portkey-AI/gateway/issues/1832) (2026-10-03), PR [#1839](https://github.com/Portkey-AI/gateway/pull/1839), PR [#1817](https://github.com/Portkey-AI/gateway/pull/1817).
- **O que acontece no Portkey:** o Bedrock responde 200 e manda só um evento `exception` no event stream. O gateway não o traduz (`src/providers/bedrock/messages.ts:546` devolve `undefined`), o cliente recebe 200 com corpo vazio e o fallback não dispara.
- **O Thinker hoje:** há aquecimento de stream e detecção de resposta vazia (`routing/proxy/stream-warmup.ts`, `empty-response.ts`) e o adaptador do ChatGPT tem veredito `error` (`chatgpt-adapter.ts:317`). O Bedrock passa pelo Runtime com Responses (`provider-client.ts:678`, `bedrock-runtime-capabilities.ts`), não pelo ConverseStream, então o caminho do bug não existe igual. **Não verifiquei** se um evento de falha do Bedrock Runtime como primeiro frame aciona o fallback.
- **Mudança:** um teste com um stream cujo primeiro frame é erro, esperando fallback e não 200 vazio.
- **Valor:** médio. **Esforço:** P (teste) a M (se achar falha). **Recomendação:** considerar. Pista para `api-bedrock` (ver abaixo).
- **Status:** aceita (2026-12-09, issue #754).

### P6: Provedores nativos que o Thinker não lista

- **Tipo:** funcionalidade. **Fontes:** PRs abertas e não mergeadas, quase todas de funcionários ou donos dos próprios provedores: Nebius ([#1765](https://github.com/Portkey-AI/gateway/pull/1765)), Databricks ([#1505](https://github.com/Portkey-AI/gateway/pull/1505), fechada), FriendliAI ([#1756](https://github.com/Portkey-AI/gateway/pull/1756), 4 comentários), CoreWeave ([#1925](https://github.com/Portkey-AI/gateway/pull/1925)), GMI Cloud ([#1935](https://github.com/Portkey-AI/gateway/pull/1935)), Sarvam ([#1911](https://github.com/Portkey-AI/gateway/pull/1911)), FlexAI ([#1830](https://github.com/Portkey-AI/gateway/pull/1830)). MiniMax, Moonshot, Cerebras, Requesty e Atlas Cloud já existem em `packages/shared/src/providers.ts` e `provider-urls.ts`.
- **O Thinker hoje:** `grep` em `packages/shared/src` não achou Nebius, Databricks, FriendliAI, CoreWeave, GMI, Sarvam nem FlexAI como provedores embutidos. Provedores personalizados (`routing/custom-provider/`) cobrem qualquer endpoint compatível com OpenAI.
- **Mudança:** só vale para os que têm base de usuários (Nebius, Databricks). O resto cabe como provedor personalizado.
- **Valor:** baixo. **Esforço:** P cada, mais o dossiê `api-*` correspondente. **Recomendação:** considerar Nebius e Databricks se o mantenedor os usa; os demais não.
- **Status:** recusada (2026-12-09, já funcionam como provedor custom).

### P7: Ferramentas nativas do Gemini e Gemini Live

- **Tipo:** funcionalidade. **Fontes:** PRs abertas [#1816](https://github.com/Portkey-AI/gateway/pull/1816) (`url_context`) e [#1929](https://github.com/Portkey-AI/gateway/pull/1929) (realtime/Gemini Live), sem reações.
- **O Thinker hoje:** `grep` por `url_context` não achou nada; não há endpoint realtime.
- **Valor:** baixo; nenhum pedido de usuário, só PRs de contribuidores. **Esforço:** M. **Recomendação:** não implementar por ora.
- **Status:** recusada (2026-12-09, recomendação do relatório).

### P8: Fallback que muda o teto de contexto servido

- **Tipo:** melhoria. **Fonte:** discussão [#1823](https://github.com/Portkey-AI/gateway/discussions/1823) (2026-09-26, 1 upvote, 1 comentário, de um operador de agente): o mesmo modelo lógico pode ser servido com 32K num provedor e 256K em outro, e o fallback no meio de uma sessão estoura o contexto sem aviso.
- **O Thinker hoje:** `routing/proxy/context-window-fit.ts` pula rotas cuja janela de contexto não comporta a estimativa do pedido (razão 0,95). Cobre o caso pela janela **declarada**; não cobre a janela **efetivamente servida**, que é um dado que o Thinker não tem.
- **Valor:** baixo. **Esforço:** M (precisaria medir ou configurar o teto por rota). **Recomendação:** não implementar; o mecanismo atual já cobre o que é conhecível.
- **Status:** recusada (2026-12-09, recomendação do relatório).

### P9: Orçamento e limite de taxa por metadado

- **Tipo:** recurso. **Fonte:** [#1169](https://github.com/Portkey-AI/gateway/issues/1169) (2025-06, 3 comentários, corpo vazio). No Portkey o recurso real está no plano de controle (hospedado).
- **O Thinker hoje:** limite de taxa em `routing/proxy/proxy-rate-limiter.ts`; não encontrei orçamento por metadado. Já registrado em [`recursos.md`](recursos.md) (itens 4 e 12-15).
- **Valor:** baixo para uso pessoal. **Esforço:** G. **Recomendação:** não implementar.
- **Status:** recusada (2026-12-09, recomendação do relatório).

## Catálogo da última rodada

### recurso

- [#1511](https://github.com/Portkey-AI/gateway/issues/1511) 2026-01, 3 comentários: preço flex da OpenAI. P2.
- [#1814](https://github.com/Portkey-AI/gateway/issues/1814) 2026-09, 0: campo de ciclo de vida em `models.json`. P4.
- [#1169](https://github.com/Portkey-AI/gateway/issues/1169) 2025-06, 3 comentários: limite por metadado. P9.
- [#1427](https://github.com/Portkey-AI/gateway/issues/1427) 2025-11, 2 comentários: metadados da config visíveis nos hooks. Sem proposta: o Thinker não tem hooks.
- [#1651](https://github.com/Portkey-AI/gateway/issues/1651) 1 comentário: `transformedData` em `hook_results`. Sem proposta: sem hooks.
- [#1438](https://github.com/Portkey-AI/gateway/issues/1438) e PR [#1886](https://github.com/Portkey-AI/gateway/pull/1886): operador `$length` no roteamento condicional. Sem proposta: o Thinker não tem roteamento condicional por config (ver `recursos.md` item 5).
- [#1851](https://github.com/Portkey-AI/gateway/issues/1851) assinatura Web Bot Auth de saída, [#1787](https://github.com/Portkey-AI/gateway/issues/1787) plugin de busca online, [#1833](https://github.com/Portkey-AI/gateway/issues/1833)/[#1654](https://github.com/Portkey-AI/gateway/issues/1654) política antes de executar ferramenta MCP: P3 ou sem proposta (dependem de serviço externo).

### melhoria

- [#1936](https://github.com/Portkey-AI/gateway/issues/1936) 2026-12, [#1469](https://github.com/Portkey-AI/gateway/issues/1469) e PR [#1891](https://github.com/Portkey-AI/gateway/pull/1891): o provedor compatível com OpenAI descarta campos fora de uma lista fixa (`structured_outputs`, `chat_template_kwargs` do vLLM), e `override_params` também não consegue injetá-los. Sem proposta: o Thinker remove campos por regra explícita em `routing/proxy/param-policy.ts`, não por lista de permitidos, então repassa o resto. Não testei com `chat_template_kwargs` de ponta a ponta.
- [#1217](https://github.com/Portkey-AI/gateway/issues/1217) 2025-07, 6 comentários: transcrição de áudio ignora `override_params` e exige `model`. Sem proposta: o Thinker não tem `override_params` (ver `parametros-e-modelos.md`).
- [#1848](https://github.com/Portkey-AI/gateway/issues/1848) e PR [#1860](https://github.com/Portkey-AI/gateway/pull/1860): `/v1/messages` para OpenAI/Google dá 500. Sem proposta: o Thinker converte `/v1/messages` para qualquer provedor (`anthropic-messages-adapter.ts`).
- [#1672](https://github.com/Portkey-AI/gateway/issues/1672) 4 comentários e [#1583](https://github.com/Portkey-AI/gateway/issues/1583): Responses API cai silenciosamente para chat completions com perda de campos (Azure AI, Bedrock). Sem proposta; pista para `api-azure`/`api-bedrock`.
- [#1823](https://github.com/Portkey-AI/gateway/discussions/1823): P8.
- [#1888](https://github.com/Portkey-AI/gateway/pull/1888), [#1633](https://github.com/Portkey-AI/gateway/pull/1633), [#1341](https://github.com/Portkey-AI/gateway/issues/1341): mapear `max_completion_tokens` para `max_tokens` em Groq e Cerebras. Sem proposta: o Thinker tem a conversão em `provider-client-converters.ts:115-186,474-494`.
- [#1640](https://github.com/Portkey-AI/gateway/issues/1640) e PR [#1889](https://github.com/Portkey-AI/gateway/pull/1889): preservar imagens geradas pelo OpenRouter. Sem proposta (não verifiquei o Thinker; pista para `api-openrouter`).
- [#1834](https://github.com/Portkey-AI/gateway/issues/1834) e PR [#1859](https://github.com/Portkey-AI/gateway/pull/1859): `cached_tokens` maior que `prompt_tokens` na tradução Anthropic para OpenAI. Sem proposta: o Thinker já faz `prompt_tokens` incluir o cache (`anthropic-adapter.ts:782-810`).

### funcionalidade

- PR [#1843](https://github.com/Portkey-AI/gateway/pull/1843) (aberta): `InvokeModel` nativo do Bedrock para Claude Messages ([#1842](https://github.com/Portkey-AI/gateway/issues/1842)). Sem proposta: o Thinker usa o Bedrock Runtime.
- PR [#1861](https://github.com/Portkey-AI/gateway/pull/1861): P4. PRs [#1816](https://github.com/Portkey-AI/gateway/pull/1816) e [#1929](https://github.com/Portkey-AI/gateway/pull/1929): P7. PRs de provedores: P6.
- PR [#1881](https://github.com/Portkey-AI/gateway/pull/1881) (aberta): roteador "Switchyard" no gateway Node. Sem proposta: promoção de produto.
- PR [#1343](https://github.com/Portkey-AI/gateway/pull/1343) (fechada, 2026-11-20): gateway MCP. Sem proposta: o Thinker já tem `packages/backend/src/mcp/`.
- PR [#1703](https://github.com/Portkey-AI/gateway/pull/1703) (fechada): entrada programática como biblioteca além da CLI. Sem proposta.

### bug

- [#1047](https://github.com/Portkey-AI/gateway/issues/1047) e [#1832](https://github.com/Portkey-AI/gateway/issues/1832): P5.
- [#1062](https://github.com/Portkey-AI/gateway/issues/1062): P1.
- [#1838](https://github.com/Portkey-AI/gateway/issues/1838), PR [#1858](https://github.com/Portkey-AI/gateway/pull/1858): mensagens `system` fora da primeira posição e texto do assistente junto de `tool_calls` somem na ida para o Google. Sem proposta: o Thinker junta todas as mensagens `system`/`developer` em `systemInstruction` (`google-adapter.ts:418-427`) e emite texto e `functionCall` como partes do mesmo turno (`:225-270`).
- [#1757](https://github.com/Portkey-AI/gateway/issues/1757): papel `tool` virava `function` e o Google dava 400. Sem proposta: o Thinker envia `functionResponse` em turno `user` (`google-adapter.ts:296-301`).
- [#1869](https://github.com/Portkey-AI/gateway/issues/1869), PR [#1870](https://github.com/Portkey-AI/gateway/pull/1870): no stream do Google, `functionCall` depois de parte `thought`/`text` é descartado e o índice do tool call volta a 0. Sem proposta: o Thinker percorre todas as partes e usa um contador de estado (`google-adapter.ts:703-737`).
- [#1799](https://github.com/Portkey-AI/gateway/pull/1799): `exclusiveMinimum`/`exclusiveMaximum` nos schemas de ferramenta do Vertex. Sem proposta: o Thinker já tira `exclusiveMinimum` (`google-adapter.ts:88`).
- [#1827](https://github.com/Portkey-AI/gateway/pull/1827): `thinkingConfig` e `usageMetadata` no Gemini 3/3.5. Sem proposta; pista para `api-google`.
- [#1896](https://github.com/Portkey-AI/gateway/pull/1896): UTF-8 quebrado entre chunks de JSONL. Sem proposta: `stream-writer.ts:411,486` e `stream-warmup.ts:255` usam `TextDecoder` com `{ stream: true }` (confirmei em `stream-writer.ts:428,550`).
- [#1863](https://github.com/Portkey-AI/gateway/pull/1863), [#1638](https://github.com/Portkey-AI/gateway/pull/1638), [#1798](https://github.com/Portkey-AI/gateway/pull/1798): chunks do Fireworks sem `choices` quebram a tradução. Sem proposta; não verifiquei o tratamento no Thinker.
- [#1906](https://github.com/Portkey-AI/gateway/pull/1906): tool calls da Cohere em stream fora do formato OpenAI. Sem proposta (Cohere não é provedor embutido).
- [#1862](https://github.com/Portkey-AI/gateway/pull/1862) e [#1902](https://github.com/Portkey-AI/gateway/pull/1902): `cache_control` (e TTL) perdido em resultado de ferramenta no Bedrock e no Anthropic via Vertex. Sem proposta; pista para `api-anthropic`.
- [#1718](https://github.com/Portkey-AI/gateway/issues/1718) (2026-07, segurança): a rota antiga `/v1/proxy/*` não passa pelo validador da allowlist de `custom-host`, permitindo SSRF e vazamento de credencial. Sem proposta: o Thinker tem `common/utils/ssrf-safe-fetch.ts`, usado em `provider-client.ts` e `custom-provider.service.ts`. Vale uma auditoria rápida de `routing/proxy/passthrough.ts`, que monta URL a partir de provedor e modelo do pedido, para confirmar que a validação de host também passa por lá (não li).
- [#1459](https://github.com/Portkey-AI/gateway/issues/1459): 403 intermitente por conteúdo do prompt (filtro do provedor). Sem proposta.
- [#1874](https://github.com/Portkey-AI/gateway/pull/1874), [#1895](https://github.com/Portkey-AI/gateway/pull/1895), [#1865](https://github.com/Portkey-AI/gateway/pull/1865), [#1871](https://github.com/Portkey-AI/gateway/pull/1871), [#1873](https://github.com/Portkey-AI/gateway/pull/1873): cookie malformado e logs ao vivo da UI local do Portkey. Sem proposta: UI específica deles.
- [#1915](https://github.com/Portkey-AI/gateway/issues/1915): o modelo padrão `tts-1` da OpenAI deixa de funcionar em 2027-01-06. Sem proposta: o Thinker não tem modelo padrão fixo para fala (não verifiquei a UI).

## Pistas para outros agentes

- `api-bedrock`: eventos de exceção em stream do Bedrock chegam como 200 sem corpo (#1047, #1832); confirmar o comportamento do Bedrock Runtime com Responses (P5). Também #1583 (Responses com ferramentas e arquivos no Bedrock) e #1862 (`cachePoint` com TTL).
- `api-azure` (ou equivalente): #1672 (Azure AI Inference sem Responses), limite de 40 caracteres no id de tool call (P1) e #1583 (`ModelNotFound` via Responses).
- `api-google`: #1827 (`thinkingConfig` no Gemini 3/3.5, `usageMetadata` no stream) e #1639 (`reasoning_effort` ignorado no `gemini-2.5-flash-lite`).
- `api-anthropic`: #1902 (`cache_control` perdido no Vertex Anthropic).
- `api-openrouter`: #1640 (imagens geradas) e #1889.
- `api-nebius`/`api-databricks`, se existirem: #1765 (Nebius migrou para Token Factory), P6.

## Histórico

- 2026-12-09: primeira rodada, corte de 90 dias. 14 discussões, 124 PRs e 61 issues lidas; 9 propostas criadas (P1 a P9), nenhuma reaberta.
