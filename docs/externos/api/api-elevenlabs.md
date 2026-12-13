---
id: api-elevenlabs
categoria: api
entidade: ElevenLabs
agente: api-elevenlabs
thinker_ids: [elevenlabs]
revisado_em: 2026-12-13
versao_observada: docs 2026-12-13 (referência da API, página de modelos e de preços); sondas com chave de teste em 2026-12-13
---

# ElevenLabs (acesso por API)

Especificação mantida pelo agente `api-elevenlabs` conforme [`.claude/external-research.md`](../../../.claude/external-research.md). O agente principal se baseia neste arquivo para escrever código compatível. Índice: [docs/externos](../README.md).

Escopo: só o que o Thinker usa, isto é, texto para fala (`/v1/text-to-speech`), fala para texto (`/v1/speech-to-text`), listagem de modelos e de vozes. Agentes, dublagem, música, clonagem e as APIs realtime por WebSocket ficam de fora.

## Resumo

- Base `https://api.elevenlabs.io`, autenticação pelo cabeçalho **`xi-api-key`** (não é `Authorization: Bearer`). Nenhuma superfície segue um protocolo base.
- TTS: `POST /v1/text-to-speech/{voice_id}?output_format=...` devolve o áudio binário (`audio/mpeg` por padrão). A voz vai no **caminho**, o modelo no corpo (`model_id`).
- **O cabeçalho `character-cost` não é a contagem de caracteres**: é o custo em **créditos**. Na sonda, 40 caracteres custaram 16 (Multilingual v2) e 8 (Flash v2.5), ou seja, 0,4 crédito por caractere vezes o `character_cost_multiplier` do modelo. Para cobrar por caractere, conte o texto enviado.
- STT: `POST /v1/speech-to-text` (multipart, `model_id` obrigatório) devolve `{language_code, language_probability, text, words[], audio_duration_secs, transcription_id}`. `language_code` veio em **ISO 639-3** (`por`), não 639-1.
- `GET /v1/models` lista **só modelos de voz** (TTS e voice changer). Os modelos de STT (`scribe_*`) **não aparecem** e precisam de lista fixa.
- Formatos de saída têm trava por plano: `wav_44100` e `pcm_44100` exigem o plano Pro (403 `output_format_not_allowed` no Starter); `mp3_44100_192` exige Creator.

## Fontes da verdade

| Fonte | Link | Última versão vista |
|---|---|---|
| Referência: TTS convert | <https://elevenlabs.io/docs/api-reference/text-to-speech/convert> | 2026-12-13 |
| Referência: TTS stream | <https://elevenlabs.io/docs/api-reference/text-to-speech/stream> | 2026-12-13 |
| Referência: STT convert | <https://elevenlabs.io/docs/api-reference/speech-to-text/convert> | 2026-12-13 |
| Referência: modelos | <https://elevenlabs.io/docs/api-reference/models/list> | 2026-12-13 |
| Referência: vozes (v2) | <https://elevenlabs.io/docs/api-reference/voices/search> | 2026-12-13 |
| Autenticação | <https://elevenlabs.io/docs/api-reference/authentication> | 2026-12-13 |
| Modelos (visão geral) | <https://elevenlabs.io/docs/overview/models> | 2026-12-13 |
| STT (capacidades) | <https://elevenlabs.io/docs/overview/capabilities/speech-to-text> | 2026-12-13 |
| Preços da API | <https://elevenlabs.io/pricing/api> | 2026-12-13 |
| Changelog | <https://elevenlabs.io/docs/changelog> | não lido nesta revisão |
| SDK oficial | <https://github.com/elevenlabs/elevenlabs-python> | não lido nesta revisão |

Páginas lidas por resumo (WebFetch). As linhas marcadas `sonda 2026-12-13` vêm de chamadas reais feitas com uma chave de teste cedida pelo Principal (plano Starter), com entradas mínimas; a chave nunca foi lida nem impressa. Isso vai além da sonda sem credencial do procedimento e foi autorizado para esta revisão.

## Contrato

### Endpoints e autenticação

