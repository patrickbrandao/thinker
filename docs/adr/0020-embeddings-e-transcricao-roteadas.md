# ADR 0020 — Embeddings e transcrição roteadas

- **Status:** aceito
- **Data:** 2026-12-13
- **Substitui:** a decisão de 2026-11-05 (embeddings e transcrição como repasse direto, sem ADR)
- **Relacionado:** [ADR 0004](0004-modelos-virtuais-por-harness.md) (modelos virtuais), [ADR 0005](0005-modo-autonomo.md)

## Contexto

Desde 05/11/2026, `POST /v1/embeddings` e `POST /v1/audio/transcriptions` eram um repasse direto: o Thinker trocava a chave e encaminhava o corpo ao provedor do modelo. Isso deixava essas duas rotas fora de tudo o que o chat já tinha:

- só alcançavam provedores no formato OpenAI (nada de Gemini, Cohere, Deepgram ou ElevenLabs);
- não aceitavam modelo virtual nem fallback;
- não eram gravadas em Requests, não tinham custo e não contavam nos limites do harness.

O rerank já era roteado (issue #768), e as rotas novas de serviço (`/v1/completions`, `/v1/moderations`, `/v1/ocr`, `/v1/audio/translations`) nasceram no motor `ServiceProxyService`.

Na entrevista de 13/12/2026 o mantenedor aceitou rotear as duas rotas como o rerank.

## Decisão

1. **Roteamento.** `POST /v1/embeddings` e `POST /v1/audio/transcriptions` passam pelo motor de serviços: o `model` é um modelo virtual do harness (com a cadeia de fallback dele) ou um modelo explícito (`provedor/modelo`, id do catálogo, nome nu único). `auto` não vale. Um id nu ainda não listado (`text-embedding-3-small`, `whisper-1`) continua valendo quando o provedor que o nome indica está conectado, para não quebrar quem já usava o repasse.
2. **Registro e custo.** Cada chamada vira uma requisição (`requests.api_mode` = `embeddings` ou `transcriptions`) e uma linha de tentativa por rota, com tokens ou segundos de áudio, custo e os cabeçalhos `X-Thinker-Provider` e `X-Thinker-Cost-USD`. Os limites do harness passam a valer.
3. **Tradução de formato.** O cliente sempre fala o formato OpenAI. O Thinker traduz para o formato próprio de:
   - embeddings: Gemini (`batchEmbedContents`), Cohere (`/v2/embed`), Voyage e Jina (nomes de campo próprios);
   - transcrição: Gemini (`generateContent` com o áudio embutido), Deepgram (`/v1/listen`) e ElevenLabs (`/v1/speech-to-text`).
   A resposta volta no formato OpenAI, inclusive `encoding_format: "base64"` e `response_format` `json`, `text` e `verbose_json`.
4. **Streaming.** `stream=true` na transcrição é repassado evento a evento quando o provedor transmite (OpenAI). Quando o provedor responde de uma vez, o Thinker emite os eventos `transcript.text.delta` e `transcript.text.done` com o texto inteiro, para o cliente não precisar de dois caminhos.
5. **Fora do escopo.** Entrada de tokens (`input` como array de inteiros) só segue para provedores de formato OpenAI. Embeddings multimodais e Bedrock Titan ficam para quando houver a conexão Bedrock por SigV4.

## Consequências

- Uma chamada que antes só era repassada agora pode ser recusada pelo limite do harness (M3xx) e aparece em Requests e nos custos.
- A resposta de erro do provedor deixa de ser repassada byte a byte: segue o formato de erro das rotas roteadas, com `source: "provider"`.
- O método de repasse do controlador foi removido; `passthrough.ts` continua servindo `POST /v1/messages/count_tokens`.
