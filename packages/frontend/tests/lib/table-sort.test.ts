import { describe, expect, it } from 'vitest';
import { nextSort, sortRows } from '../../src/lib/table-sort';

type Row = { name: string; models: number | null };
const rows: Row[] = [
  { name: 'ollama-2', models: 3 },
  { name: 'Anthropic', models: null },
  { name: 'ollama-10', models: 12 },
  { name: 'deepseek', models: 3 },
];
const valueOf = (r: Row, key: 'name' | 'models') => r[key];

describe('table sort', () => {
  it('cycles asc → desc → original order on the same column', () => {
    const asc = nextSort(null, 'name');
    expect(asc).toEqual({ key: 'name', dir: 'asc' });
    const desc = nextSort(asc, 'name');
    expect(desc).toEqual({ key: 'name', dir: 'desc' });
    expect(nextSort(desc, 'name')).toBeNull();
    expect(nextSort(desc, 'models')).toEqual({ key: 'models', dir: 'asc' });
  });

  it('keeps the original order without a sort', () => {
    expect(sortRows(rows, null, valueOf)).toBe(rows);
  });

  it('sorts text case-insensitively with numbers in order', () => {
    const names = (dir: 'asc' | 'desc') =>
      sortRows(rows, { key: 'name', dir }, valueOf).map((r) => r.name);
    expect(names('asc')).toEqual(['Anthropic', 'deepseek', 'ollama-2', 'ollama-10']);
    expect(names('desc')).toEqual(['ollama-10', 'ollama-2', 'deepseek', 'Anthropic']);
  });

  it('sorts numbers, keeps ties stable and empty values last', () => {
    const names = (dir: 'asc' | 'desc') =>
      sortRows(rows, { key: 'models', dir }, valueOf).map((r) => r.name);
    expect(names('asc')).toEqual(['ollama-2', 'deepseek', 'ollama-10', 'Anthropic']);
    expect(names('desc')).toEqual(['ollama-10', 'ollama-2', 'deepseek', 'Anthropic']);
  });
});
