# ADR 0021 — Estado no gateway: Responses, conversas, segundo plano e arquivos

- **Status:** aceito
- **Data:** 2026-12-13
- **Substitui:** a regra "o gateway não guarda respostas" (erro M303 para `previous_response_id`, `conversation` e `item_reference`)
- **Relacionado:** [ADR 0005](0005-modo-autonomo.md), [ADR 0013](0013-gravacoes-no-postgres.md), [ADR 0020](0020-embeddings-e-transcricao-roteadas.md)

## Contexto

A API Responses da OpenAI tem estado: o cliente manda só o turno novo e cita a resposta anterior. O Thinker recusava essas referências, porque o estado ficaria preso ao provedor que respondeu, e uma conversa roteada muda de provedor no meio. Clientes que dependem disso (Vercel AI SDK no padrão, Open WebUI com Responses com estado, SDKs da OpenAI) quebravam. Também faltavam respostas em segundo plano, compactação remota (Codex), `/v1/files` e conclusões de chat guardadas.

Na entrevista de 13/12/2026 o mantenedor aceitou todas elas.

## Decisão

1. **O estado mora no Thinker, nunca no provedor.** Toda chamada ao provedor sai com `store: false` e `include: ["reasoning.encrypted_content"]`. O Thinker guarda cada resposta e remonta o `input` inteiro a partir da cadeia de `previous_response_id` ou da conversa. Por isso continuar uma conversa funciona em qualquer rota, inclusive nas traduzidas, e depois de trocar de modelo.
2. **O que é guardado.** Uma linha por resposta em `stored_responses`, só com os itens do próprio pedido e a resposta (o histórico não é copiado). Conversas ficam em `gateway_conversations` e `gateway_conversation_items`.
3. **Quando guardar.** Como na OpenAI, por padrão, e nunca com `store: false`. A exceção é o harness com os logs desligados: nele só é guardado o que pede estado (`store: true`, `previous_response_id`, `conversation` ou `background`).
4. **Prazo e dono.** A retenção é a dos logs (harness, organização, ambiente). O estado pertence ao harness que o criou: outra chave não o lê.
5. **Referência perdida** continua sendo o erro `M303`, agora com `code: previous_response_not_found`, que os clientes já tratam reenviando a conversa.
6. **Compactação.** Onde o provedor aceita `compaction_trigger`, o item lacrado dele é repassado. Nas outras rotas o Thinker pede um resumo ao modelo e o devolve como item `compaction` com conteúdo próprio, legível por qualquer modelo depois. O harness pode fixar o modelo que escreve os resumos.
7. **Segundo plano e tarefas.** `background: true` na Responses e `POST /v1/async/<rota>` nas demais rodam no processo do gateway. O fim pode ser consultado ou entregue no endereço do cabeçalho `x-thinker-webhook`, assinado com a chave do harness. Tarefas não sobrevivem a um reinício: ficam como `failed`.
8. **WebSocket.** `WS /v1/responses` segue o modo WebSocket da OpenAI. A conexão lembra as últimas respostas, mesmo com `store: false`. Quando o turno é servido pela OpenAI com chave e sem proxy de saída, o Thinker também fala WebSocket com ela e manda só os itens que faltam; nos demais casos usa HTTP.
9. **Arquivos.** `/v1/files` entrega o arquivo a um provedor (OpenAI, Anthropic, Mistral ou xAI) e guarda só qual conexão ficou com ele. Um pedido que cita o `file_id` é roteado apenas para essa conexão (`M307` quando a rota não a tem).
10. **Webhooks** não alcançam a rede interna, porque qualquer chave de harness escolhe o endereço. `THINKER_WEBHOOK_ALLOW_PRIVATE=true` libera.

## Consequências

- O banco cresce com as conversas guardadas. A limpeza diária cobre.
- Remontar o histórico reenvia os tokens de entrada, como já acontece com clientes sem estado; o cache de prompt do provedor absorve parte disso.
- Ferramentas hospedadas da OpenAI cujo resultado só existe no servidor dela não são reproduzidas em turnos seguintes por outro provedor.
