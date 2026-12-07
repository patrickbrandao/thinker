import { applyOpencodeCallerHeaders, opencodeCallerHeaders } from './opencode-free-caller';

describe('opencodeCallerHeaders', () => {
  it('returns the OpenCode identity headers of an OpenCode request', () => {
    expect(
      opencodeCallerHeaders({
        'user-agent': 'opencode/latest/2.4.3/cli',
        'x-opencode-client': 'cli',
        'x-opencode-session-id': 'ses_1',
        'x-session-affinity': 'ses_1',
        authorization: 'Bearer thk_secret',
      }),
    ).toEqual({
      'user-agent': 'opencode/latest/2.4.3/cli',
      'x-opencode-client': 'cli',
      'x-opencode-session-id': 'ses_1',
      'x-session-affinity': 'ses_1',
    });
  });

  it('returns null for any other client', () => {
    expect(opencodeCallerHeaders({ 'user-agent': 'claude-cli/2.1.0' })).toBeNull();
    expect(opencodeCallerHeaders({ 'x-opencode-session': 'ses_1' })).toBeNull();
    expect(opencodeCallerHeaders(undefined)).toBeNull();
  });
});

describe('applyOpencodeCallerHeaders', () => {
  it('replaces Thinker identity headers case-insensitively and keeps the rest', () => {
    expect(
      applyOpencodeCallerHeaders(
        {
          Authorization: 'Bearer public',
          'User-Agent': 'opencode/latest/2.4.3/cli',
          'x-opencode-session': 'ses_thinker',
        },
        { 'user-agent': 'opencode/latest/2.4.1/desktop', 'x-opencode-session': 'ses_caller' },
      ),
    ).toEqual({
      Authorization: 'Bearer public',
      'user-agent': 'opencode/latest/2.4.1/desktop',
      'x-opencode-session': 'ses_caller',
    });
  });
});
