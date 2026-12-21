import {
  createAttemptRecordingCapture,
  DEFAULT_RECORDING_MAX_BYTES,
  recordingResponseFromText,
  resolveRecordingMaxBytes,
} from './attempt-recording-capture';

describe('Provider Attempt recording capture', () => {
  it('preserves JSON and plain-text provider response bodies', () => {
    expect(recordingResponseFromText('{"error":{"message":"invalid"}}')).toEqual({
      type: 'json',
      body: { error: { message: 'invalid' } },
    });
    expect(recordingResponseFromText('provider offline')).toEqual({
      type: 'json',
      body: 'provider offline',
    });
  });

  it('captures the provider-facing SSE stream', () => {
    const requestBody = { messages: [{ role: 'user', content: 'hello' }] };
    const capture = createAttemptRecordingCapture(requestBody, 'openai_chat_completions');
    capture.appendRaw('data: {"delta":"hi"}\n\n');
    capture.appendRaw('data: [DONE]\n\n');

    expect(capture.buildResponseBody()).toEqual({
      type: 'stream',
      raw_sse: 'data: {"delta":"hi"}\n\ndata: [DONE]\n\n',
    });
    expect(capture.buildRecording()).toEqual({
      version: 1,
      wire_format: 'openai_chat_completions',
      request_body: requestBody,
      response_body: {
        type: 'stream',
        raw_sse: 'data: {"delta":"hi"}\n\ndata: [DONE]\n\n',
      },
    });
  });

  it('captures a JSON response as one value', () => {
    const capture = createAttemptRecordingCapture({}, 'anthropic_messages');
    capture.setJson({ choices: [{ message: { role: 'assistant', content: 'hello' } }] });

    expect(capture.buildResponseBody()).toEqual({
      type: 'json',
      body: { choices: [{ message: { role: 'assistant', content: 'hello' } }] },
    });
  });

  it('stores an inline image as a marker instead of its base64 bytes', () => {
    const base64 = 'A'.repeat(2048);
    const requestBody = {
      model: 'gpt-5.1',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is in this screenshot?' },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
          ],
        },
      ],
    };
    const snapshot = JSON.stringify(requestBody);

    const capture = createAttemptRecordingCapture(requestBody, 'openai_chat_completions');
    capture.setJson({ ok: true });
    const stored = JSON.stringify(capture.buildRecording().request_body);

    expect(stored).not.toContain(base64);
    expect(stored).toContain('[inline image: image/png,');
    expect(stored).toContain('what is in this screenshot?');
    // The provider still gets the image: only the stored copy is redacted.
    expect(JSON.stringify(requestBody)).toBe(snapshot);
  });

  it('keeps the attempt request when no response was captured', () => {
    const capture = createAttemptRecordingCapture({ messages: [] }, 'openai_chat_completions');
    expect(capture.buildResponseBody()).toBeNull();
    expect(capture.buildRecording()).toEqual({
      version: 1,
      wire_format: 'openai_chat_completions',
      request_body: { messages: [] },
      response_body: null,
    });
  });

  it('scrubs provider keys and Bearer tokens in JSON error bodies passed to recordingResponseFromText', () => {
    const raw = JSON.stringify({
      error: {
        type: 'authentication_error',
        message:
          'Invalid x-api-key: sk-ant-api03-verysecretvalue12345 and Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
        details: 'key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123',
      },
    });

    const result = recordingResponseFromText(raw);
    expect(result.type).toBe('json');
    const serialized = JSON.stringify(result.body);
    expect(serialized).not.toContain('sk-ant-api03-verysecretvalue12345');
    expect(serialized).not.toContain('eyJhbGciOiJIUzI1NiJ9.payload.sig');
    expect(serialized).not.toContain('AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123');
    expect(serialized).toContain('[REDACTED]');
  });

  it('scrubs secrets in non-JSON plain-text error bodies', () => {
    const raw =
      'HTTP 401 Unauthorized: Authorization: Bearer super_secret_token_999999 (sk-proj-abc1234567890xyz)';
    const result = recordingResponseFromText(raw);
    expect(result.type).toBe('json');
    expect(typeof result.body).toBe('string');
    expect(result.body).not.toContain('super_secret_token_999999');
    expect(result.body).not.toContain('sk-proj-abc1234567890xyz');
    expect(result.body).toContain('[REDACTED]');
  });

  it('scrubs secrets in accumulated raw SSE streams', () => {
    const capture = createAttemptRecordingCapture({ model: 'claude-3-7-sonnet' }, 'anthropic');
    capture.appendRaw(
      'event: error\ndata: {"error":{"message":"invalid key sk-ant-streamsecret987654"}}\n\n',
    );
    capture.appendRaw('data: {"detail":"Authorization: Bearer tok_stream_secret_123456"}\n\n');

    const recording = capture.buildRecording();
    expect(recording.response_body).toEqual({
      type: 'stream',
      raw_sse: expect.any(String),
    });
    const sse = recording.response_body?.type === 'stream' ? recording.response_body.raw_sse : '';
    expect(sse).not.toContain('sk-ant-streamsecret987654');
    expect(sse).not.toContain('tok_stream_secret_123456');
    expect(sse).toContain('[REDACTED]');
  });

  it('scrubs secrets in setJson responses without mutating the caller object', () => {
    const capture = createAttemptRecordingCapture({ model: 'gpt-4o' }, 'openai');
    const original = {
      error: {
        message: 'Rejected token AIzaSySecretKey0987654321',
        refresh_token: 'rt_opaque_secret_value',
      },
    };
    capture.setJson(original);

    const recording = capture.buildRecording();
    const serialized = JSON.stringify(recording.response_body);
    expect(serialized).not.toContain('AIzaSySecretKey0987654321');
    expect(serialized).not.toContain('rt_opaque_secret_value');
    expect(serialized).toContain('[REDACTED]');
    // Original object passed by caller must remain untouched.
    expect(original.error.refresh_token).toBe('rt_opaque_secret_value');
  });

  it('turns a 5 MB inline PDF request into a small recording with a redaction marker', () => {
    const pdfBase64 = 'A'.repeat(6_800_000); // ~5.1 MB decoded
    const requestBody = {
      model: 'claude-sonnet-4-5',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'summarize this PDF' },
            {
              type: 'document',
              source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 },
            },
          ],
        },
      ],
    };

    const capture = createAttemptRecordingCapture(requestBody, 'anthropic_messages');
    capture.setJson({
      data: [{ b64_json: 'B'.repeat(4096) }],
    });
    const serialized = JSON.stringify(capture.buildRecording());
    expect(Buffer.byteLength(serialized, 'utf8')).toBeLessThan(2048);
    expect(serialized).toContain('[inline document: application/pdf,');
    expect(serialized).toContain('[inline image: b64_json,');
    expect(serialized).not.toContain('AAAAAAAAAAAA');
    expect(serialized).not.toContain('BBBBBBBBBBBB');
  });

  it('truncates oversized SSE streams and JSON responses with an explicit marker', () => {
    const capture = createAttemptRecordingCapture(
      { model: 'gpt-5' },
      'openai_chat_completions',
      1024,
    );
    for (let i = 0; i < 20; i++) {
      capture.appendRaw(`data: {"chunk":${i},"text":"${'x'.repeat(120)}"}\n\n`);
    }
    const streamRec = capture.buildRecording();
    expect(streamRec.response_body?.type).toBe('stream');
    const sse =
      streamRec.response_body?.type === 'stream' ? (streamRec.response_body.raw_sse ?? '') : '';
    expect(sse).toContain('[recording truncated after 1024 bytes');
    expect(Buffer.byteLength(sse, 'utf8')).toBeLessThan(1200);

    const jsonCapture = createAttemptRecordingCapture(
      { model: 'gpt-5' },
      'openai_chat_completions',
      1024,
    );
    jsonCapture.setJson({ output: 'y'.repeat(5000) });
    const jsonRec = jsonCapture.buildRecording();
    expect(jsonRec.response_body).toEqual({
      type: 'json',
      body: expect.objectContaining({
        _truncated: true,
        max_bytes: 1024,
        original_bytes: expect.any(Number),
      }),
    });
  });

  it('resolves THINKER_RECORDING_MAX_BYTES with a 2 MiB default', () => {
    expect(resolveRecordingMaxBytes({})).toBe(DEFAULT_RECORDING_MAX_BYTES);
    expect(resolveRecordingMaxBytes({ THINKER_RECORDING_MAX_BYTES: 'bad' })).toBe(
      DEFAULT_RECORDING_MAX_BYTES,
    );
    expect(resolveRecordingMaxBytes({ THINKER_RECORDING_MAX_BYTES: '524288' })).toBe(524288);
  });
});
