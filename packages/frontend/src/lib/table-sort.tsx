import { useMemo, useState, type ReactNode } from 'react';
import { cx } from '../components/ui.js';

/**
 * Client-side sorting of a table by clicking its column headers: the first
 * click sorts ascending, the second descending, the third goes back to the
 * table's own order. Empty values always sort last.
 */
export type SortDir = 'asc' | 'desc';
export type SortValue = string | number | boolean | null | undefined;
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Numbers by value, booleans true first, the rest as text (numbers inside it in order). */
export function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(b) - Number(a);
  return collator.compare(String(a), String(b));
}

/** Rows in the chosen order; the sort is stable, so ties keep the original order. */
export function sortRows<T, K extends string>(
  rows: T[],
  sort: SortState<K> | null,
  valueOf: (row: T, key: K) => SortValue,
): T[] {
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: valueOf(row, sort.key) }))
    .sort((a, b) => {
      const emptyA = a.v == null || a.v === '';
      const emptyB = b.v == null || b.v === '';
      // Empty values stay last in both directions.
      if (emptyA !== emptyB) return emptyA ? 1 : -1;
      return sign * compareValues(a.v, b.v) || a.i - b.i;
    })
    .map((x) => x.row);
}

/** Next state of a header click: asc → desc → original order. */
export function nextSort<K extends string>(
  current: SortState<K> | null,
  key: K,
): SortState<K> | null {
  if (current?.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

export function useTableSort<T, K extends string>(
  rows: T[],
  valueOf: (row: T, key: K) => SortValue,
) {
  const [sort, setSort] = useState<SortState<K> | null>(null);
  // valueOf is usually an inline function: re-sort when the rows or the state change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => sortRows(rows, sort, valueOf), [rows, sort]);
  return { sorted, sort, toggle: (key: K) => setSort((s) => nextSort(s, key)) };
}

/** A column header that sorts the table when clicked. */
export function SortableTh<K extends string>({
  sortKey,
  sort,
  onSort,
  num,
  className,
  children,
}: {
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  /** Numeric column (right-aligned, `num`). */
  num?: boolean;
  /** Extra classes of the `<th>` (e.g. `text-right`, a width). */
  className?: string;
  children: ReactNode;
}) {
  const dir = sort?.key === sortKey ? sort.dir : null;
  return (
    <th
      className={cx('sortable', num && 'num', className)}
      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined}
    >
      <button
        type="button"
        className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 uppercase [font:inherit] text-inherit hover:text-ink"
        onClick={() => onSort(sortKey)}
      >
        {children}
        {dir ? <span aria-hidden="true">{dir === 'asc' ? '▲' : '▼'}</span> : null}
      </button>
    </th>
  );
}