| Item | Valor | Fonte |
|---|---|---|
| Base URL | `https://api.elevenlabs.io`; alternativas `https://api.us.elevenlabs.io` e residência de dados `api.eu.residency.elevenlabs.io`, `api.in.residency.elevenlabs.io`, `api.sg.residency.elevenlabs.io` | doc TTS convert (2026-12-13) |
| Auth | Cabeçalho `xi-api-key: <chave>`. Chaves podem ser restritas por endpoint, cota de créditos e IP (403 fora da lista) | doc authentication (2026-12-13); sonda 2026-12-13 |
| TTS | `POST /v1/text-to-speech/{voice_id}` (áudio inteiro) e `POST /v1/text-to-speech/{voice_id}/stream` (mesmo corpo, áudio em pedaços) | doc; sonda 2026-12-13 |
| STT | `POST /v1/speech-to-text` (`multipart/form-data`) | doc; sonda 2026-12-13 |
| Modelos | `GET /v1/models` (exige chave) | sonda 2026-12-13 |
| Vozes | `GET /v2/voices` (paginado); `GET /v1/voices` ainda responde com a lista inteira | sonda 2026-12-13 |
| Assinatura | `GET /v1/user/subscription` devolve `tier`, `character_count`, `character_limit`, `next_character_count_reset_unix`, `currency` etc. | sonda 2026-12-13 |

### Modelos

`GET /v1/models` devolve um **array na raiz** (sem envelope). Campos de cada item: `model_id`, `name`, `description`, `can_do_text_to_speech`, `can_do_voice_conversion`, `can_be_finetuned`, `can_use_style`, `can_use_speaker_boost`, `serves_pro_voices`, `requires_alpha_access`, `token_cost_factor`, `maximum_text_length_per_request`, `max_characters_request_free_user` e `max_characters_request_subscribed_user` (deprecados, não aplicados), `concurrency_group`, `languages[] {language_id, name}`, `model_rates {character_cost_multiplier, cost_discount_multiplier}`. Um modelo é de TTS quando `can_do_text_to_speech === true`.

Modelos vistos na listagem (sonda 2026-12-13, 12 itens):

| `model_id` | Serviço | Limite de texto por pedido | `character_cost_multiplier` | Estado |
|---|---|---|---|---|
| `eleven_v4` | fala | 100.000 | 1,0 | atual |
| `eleven_v4_turbo` | fala | 100.000 | 0,5 | atual |
| `eleven_v3` | fala | 5.000 | 1,0 | geração anterior |
| `eleven_v3_conversational` | fala | 5.000 | 0,5 | geração anterior |
| `eleven_multilingual_v2` | fala | 10.000 | 1,0 | geração anterior; **padrão quando `model_id` é omitido** |
| `eleven_flash_v2_5` | fala | 40.000 | 0,5 | atual |
| `eleven_flash_v2` | fala (só inglês) | 30.000 | 0,5 | vigente |
| `eleven_turbo_v2_5` | fala | 40.000 | 0,5 | deprecado → `eleven_flash_v2_5` (sem data) |
| `eleven_turbo_v2` | fala (só inglês) | 30.000 | 0,5 | deprecado → `eleven_flash_v2` (sem data) |
| `eleven_voice_changer_v2`, `eleven_multilingual_sts_v2`, `eleven_english_sts_v2` | conversão de voz (`can_do_text_to_speech: false`) | — | 1,0 | fora do escopo |

Modelos de STT **não vêm em `/v1/models`**. A lista aceita por `model_id` saiu do erro 400 da própria API (sonda 2026-12-13):

| `model_id` | Serviço | Estado |
|---|---|---|
| `scribe_v3` | transcrição | atual |
| `scribe_v2` | transcrição | sucedido por `scribe_v3`, ainda disponível |
| `scribe_v2_medical` | transcrição | atual (áudio clínico) |
| `scribe_v1` | transcrição | **deprecado** → `scribe_v2` |
| `scribe_v1_experimental` | transcrição | aceito pela API, não documentado |

`scribe_v3_live` e `scribe_v2_realtime` são só da API realtime (WebSocket), fora do escopo. Fonte: doc models (2026-12-13).

### Vozes

