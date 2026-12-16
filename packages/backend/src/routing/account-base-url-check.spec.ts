import { BadRequestException } from '@nestjs/common';

jest.mock('../common/utils/url-validation', () => ({
  validatePublicUrl: jest.fn(),
}));

import { validatePublicUrl } from '../common/utils/url-validation';
import { baseUrlFields, checkAccountBaseUrl } from './account-base-url-check';

const mockValidatePublicUrl = validatePublicUrl as jest.MockedFunction<typeof validatePublicUrl>;

describe('account-base-url-check', () => {
  const adminCtx = { role: 'admin' as const, isInstanceAdmin: true };
  const memberCtx = { role: 'member' as const, isInstanceAdmin: false };

  beforeEach(() => {
    mockValidatePublicUrl.mockReset();
    mockValidatePublicUrl.mockResolvedValue({ address: '93.184.216.34', family: 4 } as never);
  });

  describe('checkAccountBaseUrl', () => {
    it('returns null when raw input is null, undefined, or whitespace', async () => {
      expect(await checkAccountBaseUrl(null, adminCtx)).toBeNull();
      expect(await checkAccountBaseUrl(undefined, adminCtx)).toBeNull();
      expect(await checkAccountBaseUrl('   ', adminCtx)).toBeNull();
      expect(mockValidatePublicUrl).not.toHaveBeenCalled();
    });

    it('normalizes and validates a valid public URL', async () => {
      const url = await checkAccountBaseUrl('https://api.example.com/v1/', adminCtx);
      expect(url).toBe('https://api.example.com/v1');
      expect(mockValidatePublicUrl).toHaveBeenCalledWith('https://api.example.com/v1', {
        allowPrivate: true,
      });
    });

    it('throws BadRequestException when normalization fails (invalid URL)', async () => {
      await expect(checkAccountBaseUrl('not-a-url', adminCtx)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mockValidatePublicUrl).not.toHaveBeenCalled();
    });

    it('throws BadRequestException when SSRF validation rejects the URL', async () => {
      mockValidatePublicUrl.mockRejectedValueOnce(new Error('Refusing private address'));
      await expect(checkAccountBaseUrl('http://169.254.169.254/latest', memberCtx)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('baseUrlFields', () => {
    it('returns editable URLs and base_url fields for an API-key connection', () => {
      const fields = baseUrlFields({
        provider: 'openai',
        auth_type: 'api_key',
        region: null,
        base_url: 'https://gw.example.com',
        url_overrides: null,
        allow_private_destination: false,
      });
      expect(fields.supports_base_url).toBe(true);
      expect(fields.base_url).toBe('https://gw.example.com');
      expect(fields.default_base_url).toBeTruthy();
      expect(Array.isArray(fields.urls)).toBe(true);
    });

    it('omits base_url for subscription connections that do not support legacy base_url', () => {
      const fields = baseUrlFields({
        provider: 'openai',
        auth_type: 'subscription',
        region: null,
        base_url: 'https://ignored.example.com',
        url_overrides: null,
        allow_private_destination: true,
      });
      expect(fields.supports_base_url).toBe(false);
      expect(fields.base_url).toBeNull();
      expect(fields.default_base_url).toBeNull();
    });
  });
});
