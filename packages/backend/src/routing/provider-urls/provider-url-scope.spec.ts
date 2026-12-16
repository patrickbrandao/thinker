jest.mock('../../common/outbound/outbound-proxy', () => ({
  outboundFetch: jest.fn(),
}));
jest.mock('../../common/utils/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: jest.fn(),
}));
jest.mock('../../common/utils/url-validation', () => ({
  validatePublicUrl: jest.fn(),
}));

import { outboundFetch } from '../../common/outbound/outbound-proxy';
import { ssrfSafeFetch } from '../../common/utils/ssrf-safe-fetch';
import { validatePublicUrl } from '../../common/utils/url-validation';
import {
  builtInProviderUrl,
  canonicalUrlProvider,
  currentProviderUrls,
  effectiveUrlOverrides,
  fetchProviderUrl,
  legacyBaseUrlFor,
  legacyBaseUrlOverrides,
  ProviderUrlRefusedError,
  rebaseOnto,
  runWithProviderUrls,
  scopedProviderUrl,
  withPath,
} from './provider-url-scope';

const mockOutboundFetch = outboundFetch as jest.MockedFunction<typeof outboundFetch>;
const mockSsrfSafeFetch = ssrfSafeFetch as jest.MockedFunction<typeof ssrfSafeFetch>;
const mockValidatePublicUrl = validatePublicUrl as jest.MockedFunction<typeof validatePublicUrl>;

describe('provider-url-scope', () => {
  beforeEach(() => {
    mockOutboundFetch.mockReset();
    mockSsrfSafeFetch.mockReset();
    mockValidatePublicUrl.mockReset();
  });

  it('maps aliases and legacy base_url overrides including bedrock and opencode', () => {
    expect(canonicalUrlProvider('google')).toBe('gemini');
    expect(legacyBaseUrlOverrides('openai', 'api_key', 'https://gw.test')).toEqual({
      inference: 'https://gw.test',
    });
    expect(legacyBaseUrlOverrides('openai', 'subscription', 'https://gw.test')).toEqual({});
    expect(legacyBaseUrlOverrides('bedrock', 'api_key', 'https://br.test')).toEqual({
      inference_mantle: 'https://br.test',
      inference_runtime: 'https://br.test',
    });
    expect(legacyBaseUrlOverrides('opencode', 'api_key', 'https://oc.test/openai')).toEqual({
      inference: 'https://oc.test',
    });
    expect(legacyBaseUrlFor('opencode', { inference: 'https://oc.test' })).toBe(
      'https://oc.test/openai',
    );
    expect(
      effectiveUrlOverrides({
        provider: 'openai',
        authType: 'api_key',
        urlOverrides: {},
        baseUrl: 'https://ignored.test',
      }),
    ).toEqual({});
  });

  it('resolves scopedProviderUrl inside runWithProviderUrls and falls back to builtIn outside', () => {
    const builtIn = 'https://auth.openai.com/oauth/token';
    expect(scopedProviderUrl('openai', 'subscription', 'oauth_token', builtIn)).toEqual(
      builtInProviderUrl(builtIn),
    );
    const resolved = runWithProviderUrls(
      {
        provider: 'openai',
        authType: 'subscription',
        urlOverrides: { oauth_token: 'https://corp.test/token' },
        allowPrivate: false,
      },
      () => {
        expect(currentProviderUrls()?.provider).toBe('openai');
        return scopedProviderUrl('openai', 'subscription', 'oauth_token', builtIn);
      },
    );
    expect(resolved).toEqual({
      url: 'https://corp.test/token',
      overridden: true,
      allowPrivate: false,
    });
  });

  it('rebases URLs only on path/query boundaries and appends paths with withPath', () => {
    expect(
      rebaseOnto('https://api.openai.com/v1/models', 'https://api.openai.com', 'https://gw.test/'),
    ).toBe('https://gw.test/v1/models');
    expect(
      rebaseOnto('https://api.openai.com.evil.com/v1', 'https://api.openai.com', 'https://gw.test'),
    ).toBeNull();
    expect(withPath(builtInProviderUrl('https://gw.test/'), '/auth')).toEqual({
      url: 'https://gw.test/auth',
      overridden: false,
      allowPrivate: true,
    });
  });

  it('uses outboundFetch for built-in URLs and ssrfSafeFetch (redirect: error) for overrides', async () => {
    const okResp = new Response('ok', { status: 200 });
    mockOutboundFetch.mockResolvedValueOnce(okResp);
    await fetchProviderUrl(builtInProviderUrl('https://api.openai.com/v1/models'));
    expect(mockOutboundFetch).toHaveBeenCalledWith('https://api.openai.com/v1/models', {});
    expect(mockSsrfSafeFetch).not.toHaveBeenCalled();

    mockValidatePublicUrl.mockResolvedValueOnce({ address: '93.184.216.34', family: 4 } as never);
    mockSsrfSafeFetch.mockResolvedValueOnce(okResp);
    await fetchProviderUrl(
      { url: 'https://gw.example.com', overridden: true, allowPrivate: false },
      { method: 'POST' },
      'https://gw.example.com/v1/chat',
    );
    expect(mockValidatePublicUrl).toHaveBeenCalledWith('https://gw.example.com/v1/chat', {
      allowPrivate: false,
    });
    expect(mockSsrfSafeFetch).toHaveBeenCalledWith(
      'https://gw.example.com/v1/chat',
      { method: 'POST', redirect: 'error' },
      { allowPrivate: false },
    );
  });

  it('throws ProviderUrlRefusedError when SSRF validation blocks an overridden URL', async () => {
    mockValidatePublicUrl.mockRejectedValueOnce(new Error('Refusing metadata address'));
    await expect(
      fetchProviderUrl({
        url: 'http://169.254.169.254/latest',
        overridden: true,
        allowPrivate: false,
      }),
    ).rejects.toBeInstanceOf(ProviderUrlRefusedError);
    expect(mockSsrfSafeFetch).not.toHaveBeenCalled();
  });
});