`GET /v2/voices` (doc voices/search): parâmetros `page_size` (padrão 10, máximo 100), `next_page_token`, `search`, `sort`, `sort_direction`, `voice_type`, `category`, `include_total_count` e filtros por rótulo. Resposta `{voices[], has_more, total_count, next_page_token}`. Cada voz traz `voice_id`, `name`, `category` (`premade`, `cloned`, `generated`, `professional`), `labels {gender, age, accent, language, use_case, descriptive}`, `description`, `preview_url`, `high_quality_base_model_ids[]`, `verified_languages[]`, `settings`, `sharing`, `fine_tuning`, `is_legacy` e outros. `GET /v1/voices` devolve `{voices[]}` sem paginação (24 vozes na conta de teste). Vozes `premade` (por exemplo `JBFqnCBsd6RMkjVDRZzb`, "George") existem em toda conta. Sonda 2026-12-13.

### Capacidades e parâmetros

- TTS, query: `output_format` (padrão `mp3_44100_128`), `enable_logging` (`false` = zero retention, só Enterprise), `optimize_streaming_latency` (deprecado).
- Valores de `output_format`: `mp3_22050_32`, `mp3_24000_48`, `mp3_44100_32|64|96|128|192`; `opus_48000_32|64|96|128|192`; `pcm_8000|16000|22050|24000|32000|44100|48000`; `wav_8000|16000|22050|24000|32000|44100|48000`; `ulaw_8000`; `alaw_8000`. `mp3_44100_192` exige Creator; PCM e WAV em 44,1 kHz exigem Pro.
- TTS, corpo: `text` (obrigatório), `model_id` (padrão `eleven_multilingual_v2`), `language_code` (ISO 639-1; ignorado se o modelo não suporta), `voice_settings {stability, similarity_boost, style, use_speaker_boost, speed, clone_strength}`, `seed`, `previous_text`, `next_text`, `previous_request_ids`, `next_request_ids`, `pronunciation_dictionary_locators`, `apply_text_normalization` (`auto`/`on`/`off`), `audio_effects`, `use_pvc_as_ivc`.
- STT, campos do formulário: `model_id` (obrigatório), `file` (mínimo 100 ms, até 5 GB e 15 h) **ou** `source_url`, `language_code` (ISO 639-1 ou 639-3; nulo = detecção), `tag_audio_events`, `num_speakers`, `timestamps_granularity` (`word`/`character`/`none`), `diarize`, `additional_formats`, `file_format` (`pcm_s16le_16`/`other`), `temperature`, `seed`, `use_multi_channel`, `keyterms` (+20%), `transcript_edit` (+30%), `no_verbatim`, `entity_detection`, `webhook`. Não há campo `prompt` nem `response_format`.

### Uso e cobrança

- TTS cobra por caractere de `text`; STT cobra por duração do áudio enviado (silêncio conta; em multicanal, cada canal conta inteiro).
- Os cabeçalhos de resposta informam o consumo: `character-cost` (créditos, em TTS e STT) e, no STT, `fiat-cost-before-overages` e `fiat-currency`. Não há objeto `usage` no corpo.
- Relação observada no plano Starter (sonda 2026-12-13): `character-cost ≈ arredonda(caracteres × character_cost_multiplier × 0,4)`; 1 crédito equivale a US$ 0,0002 (40 caracteres em Multilingual v2 → 16 créditos → US$ 0,0032 = US$ 0,08 por mil caracteres). A página de preços diz que os planos self-serve descontam créditos "a uma taxa específica do plano", então o fator 0,4 **não é garantido** em outros planos (não confirmado).

### Preços

Preço de lista da API (doc pricing/api, 2026-12-13), igual em todos os planos; os planos só mudam o volume incluído.

| Modelo | Preço | Unidade |
|---|---|---|
| `eleven_v4`, `eleven_v3`, `eleven_multilingual_v2` | US$ 0,08 | por 1.000 caracteres |
| `eleven_v4_turbo`, `eleven_v3_conversational`, Flash e Turbo (`eleven_flash_*`, `eleven_turbo_*`) | US$ 0,04 | por 1.000 caracteres |
| `scribe_v3`, `scribe_v2`, `scribe_v2_medical` (lote) | US$ 0,20 | por hora de áudio |
| Realtime (`scribe_v3_live`, `scribe_v2_realtime`) | US$ 0,22 | por hora |
| Adicionais de STT | keyterms US$ 0,05/h; edição de transcrição US$ 0,066/h | por hora |

