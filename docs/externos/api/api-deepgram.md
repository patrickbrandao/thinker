---
id: api-deepgram
categoria: api
entidade: Deepgram
agente: api-deepgram
thinker_ids: [deepgram]
revisado_em: 2026-12-13
versao_observada: docs 2026-12-13 (referência da API, guias de TTS e STT, página de preços); catálogo público `/v1/models` de 2026-12-13
---

# Deepgram (acesso por API)

Especificação mantida pelo agente `api-deepgram` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, transcrição de áudio gravado (`POST /v1/listen`), texto para fala (`POST /v1/speak`) e o catálogo de modelos (`GET /v1/models`). Streaming por WebSocket (inclusive Flux em `/v2/listen`), Voice Agent e inteligência de áudio ficam de fora.

## Resumo

- Base `https://api.deepgram.com`, autenticação `Authorization: Token <chave>` (a palavra é **`Token`**; `Bearer` é só para JWT temporário). Nenhuma superfície segue um protocolo base.
- STT: `POST /v1/listen?model=...` com o **áudio cru no corpo** e o `Content-Type` do áudio (ou JSON `{url}`). A transcrição fica em `results.channels[0].alternatives[0].transcript`, a duração em `metadata.duration`, o id em `metadata.request_id`.
- TTS: `POST /v1/speak?model=<voz>` com `{text}`; devolve áudio binário. O "modelo" já é a voz (`aura-2-thalia-en`). Limite de **2.000 caracteres** por pedido (413 acima). O cabeçalho `dg-char-count` traz os caracteres cobrados.
- `GET /v1/models` é **público** (responde 200 sem chave) e devolve `{stt[], tts[], languages{}}`. Em `stt` há uma entrada por idioma e versão: é preciso deduplicar por `canonical_name`.
- Sem chave de teste: as respostas de inferência abaixo vêm só da documentação. Ao vivo só foram vistos o catálogo e o 401.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Referência: STT gravado | <https://developers.deepgram.com/reference/speech-to-text/listen-pre-recorded> | 2026-12-13 |
| Guia: áudio gravado | <https://developers.deepgram.com/docs/pre-recorded-audio> | 2026-12-13 |
| Guia: detecção de idioma | <https://developers.deepgram.com/docs/language-detection> | 2026-12-13 |
| Modelos e idiomas de STT | <https://developers.deepgram.com/docs/models-languages-overview> | 2026-12-13 |
| Referência: TTS | <https://developers.deepgram.com/reference/text-to-speech/speak-request> | 2026-12-13 |
| Guia: TTS | <https://developers.deepgram.com/docs/text-to-speech> | 2026-12-13 |
| Guia: formatos de saída do TTS | <https://developers.deepgram.com/docs/tts-media-output-settings> | 2026-12-13 |
| Vozes de TTS | <https://developers.deepgram.com/docs/tts-models> | 2026-12-13 |
| Referência: modelos | <https://developers.deepgram.com/reference/manage/models/list> | 2026-12-13 |
| Erros | <https://developers.deepgram.com/docs/errors> | 2026-12-13 |
| Preços | <https://deepgram.com/pricing> | 2026-12-13 |
| Catálogo público | <https://api.deepgram.com/v1/models> | 2026-12-13 (567 entradas `stt`, 104 `tts`) |
| Changelog | <https://developers.deepgram.com/changelog> | não lido nesta revisão |
| SDK oficial | <https://github.com/deepgram/deepgram-js-sdk> | não lido nesta revisão |

