import { fitEffortLevel } from '../src/param-fit';

describe('fitEffortLevel', () => {
  const claude = ['low', 'medium', 'high', 'max'];

  it('keeps a supported level', () => {
    expect(fitEffortLevel('high', claude)).toBe('high');
  });

  it('nearest: xhigh between high and max goes down; minimal goes up to low', () => {
    expect(fitEffortLevel('xhigh', claude, 'nearest')).toBe('high');
    expect(fitEffortLevel('minimal', claude, 'nearest')).toBe('low');
    expect(fitEffortLevel('max', ['low', 'medium', 'high'], 'nearest')).toBe('high');
  });

  it('down and up pick the neighbour on that side, or the edge', () => {
    expect(fitEffortLevel('xhigh', claude, 'down')).toBe('high');
    expect(fitEffortLevel('xhigh', claude, 'up')).toBe('max');
    expect(fitEffortLevel('none', claude, 'down')).toBe('low');
    expect(fitEffortLevel('max', ['low', 'high'], 'up')).toBe('high');
  });

  it('returns null when nothing fits', () => {
    expect(fitEffortLevel('high', [])).toBeNull();
    expect(fitEffortLevel('turbo', claude)).toBeNull();
  });
});
