import { claudeCodeSettings } from './claude-code-settings';

describe('claudeCodeSettings', () => {
  it('points the session at auto with the window behind it', () => {
    expect(claudeCodeSettings(200_000, null)).toEqual({
      model: 'auto',
      env: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: '200000' },
    });
    expect(claudeCodeSettings(null, null)).toEqual({ model: 'auto' });
  });

  it("lets the harness's own settings win, and null remove a key", () => {
    expect(
      claudeCodeSettings(200_000, {
        model: null,
        env: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: null, FOO: '1' },
        permissions: { deny: ['WebFetch'] },
      }),
    ).toEqual({ env: { FOO: '1' }, permissions: { deny: ['WebFetch'] } });
  });
});