Páginas lidas por resumo (WebFetch). Sondas sem credencial: `GET /v1/models` e um `POST` em `/v1/listen` e em `/v1/speak` para registrar o 401.

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.deepgram.com` | doc |
| Auth | `Authorization: Token <API_KEY>`; alternativa `Authorization: Bearer <JWT>` (token temporário, não a API key) | doc referência STT e TTS (2026-12-13) |
| STT gravado | `POST /v1/listen` com opções na query | doc |
| TTS | `POST /v1/speak` com opções na query | doc |
| Modelos | `GET /v1/models` (sem chave funciona); `include_outdated=true` inclui versões antigas | doc; sonda 2026-12-13 |

Não há endpoint compatível com OpenAI.

### Modelos

`GET /v1/models` devolve `{stt: [...], tts: [...], languages: {<código>: <nome>}}`.

- Entrada `stt`: `{name, canonical_name, architecture, languages[], version, uuid, batch, streaming, formatted_output, multilingual}`. O valor para o parâmetro `model` é `canonical_name` (ou um alias curto, abaixo). Há **uma entrada por conjunto de idiomas e versão** (138 entradas `nova-3-general` com `batch: true`); para listar modelos, agrupe por `canonical_name` e use só as com `batch: true` no endpoint gravado.
- Entrada `tts`: `{name, canonical_name, architecture, languages[], version, uuid, metadata{accent, age, color, display_name, image, sample, tags[], use_cases[]}}`. O id é `canonical_name` (`aura-2-thalia-en`); `name` é só o nome da voz (`thalia`).

Modelos de transcrição (`canonical_name` com `batch: true`, sonda 2026-12-13):

| Arquitetura | Ids | Estado |
|---|---|---|
| `nova-3` | `nova-3-general` (alias `nova-3`), `nova-3-medical`, `nova-3-pharma` | atual; `nova-3-general` cobre 193 códigos de idioma e é `multilingual` |
| `nova-2` | `nova-2-general` (alias `nova-2`), `nova-2-meeting`, `nova-2-phonecall`, `nova-2-finance`, `nova-2-conversationalai`, `nova-2-voicemail`, `nova-2-video`, `nova-2-medical`, `nova-2-drivethru`, `nova-2-automotive`, `nova-2-atc`, `nova-2-ea` | vigente; indicado para idiomas que o Nova-3 não cobre |
| `nova` | `nova-general` (alias `nova`), `nova-phonecall`, `nova-medical`, `nova-drivethru`, `nova-voicemail` | legado |
| `polaris` (Enhanced) | `enhanced-general` (alias `enhanced`), `enhanced-meeting`, `enhanced-phonecall`, `enhanced-finance`, `enhanced-automotive`, `enhanced-drivethru` | legado |
| `base` | `general` (alias `base`), `meeting`, `phonecall`, `finance`, `conversationalai`, `voicemail`, `video` | legado; **padrão quando `model` é omitido** (`base-general`) |
| `whisper` | `whisper-tiny`, `whisper-base`, `whisper-small`, `whisper-medium`, `whisper-large` (a documentação também aceita `whisper`) | vigente, com limite de concorrência menor |

Os aliases curtos (`nova-3`, `nova-2`, `enhanced`, `base`) vêm da documentação e **não aparecem como `canonical_name`** no catálogo. Flux (`flux-general-en`, `flux-general-multi`) é só streaming em `/v2/listen` e não está no catálogo. Entradas a ignorar: `phoneme`, `general-polaris`, `*-dQw4w9WgXcQ`.

Modelos de fala (sonda 2026-12-13): 92 vozes `aura-2-<voz>-<idioma>` (`en`, `es`, `de`, `fr`, `nl`, `it`, `ja`) e 12 vozes Aura-1 `aura-<voz>-en` (`aura-asteria-en`, `aura-luna-en`, `aura-stella-en`, `aura-athena-en`, `aura-hera-en`, `aura-orion-en`, `aura-arcas-en`, `aura-perseus-en`, `aura-angus-en`, `aura-orpheus-en`, `aura-helios-en`, `aura-zeus-en`). Padrão quando `model` é omitido: `aura-asteria-en`. Não há voz em português.

### Capacidades e parâmetros

- STT, query: `model`, `language` (BCP-47, padrão `en`), `detect_language` (`true` ou lista de códigos; só áudio gravado; sobrepõe `language`), `smart_format`, `punctuate`, `diarize`, `utterances`, `paragraphs`, `keyterm` (Nova-3), `keywords`, `redact`, `summarize`, `topics`, `intents`, `sentiment`, `callback`, `mip_opt_out`, `tag`, `version`.
- Detecção de idioma: cobre 35 idiomas; devolve `detected_language` e `language_confidence` por canal (Whisper não devolve a confiança). Com `detect_language=true` e um `model`, a Deepgram tenta o modelo pedido e cai para Nova-3, Nova-2, Nova, Enhanced e Base se ele não atende o idioma.
- STT, corpo: áudio binário com o `Content-Type` do arquivo (`audio/wav`, `audio/mpeg`...) ou JSON `{"url": "..."}` com `Content-Type: application/json`. Até 2 GB; pedidos acima de 10 min de processamento (20 min no Whisper) dão 504.
- TTS, query: `model`, `encoding`, `container`, `sample_rate`, `bit_rate`, `speed` (multiplicador, padrão 1), `callback`, `mip_opt_out`, `tag`. Corpo `{"text": "..."}` (`Content-Type: application/json` ou `text/plain`; outro tipo dá 415).

Combinações de saída do TTS (doc tts-media-output-settings, 2026-12-13):

| `encoding` | `container` | `sample_rate` | `bit_rate` | `Content-Type` da resposta |
|---|---|---|---|---|
| `linear16` | `wav` (padrão) ou `none` | 8000, 16000, 24000 (padrão), 32000, 48000 | n/a | `audio/wav`; com `none`, `audio/l16;rate=24000` |
| `mulaw`, `alaw` | `wav` (padrão) ou `none` | 8000 (padrão), 16000 | n/a | `audio/wav`; com `none`, `audio/mulaw;rate=8000` ou `audio/alaw;rate=8000` |
| `mp3` | n/a | fixo 22050 | 32000, 48000 (padrão) | `audio/mpeg` |
| `opus` | `ogg` | fixo 48000 | 4000 a 650000 (padrão 12000) | `audio/ogg;codecs=opus` |
| `flac` | n/a | 8000, 16000, 22050, 32000, 48000 | n/a | `audio/flac` |
| `aac` | n/a | fixo 22050 | 4000 a 192000 (padrão 48000) | `audio/aac` |

A documentação se contradiz sobre o `encoding` padrão (a referência diz `mp3`, o guia de formatos diz `linear16`): envie `encoding` sempre.

### Uso e cobrança

- STT: cobrado por segundo de áudio processado, sem mínimo nem arredondamento. A duração vem em `metadata.duration` (segundos, decimal). Não há objeto `usage`.
- TTS: cobrado por caractere do texto de entrada. A contagem vem no cabeçalho `dg-char-count`; os outros cabeçalhos documentados são `dg-request-id`, `dg-model-name`, `dg-model-uuid`, `content-type` e `transfer-encoding: chunked`.

### Preços

Preço de lista Pay As You Go (doc pricing, 2026-12-13); o plano Growth tem de 10 a 17% de desconto.

| Item | Preço | Unidade |
|---|---|---|
| Nova-3 monolíngue, gravado | US$ 0,0043 | por minuto de áudio |
| Nova-3 multilíngue, gravado | US$ 0,0052 | por minuto |
| Whisper Large, gravado | US$ 0,0048 | por minuto |
| Nova-3 monolíngue / multilíngue, streaming | US$ 0,0048 / US$ 0,0058 | por minuto (promocional) |
| Flux inglês / multilíngue, streaming | US$ 0,0065 / US$ 0,0078 | por minuto |
| Aura-2 | US$ 0,030 | por 1.000 caracteres |
| Aura-1 | US$ 0,015 | por 1.000 caracteres |
| Adicionais de STT gravado | redação US$ 0,0020; keyterm US$ 0,0013; diarização incluída | por minuto |

Nova-2, Nova, Enhanced e Base não têm preço por minuto na página; o FAQ dá valores legados por hora (Nova-2 streaming US$ 0,35/h, Enhanced US$ 0,99/h, Base US$ 0,87/h) só para implantações existentes. "Multilíngue" é o preço quando o pedido usa `language=multi` ou detecção de vários idiomas (não confirmado em qual parâmetro exato a cobrança muda).

### Limites e erros

- Limite por pedidos em andamento no projeto; acima dele, 429. Valores por plano não estão na documentação lida.
- Corpo de erro legado: `{err_code, err_msg, request_id}`; algumas rotas usam `{category, message, details, request_id}`; o 503 do TTS usa `error_code` no lugar de `err_code`. Cabeçalhos `dg-request-id` e `dg-error`.

| Status | `err_code` | Significado |
|---|---|---|
| 400 | `Bad Request`, `INVALID_QUERY_PARAMETER`, `PAYLOAD_ERROR` | áudio ilegível ou corrompido; modelo ou parâmetro inválido; JSON inválido |
| 401 | `INVALID_AUTH` | chave inválida |
| 401 / 403 | `INSUFFICIENT_PERMISSIONS` | chave ou projeto sem acesso ao modelo ou recurso |
| 402 | `ASR_PAYMENT_REQUIRED` | créditos insuficientes |
| 413 | `PAYLOAD_TOO_LARGE` / `Payload Too Large` | corpo do TTS acima de 2 MB / texto acima de 2.000 caracteres |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` do TTS inválido |
| 422 | `ASR_UNPROCESSABLE_ENTITY` / `UNPROCESSABLE_ENTITY` | upload interrompido ou lento / o modelo de TTS falhou |
| 429 | `TOO_MANY_REQUESTS` | limite de concorrência (retentável com backoff) |
| 503, 504 | — | indisponível; tempo esgotado |