`scribe_v1` não tem preço listado. Planos: Free (10 mil caracteres v4), Starter US$ 6, Creator US$ 22, Pro US$ 99, Scale US$ 299, Business US$ 990.

### Limites e erros

- Concorrência por plano, informada em toda resposta: `current-concurrent-requests`, `workspace-concurrent-requests`, `maximum-concurrent-requests` (6 em TTS e 12 em STT no Starter). STT de arquivos longos consome até 3 de concorrência.
- Corpo de erro: `{detail: {type, code, message, status, request_id, param?}}`. Erros de validação do esquema podem vir como `{detail: [{loc, msg, type}]}` (422, doc).
- Vistos na sonda: 401 `authentication_error` / `invalid_api_key`; 404 `not_found` / `voice_not_found`; 400 `validation_error` / `invalid_model_id` (a mensagem lista os modelos aceitos); 403 `authorization_error` / `output_format_not_allowed`.

### Formato na rede

Nenhuma superfície segue um protocolo base; a estrutura completa fica aqui.

#### `POST /v1/text-to-speech/{voice_id}` (nativo ElevenLabs, áudio binário)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Caminho `{voice_id}`; query `output_format`; cabeçalhos `xi-api-key`, `Content-Type: application/json`; corpo `{text, model_id?, language_code?, voice_settings?{stability, similarity_boost, style, use_speaker_boost, speed}, seed?, previous_text?, next_text?, apply_text_normalization?}` | doc <https://elevenlabs.io/docs/api-reference/text-to-speech/convert> (2026-12-13) | sonda 2026-12-13: `{text, model_id}` com `output_format=mp3_22050_32` → 200 |
| Resposta | Corpo binário. `Content-Type` por formato: `mp3_*` → `audio/mpeg`; `wav_*` → `audio/wav` (RIFF PCM 16 bits mono); `opus_*` → `audio/opus` (contêiner Ogg); `pcm_*` → `audio/pcm` (bruto, 16 bits LE mono). Sem `model_id` usa `eleven_multilingual_v2`; sem `output_format` devolve MP3 44,1 kHz 128 kbps | doc (não cita `Content-Type`) | sonda 2026-12-13: os quatro formatos, mais o padrão |
| Uso | Só em cabeçalhos: `character-cost` (créditos, **não** caracteres), `request-id`, `history-item-id`, `tts-latency-ms`, `current-concurrent-requests`, `workspace-concurrent-requests`, `maximum-concurrent-requests`, `x-trace-id`, `x-region` | doc da referência cita o cabeçalho sem definir a unidade | sonda 2026-12-13: 40 caracteres → `character-cost: 16` (`eleven_multilingual_v2`) e `8` (`eleven_flash_v2_5`); 12 caracteres em Flash → `2`; 3 caracteres → `1` |
| Stream | n/a (resposta inteira, com `content-length`) | doc | sonda 2026-12-13 |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | JSON `{detail: {type, code, message, status, request_id, param?}}` com `Content-Type: application/json`; 422 de esquema `{detail: [{loc, msg, type}]}` | doc | sonda 2026-12-13: 404 `voice_not_found`, 403 `output_format_not_allowed` (`wav_44100` no Starter), 401 `invalid_api_key` |

#### `POST /v1/text-to-speech/{voice_id}/stream` (nativo ElevenLabs, áudio binário em pedaços)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | Idêntico ao endpoint sem `/stream` (mesmos query e corpo) | doc <https://elevenlabs.io/docs/api-reference/text-to-speech/stream> (2026-12-13) | sonda 2026-12-13 |
| Resposta | Áudio binário no formato pedido, sem `content-length` (transferência em pedaços); **não é SSE** nem JSON | doc ("streaming audio data") | sonda 2026-12-13: 200 `audio/mpeg`, arquivo MP3 válido |
| Uso | Os mesmos cabeçalhos, já na resposta inicial: `character-cost`, `request-id`, `history-item-id`, concorrência | — | sonda 2026-12-13: `character-cost: 8` para 40 caracteres em Flash |
| Stream | Bytes de áudio crus; o fim do corpo é o fim do áudio; sem eventos nem terminador. Erro após o 200 não foi observado | doc | sonda 2026-12-13 |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | Igual ao endpoint sem `/stream` | doc | não verificado em produção |

