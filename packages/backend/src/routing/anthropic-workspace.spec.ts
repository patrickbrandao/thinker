import { anthropicWorkspaceHeaders, isAnthropicWorkspaceId } from './anthropic-workspace';

describe('anthropic workspace', () => {
  it('accepts workspace ids only', () => {
    expect(isAnthropicWorkspaceId('wrkspc_01AbC-d_9')).toBe(true);
    expect(isAnthropicWorkspaceId('default')).toBe(false);
    expect(isAnthropicWorkspaceId('wrkspc_')).toBe(false);
    expect(isAnthropicWorkspaceId('wrkspc_a\r\nx-api-key: b')).toBe(false);
    expect(isAnthropicWorkspaceId(null)).toBe(false);
  });

  it('adds the header to Anthropic API-key connections that name a workspace', () => {
    expect(anthropicWorkspaceHeaders('Anthropic', 'api_key', 'wrkspc_1')).toEqual({
      'anthropic-workspace-id': 'wrkspc_1',
    });
    expect(anthropicWorkspaceHeaders('anthropic', undefined, 'wrkspc_1')).toEqual({
      'anthropic-workspace-id': 'wrkspc_1',
    });
  });

  it('adds nothing otherwise', () => {
    expect(anthropicWorkspaceHeaders('anthropic', 'api_key', null)).toBeUndefined();
    expect(anthropicWorkspaceHeaders('anthropic', 'subscription', 'wrkspc_1')).toBeUndefined();
    expect(anthropicWorkspaceHeaders('minimax', 'api_key', 'wrkspc_1')).toBeUndefined();
  });
});