### Formato na rede

Nenhuma superfície segue um protocolo base; a estrutura completa fica aqui.

#### `POST /v1/listen` (nativo Deepgram, áudio gravado)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Query `model`, `language` ou `detect_language`, `smart_format` etc.; cabeçalhos `Authorization: Token <chave>` e `Content-Type` do áudio; corpo = bytes do áudio. Alternativa: `Content-Type: application/json` com `{url}` | doc <https://developers.deepgram.com/docs/pre-recorded-audio> e referência (2026-12-13) | não verificado em produção |
| Resposta | `{metadata: {request_id, sha256, created, duration, channels, models[], model_info{}, transaction_key: "deprecated"}, results: {channels: [{alternatives: [{transcript, confidence, words: [{word, start, end, confidence, punctuated_word?, speaker?}], paragraphs?, languages?}], detected_language?, language_confidence?}], utterances?[]}}`. Com `callback`: só `{request_id}` | doc referência e language-detection (2026-12-13) | não verificado em produção |
| Uso | `metadata.duration` (segundos de áudio, base da cobrança); sem `usage` nem tokens | doc pre-recorded-audio, pricing | não verificado em produção |
| Stream | n/a (o streaming é WebSocket, fora do escopo) | doc | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{err_code, err_msg, request_id}`; cabeçalhos `dg-request-id`, `dg-error` | doc errors (2026-12-13) | sonda 2026-12-13: POST sem credencial → 401 `{"err_code":"INVALID_AUTH","err_msg":"Invalid credentials.","request_id":"..."}`, cabeçalhos `dg-error: Invalid credentials.` e `dg-request-id` |

#### `POST /v1/speak` (nativo Deepgram, áudio binário)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Query `model` (a voz), `encoding`, `container`, `sample_rate`, `bit_rate`, `speed`; cabeçalhos `Authorization: Token <chave>`, `Content-Type: application/json`; corpo `{text}` com até 2.000 caracteres | doc referência e guia TTS (2026-12-13) | não verificado em produção |
| Resposta | Áudio binário em pedaços (`transfer-encoding: chunked`); `Content-Type` conforme a tabela de combinações (`audio/mpeg` para `mp3`) | doc tts-media-output-settings (2026-12-13) | não verificado em produção |
| Uso | Cabeçalhos `dg-char-count` (caracteres do texto), `dg-model-name`, `dg-model-uuid`, `dg-request-id`; sem corpo JSON | doc guia TTS (2026-12-13) | não verificado em produção |
| Stream | A própria resposta HTTP já chega em pedaços e pode ser tocada a partir do primeiro byte; sem eventos nem terminador | doc guia TTS | não verificado em produção |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{err_code, err_msg, request_id}` ou `{category, message, details, request_id}`; 413 para texto longo; 503 com `error_code` | doc errors (2026-12-13) | sonda 2026-12-13: POST sem credencial → 401 `INVALID_AUTH`, mesmo corpo e cabeçalhos do `/v1/listen` |