#### `POST /v1/speech-to-text` (nativo ElevenLabs, multipart)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `multipart/form-data`: `model_id` (obrigatório), `file` ou `source_url`, `language_code?`, `tag_audio_events?`, `diarize?`, `num_speakers?`, `timestamps_granularity?`, `temperature?`, `seed?`, `keyterms?`, `use_multi_channel?`, `webhook?` | doc <https://elevenlabs.io/docs/api-reference/speech-to-text/convert> (2026-12-13) | sonda 2026-12-13: `model_id=scribe_v2` + `file` WAV de 4 s → 200 |
| Resposta | `{language_code, language_probability, text, words[], audio_duration_secs, transcription_id}`; opcionais `additional_formats`, `entities`, `channel_index`, `edited_transcript`, `speaker_names`. `words[]`: `{text, start, end, type: "word"\|"spacing"\|"audio_event", logprob, speaker_id?, characters?}`. Multicanal: `{transcripts[], transcription_id, audio_duration_secs}`. Com `webhook=true`: `{message, request_id, transcription_id?}` | doc | sonda 2026-12-13: chaves exatamente `audio_duration_secs, language_code, language_probability, text, transcription_id, words`; `language_code: "por"` (ISO 639-3), `audio_duration_secs: 4.00825` |
| Uso | Duração em `audio_duration_secs` (corpo). Cabeçalhos: `character-cost` (créditos), `fiat-cost-before-overages`, `fiat-currency`, `transcription-id`, concorrência | doc não cita os cabeçalhos | sonda 2026-12-13: `character-cost: 1`, `fiat-cost-before-overages: 0.0002`, `fiat-currency: usd` para 4 s |
| Stream | n/a (a API realtime é outro endpoint, por WebSocket) | doc | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | `{detail: {type, code, message, status, request_id, param?}}` | doc | sonda 2026-12-13: `model_id` inválido → 400 `validation_error`, `status: "invalid_model_id"`, `param: "model_id"`, mensagem com os modelos aceitos |

#### `GET /v1/models` e `GET /v2/voices` (nativo ElevenLabs)

