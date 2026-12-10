import {
  modelParamsScopeForTier,
  modelParamsScopeForRouting,
  modelParamsScopeForVirtualModel,
} from '../src/model-params-scope';

describe('modelParamsScopeForVirtualModel', () => {
  it('prefixes the virtual model id', () => {
    expect(modelParamsScopeForVirtualModel('vm-1')).toBe('virtual:vm-1');
  });
});

describe('modelParamsScopeForTier', () => {
  it('prefixes the tier', () => {
    expect(modelParamsScopeForTier('default')).toBe('tier:default');
  });
});

describe('modelParamsScopeForRouting', () => {
  it('uses the tier', () => {
    expect(modelParamsScopeForRouting({ tier: 'default' })).toBe('tier:default');
  });
});