#### `GET /v1/models` (nativo Deepgram)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Sem corpo; `include_outdated?`; a referência pede `Authorization: Token`, mas a rota responde sem credencial | doc <https://developers.deepgram.com/reference/manage/models/list> (2026-12-13) | sonda 2026-12-13: 200 sem credencial |
| Resposta | `{stt: [{name, canonical_name, architecture, languages[], version, uuid, batch, streaming, formatted_output, multilingual}], tts: [{name, canonical_name, architecture, languages[], version, uuid, metadata{accent, age, color, display_name, image, sample, tags[], use_cases[]}}], languages: {código: nome}}` | doc (não cita `languages`, `multilingual`, `display_name`) | sonda 2026-12-13: 567 `stt`, 104 `tts`; `architecture` em `stt`: `nova-3`, `nova-2`, `nova`, `polaris`, `base`, `whisper`, `unknown`; em `tts`: `aura-2`, `aura` |
| Uso | n/a | — | n/a |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | n/a (pública) | — | n/a |

## Como o Thinker implementa hoje

O provedor `deepgram` ainda **não está cadastrado** em `packages/shared/src/providers.ts`. O que existe é trabalho em andamento, não versionado, na árvore local de 2026-12-13 (as linhas podem mudar):

- STT: `POST {base}/v1/listen?model=<modelo>&smart_format=true` mais `language=<x>` ou, sem idioma, `detect_language=true`; corpo = bytes do arquivo com o mimetype recebido (ou `application/octet-stream`). Lê `results.channels[0].alternatives[0].transcript`, `metadata.duration`, `metadata.request_id` e `channels[0].detected_language` (`packages/backend/src/routing/services/audio-services.ts:225-235`, `:272-295`).
- TTS: `POST {base}/v1/speak?model=<modelo>&encoding=...` com `{text}`; mapa `mp3 → mp3`, `opus → opus`, `aac → aac`, `flac → flac`, `wav → linear16` + `container=wav`, `pcm → linear16` + `container=none` (`packages/backend/src/routing/services/speech-services.ts:129-136`, `:216-227`). Unidades de cobrança = `input.length`; `dg-char-count` não é lido.
- Preços semeados: `nova*` US$ 0,0043 por minuto; `aura*` US$ 0,03 por mil caracteres (`packages/backend/src/routing/services/service-price-seeds.ts:143-146`).
- Não há descoberta de modelos para o provedor.