| Item | Formato | Fonte | Ao vivo |
|---|---|---|---|
| Pedido | `GET /v1/models` sem parâmetros; `GET /v2/voices?page_size=&next_page_token=` | doc models/list, voices/search (2026-12-13) | sonda 2026-12-13 |
| Resposta | Modelos: array na raiz, campos em [Modelos](#modelos). Vozes: `{voices[], has_more, total_count, next_page_token}` | doc | sonda 2026-12-13: 12 modelos; vozes com `page_size=2` → `has_more: true`, `total_count: 24`, `next_page_token` preenchido |
| Uso | n/a | — | n/a |
| Stream | n/a | — | n/a |
| Ferramentas | n/a | — | n/a |
| Raciocínio | n/a | — | n/a |
| Erro | 401 `{detail: {type: "authentication_error", code: "unauthorized", message: "Invalid API key", status: "invalid_api_key", request_id}}` | — | sonda 2026-12-13 (chave inválida em `/v1/models`) |

## Como o Thinker implementa hoje

O provedor `elevenlabs` ainda **não está cadastrado** em `packages/shared/src/providers.ts`. O que existe é trabalho em andamento, não versionado, na árvore local de 2026-12-13 (as linhas podem mudar):

- TTS: `POST {base}/v1/text-to-speech/{voice}?output_format=...` com `{text, model_id, voice_settings.speed?, language_code?}`; voz padrão `JBFqnCBsd6RMkjVDRZzb`; mapa de formato `mp3 → mp3_44100_128`, `opus → opus_48000_96`, `pcm → pcm_24000`, `wav → wav_44100` (`packages/backend/src/routing/services/speech-services.ts:120-127`, `:194-208`).
- Unidades de TTS: lê `character-cost` como **caracteres cobrados** e só cai para `input.length` quando o cabeçalho falta (`speech-services.ts:288-293`).
- STT: `POST {base}/v1/speech-to-text` com `file`, `model_id` e `language_code` opcional; lê `text`, `language_code`, `audio_duration_secs`, `transcription_id` (`packages/backend/src/routing/services/audio-services.ts:236-248`, `:296-310`).
- Preços semeados: `scribe*` US$ 0,20/h; `flash|turbo|conversational` US$ 0,04 por mil caracteres; demais `eleven_*` US$ 0,08 (`packages/backend/src/routing/services/service-price-seeds.ts:138-141`).
- Não há descoberta de modelos nem de vozes para o provedor.

Pontos no código:

- `packages/backend/src/routing/services/speech-services.ts`
- `packages/backend/src/routing/services/audio-services.ts`
- `packages/backend/src/routing/services/service-price-seeds.ts`
- `packages/backend/src/model-discovery/service-models.ts`

## Lacunas

| ID | Severidade | Lacuna | Dono | Issue | Status |
|---|---|---|---|---|---|
| G1 | degradação | `character-cost` é tratado como número de caracteres, mas é o custo em créditos (0,4 por caractere × multiplicador do modelo no Starter). Com o preço por caractere semeado, o custo sai cerca de 60% abaixo do real. Sugestão: usar sempre `input.length` como unidade; se quiser o valor do provedor, converter créditos por US$ 0,0002 só depois de confirmar o fator em outro plano (`speech-services.ts:288-293`) | providers | — | aberta |
| G2 | quebra | `wav → wav_44100` devolve 403 `output_format_not_allowed` abaixo do plano Pro. Sugestão: `wav_24000` (aceito no Starter, `audio/wav`) ou pedir `pcm_24000` e embrulhar em WAV (`speech-services.ts:120-125`) | providers | — | aberta |
| G3 | degradação | `language_code` do STT vem em ISO 639-3 (`por`, `eng`); clientes OpenAI esperam o nome ou o código de duas letras em `language`. Sugestão: mapear 639-3 → 639-1 na resposta `verbose_json` (`audio-services.ts:296-310`) | providers | — | aberta |
| G4 | oportunidade | `eleven_v4_turbo` custa US$ 0,04 por mil caracteres, mas a regra semeada `flash\|turbo\|conversational` já o cobre; `scribe_v1` não tem preço de lista. Só conferir a semente quando o provedor for cadastrado (`service-price-seeds.ts:138-141`) | providers | — | aberta |
| G5 | oportunidade | Descoberta: `GET /v1/models` filtrando `can_do_text_to_speech` para fala, mais a lista fixa `scribe_v3`, `scribe_v2`, `scribe_v2_medical` (e `scribe_v1` deprecado) para transcrição; vozes por `GET /v2/voices` | providers | — | aberta |
| G6 | oportunidade | O endpoint `/stream` devolve o mesmo áudio em pedaços com os mesmos cabeçalhos de custo; serve para repassar a fala sem bufferizar | providers | — | aberta |

## Verificações para o mantenedor com chave real

- Repetir um TTS de 40 caracteres numa conta de outro plano (Free, Creator ou Pro) para confirmar se `character-cost` continua em 0,4 crédito por caractere.
- TTS com `eleven_v4` e `eleven_v4_turbo`: `character-cost` e latência.
- STT com `scribe_v3` e um áudio em inglês: valor de `language_code` (`eng` ou `en`).
- Um 429 de concorrência (mais de `maximum-concurrent-requests` pedidos simultâneos): corpo e cabeçalhos.
- Erro no meio de um `/stream` (por exemplo crédito esgotado): como chega após o 200.

## Histórico

- 2026-12-13: dossiê criado com a primeira revisão. Contrato de TTS, STT, modelos e vozes; sondas com chave de teste (TTS em quatro formatos, `/stream`, STT, listagens, erros). Lacunas G1 a G6 abertas, sem issues (a pedido do Principal).
