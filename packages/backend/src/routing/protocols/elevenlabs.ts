import {
  compact,
  decodeSegment,
  isRecord,
  numberOf,
  text,
  UnsupportedRequest,
  type Json,
  type PreparedCall,
  type ProtocolCall,
  type ProtocolMatcher,
} from './protocol';

/**
 * ElevenLabs text to speech and speech to text.
 *
 * Dropped on purpose: every voice setting but `speed`, `seed`, the text
 * stitching fields, and in transcription the word timings and diarization,
 * which the routed services do not carry.
 */

const CODES: Record<number, string> = {
  400: 'invalid_request',
  401: 'invalid_api_key',
  404: 'not_found',
  429: 'rate_limit_exceeded',
};

const elevenLabsError: ProtocolCall['error'] = (status, message) => {
  const code = CODES[status] ?? (status < 500 ? 'invalid_request' : 'internal_error');
  return { body: { detail: { type: code, code, status: code, message } } };
};

/**
 * `codec_rate_bitrate` as the codec the speech route takes. Raw PCM has no
 * header to tell its rate, so only the one the route produces is accepted.
 */
function speechFormat(outputFormat: string | null): string {
  if (!outputFormat) return 'mp3';
  const [codec, rate] = outputFormat.toLowerCase().split('_');
  const known = codec === 'mp3' || codec === 'opus' || codec === 'wav' || codec === 'pcm';
  if (!known || (codec === 'pcm' && rate !== '24000')) {
    throw new UnsupportedRequest(
      `output_format ${outputFormat} is not supported; use mp3_*, opus_*, wav_* or pcm_24000.`,
    );
  }
  return codec;
}

function prepareSpeech(voice: string, query: URLSearchParams) {
  return (body: Json): PreparedCall => ({
    body: compact({
      model: text(body.model_id) || 'eleven_multilingual_v2',
      input: body.text,
      voice,
      response_format: speechFormat(query.get('output_format')),
      speed: isRecord(body.voice_settings) ? numberOf(body.voice_settings.speed) : undefined,
      language: text(body.language_code) || undefined,
    }),
  });
}

/** `/stream` differs only in how the audio arrives, and the route always relays it as it comes. */
const SPEECH_PATH = /^\/v1\/text-to-speech\/([^/]+)(?:\/stream)?$/;

export const matchElevenLabs: ProtocolMatcher = ({ method, pathname, query }) => {
  if (method !== 'POST') return null;
  const speech = SPEECH_PATH.exec(pathname);
  if (speech) {
    return {
      path: '/v1/audio/speech',
      prepare: prepareSpeech(decodeSegment(speech[1]!), query),
      error: elevenLabsError,
    };
  }
  if (pathname !== '/v1/speech-to-text') return null;
  let language = '';
  return {
    path: '/v1/audio/transcriptions',
    form: (fields) => {
      language = text(fields.language_code);
      return compact({
        model: fields.model_id,
        language: language || undefined,
        temperature: fields.temperature,
      });
    },
    prepare: () => ({
      json: (answer) => ({
        language_code: text(answer.language) || language,
        // Required by the SDK; only a language the client named is certain.
        language_probability: language ? 1 : 0,
        text: text(answer.text),
        words: [],
      }),
    }),
    error: elevenLabsError,
  };
};