Pontos no código:

- `packages/backend/src/routing/services/audio-services.ts`
- `packages/backend/src/routing/services/speech-services.ts`
- `packages/backend/src/routing/services/service-price-seeds.ts`
- `packages/backend/src/model-discovery/service-models.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | quebra | `/v1/speak` recusa texto acima de 2.000 caracteres (413) e o Thinker repassa o `input` inteiro. Sugestão: recusar antes com erro claro ou dividir o texto e concatenar o áudio (`speech-services.ts:216-227`) | providers | — | aberta |
| G2 | degradação | A semente cobra toda voz `aura*` a US$ 0,03 por mil caracteres, mas Aura-1 (`aura-<voz>-en`, sem `-2-`) custa US$ 0,015. Whisper Large (US$ 0,0048 por minuto) e Nova-3 multilíngue (US$ 0,0052) também não têm regra (`service-price-seeds.ts:143-146`) | providers | — | aberta |
| G3 | degradação | Sem `Content-Type` do arquivo o Thinker envia `application/octet-stream`; a Deepgram identifica o formato pelo conteúdo na maioria dos casos, mas o guia pede o tipo do áudio. Conferir com chave real (`audio-services.ts:231`) | providers | — | aberta |
| G4 | oportunidade | Descoberta pelo catálogo público `GET /v1/models`: transcrição = `stt[]` com `batch: true`, agrupado por `canonical_name` e filtrado por `architecture` (`nova-3`, `nova-2`, `nova`, `whisper`, `polaris`); fala = `tts[].canonical_name`. A rota não exige chave e é tráfego para o provedor configurado | providers | — | aberta |
| G5 | oportunidade | Ler `dg-char-count` como unidade cobrada do TTS e `language_confidence` na resposta detalhada do STT | providers | — | aberta |

## Verificações para o mantenedor com chave real

- `POST /v1/listen?model=nova-3&detect_language=true` com um WAV curto em português: corpo completo, `detected_language`, `language_confidence`, `metadata.duration` e `metadata.models`.
- O mesmo com `Content-Type: application/octet-stream` (G3).
- `POST /v1/speak?model=aura-2-thalia-en&encoding=mp3`: cabeçalhos `dg-char-count`, `dg-model-name`, `content-type`; e o mesmo com `encoding=linear16&container=none` e com `encoding=opus`.
- Texto de 2.001 caracteres em `/v1/speak`: status e corpo (G1).
- Sem `encoding`: qual formato vem por padrão (a documentação se contradiz).

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão. Contrato de STT gravado, TTS e catálogo; sondas sem credencial (catálogo público e 401 de `/v1/listen` e `/v1/speak`). Não há chave de teste: respostas de inferência só pela documentação. Lacunas G1 a G5 abertas, sem issues (a pedido do Principal).
