# Códigos de erro do Thinker

Toda falha gerada pelo próprio Thinker (e não pelo provedor) traz um código `M###` no texto, no formato `[🦚 Thinker M100] ... See <link>`. O link aponta para a seção correspondente desta página. O catálogo canônico fica em `packages/backend/src/common/errors/error-codes.ts`.

**Como o erro chega ao cliente.** Para quem pede stream (`stream: true` ou `Accept: text/event-stream`), os erros de roteamento (`M100`, `M101`, `M102`, `M200`, `M301`, `M302`) vêm como uma resposta HTTP 200 do assistente, para a interface de chat exibir o texto. Os demais clientes (ferramentas, pipelines, extratores de memória) recebem o status real com o envelope do protocolo (`{error}` da OpenAI ou `{type: "error"}` da Anthropic) e o cabeçalho `X-Thinker-Error-Code`: `404 model_not_found` para `M302`, `429` para `M200` e `503` para os demais. Assim o texto do erro nunca é tomado como resposta do modelo.

## M001

**Cabeçalho Authorization ausente.** Envie a chave como `Authorization: Bearer thk_<sua-chave>` ou `x-api-key: thk_<sua-chave>`.

## M002

**Token Bearer vazio.** Cole a chave do Thinker no cabeçalho.

## M003

**Formato de chave inválido.** Chaves do Thinker começam com `thk_`. Copie a sua no dashboard.

## M004

**Chave expirada.** Gere uma nova chave no dashboard.

## M005

**Chave não reconhecida.** Ela pode ter sido rotacionada ou apagada. Copie a chave atual no dashboard.

## M006

**Chaves conflitantes.** Os cabeçalhos `Authorization` e `x-api-key` trazem credenciais diferentes. Envie a chave em só um deles, ou a mesma nos dois.

## M007

**Chave desativada ou revogada.** A chave existe, mas foi desativada ou revogada no dashboard. Use outra chave do harness ou reative esta na aba de chaves do harness.

## M008

**IP de origem não permitido.** A chave de API usada só é aceita a partir das listas de prefixos IP marcadas nela, e o endereço de origem da requisição não está em nenhuma delas. A resposta é HTTP 403. Inclua o endereço (ou o prefixo) numa das listas, ou desligue a restrição da chave (guia Chaves de API do harness).

## M100

**Chave de API do provedor ausente.** Cadastre a chave do provedor na página de roteamento do agente.

## M101

**Nenhum modelo para rotear.** Escolha um modelo padrão para o agente no dashboard.

## M102

**Credenciais de assinatura inutilizáveis.** O Thinker não conseguiu renovar o OAuth da assinatura. Reconecte o provedor no dashboard.

## M200

**Limite de uso excedido.** O agente atingiu um limite configurado. Ajuste-o na página de limites do agente.

## M201

**Limite de requisições por organização (tenant) excedido.** Aguarde alguns segundos e tente de novo.

## M202

**Limite de requisições por IP excedido.** Aguarde alguns segundos e tente de novo.

## M203

**Limite de concorrência excedido.** Há requisições simultâneas demais; aguarde um momento.

## M300

**Array `messages` ausente.** O corpo da requisição precisa do campo `messages`.

## M301

**Modelo virtual sem rota disponível.** O `model` pedido é um modelo virtual ativo do harness, mas nenhuma rota da cadeia dele está disponível agora: o provedor, o modelo ou a credencial de cada rota sumiu, ou nenhuma rota atende ao modo de resposta do virtual. Um virtual sem nenhum modelo cai no mesmo caso. O Thinker não cai para `auto` nem para outra regra, e o pedido não chega a nenhum provedor. A mensagem muda conforme a opção "Continue on Default":

- **desligada:** a mensagem sugere `Fix its chain, or turn on "Continue on Default"`, isto é, corrija a cadeia ou ligue a opção;
- **ligada:** a mensagem diz que o tier Default em que ele continua também não tem rota disponível (`Fix its chain or the Default tier`); corrija a cadeia do virtual ou o tier `default`.

As duas correções ficam na tela Routing do harness. O cabeçalho `X-Thinker-Virtual-Model` da resposta traz o nome do virtual (veja [os cabeçalhos](usuario/provedores-e-roteamento.md#cabeçalhos-de-resposta-x-thinker)).

## M302

**Modelo indisponível.** O modelo pedido não está disponível para este agente. Use `GET /v1/models` para listar os IDs disponíveis, ou habilite o provedor para o agente no dashboard.

## M303

**Resposta guardada não encontrada.** A requisição da Responses API cita um `previous_response_id`, uma `conversation` ou um item `item_reference` que o Thinker não tem. Ele guarda as respostas por harness, pelo prazo de retenção de logs, exceto as pedidas com `store: false` e, quando os logs do harness estão desligados, as que não pedem `store: true`. Envie a conversa inteira em `input`.

## M304

**Modelo de decisão não aceito em rotas de chat.** O modelo solicitado é exclusivamente de decisão (`output_modality: 'decisions'`) e não suporta geração de texto em `/v1/chat/completions`, `/v1/responses` ou `/v1/messages`. Use `POST /v1/systemone` ou `POST /v1/decisions`.

## M305

**Provedor ou tipo de conta sem suporte a decisões.** A combinação `(provider, auth_type)` escolhida não oferece API nativa de decisões (ex.: assinaturas ChatGPT `sub-openai` e Code Assist `sub-gemini`, ou provedores sem endpoint de decisão) ou possui restrição contratual para emulação (`sub-byteplus`, `sub-xiaomi`).

## M306

**Emulação por LLM exige habilitação explícita.** O modelo solicitado é um LLM generativo de chat e não pode responder em rotas de decisão sem opt-in explícito (`decision_emulation_enabled` no modelo virtual ou cabeçalho `x-thinker-decision-emulate: true`).

## M307

**Arquivo de outro provedor.** A requisição cita um arquivo enviado por `/v1/files`, que só existe no provedor que o recebeu, e nenhum modelo da rota usa uma chave de API desse provedor. Escolha um modelo dele ou envie o conteúdo do arquivo na própria mensagem.

## M310

**Ferramentas hospedadas indisponíveis nesta rota.** O harness está com **Ferramentas hospedadas** em **Recusar (400)** e nenhuma rota do modelo pedido executa as ferramentas da requisição (a mensagem diz quais). Remova as ferramentas, inclua na cadeia um provedor que fale a mesma API da requisição ou volte a opção para **Remover e avisar** nas configurações do harness.

## M311

**Nenhuma rota aceita áudio.** A requisição traz `input_audio` e todas as rotas do modelo pedido usam uma API sem entrada de áudio (Messages da Anthropic ou Kiro). Inclua um modelo que aceite áudio do Gemini, da OpenAI ou do OpenRouter.

## M500

**Erro interno.** Algo falhou no Thinker. Tente de novo em instantes; se persistir, veja os logs do servidor.
