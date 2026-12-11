import { Fragment, useState, type MouseEvent, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { MessageRow, MessageColumnKey } from './message-table-types.js';
import MessageDetails from './MessageDetails.js';
import {
  columnHeader,
  renderCell,
  statusShape,
  type CellRenderContext,
  type StatusShape,
} from './message-table-cells.js';
import { t } from '../i18n/index.js';
import { SortableTh, useTableSort, type SortValue } from '../lib/table-sort.js';
import { getModelDisplayName } from '../services/model-display.js';
import { stripCustomPrefix } from '../services/routing-utils.js';
import { cx } from './ui.js';

export interface MessageTableProps {
  items: MessageRow[];
  columns: MessageColumnKey[];
  agentName?: string;
  customProviderName?: (model: string) => string | undefined;
  agentPlatformLookup?: (
    name: string,
  ) => { platform: string | null; category: string | null } | undefined;
  onFallbackErrorClick?: (model: string) => void;
  onTriggerClick?: (id: string) => void;
  rowIdPrefix?: string;
  showHeaderTooltips?: boolean;
  expandable?: boolean;
  /** When set, clicking a row calls this instead of expanding inline (drawer mode). */
  onRowSelect?: (id: string) => void;
  /** The currently selected row ID (for focus highlight in drawer mode). */
  selectedRowId?: string | null;
}

const noCustomName = () => undefined;

/** Healthy first when sorting the status column ascending. */
const STATUS_RANK: Record<StatusShape, number> = {
  success: 0,
  fallback: 1,
  pending: 2,
  cancelled: 3,
  limit: 4,
  failed: 5,
};

/** The value a column sorts by: the underlying number or name, not the formatted text. */
function sortValue(item: MessageRow, col: MessageColumnKey): SortValue {
  switch (col) {
    case 'date':
      return Date.parse(item.timestamp);
    case 'message':
      return item.id;
    case 'cost':
      return item.cost;
    case 'totalTokens':
      return item.total_tokens;
    case 'input':
      return item.input_tokens;
    case 'output':
      return item.output_tokens;
    case 'model':
      return item.model
        ? item.model.startsWith('custom:')
          ? stripCustomPrefix(item.model)
          : getModelDisplayName(item.model)
        : null;
    case 'cache': {
      const total = (item.cache_read_tokens ?? 0) + (item.cache_creation_tokens ?? 0);
      return total > 0 ? total : null;
    }
    case 'duration':
      return item.duration_ms;
    case 'ttft':
      return item.ttft_ms;
    case 'tps':
      return item.tokens_per_second;
    case 'status':
      return STATUS_RANK[statusShape(item)];
    case 'attempts': {
      const recovery = item.recovery_count ?? (item.fallback_from_model ? 1 : 0);
      return (item.attempt_count ?? 1) * 1000 + recovery;
    }
    case 'agent':
      return item.agent_name;
    case 'clientIp':
      return item.client_ip;
  }
}

function cellContext(props: MessageTableProps): CellRenderContext {
  return {
    agentName: props.agentName,
    customProviderName: props.customProviderName ?? noCustomName,
    agentPlatformLookup: props.agentPlatformLookup,
    onFallbackErrorClick: props.onFallbackErrorClick,
    onTriggerClick: props.onTriggerClick,
  };
}

function renderCells(columns: MessageColumnKey[], item: MessageRow, ctx: CellRenderContext) {
  return columns.map((col) => <Fragment key={col}>{renderCell(col, item, ctx)}</Fragment>);
}

function ExpandableRow({
  item,
  tableProps,
  rowId,
}: {
  item: MessageRow;
  tableProps: MessageTableProps;
  rowId?: string;
}): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const useDrawer = !!tableProps.onRowSelect;
  const selected = useDrawer && tableProps.selectedRowId === item.id;
  const toggleLabel = expanded
    ? t('messages.table.collapseDetails')
    : t('messages.table.expandDetails');

  const handleRowClick = (e: MouseEvent<HTMLTableRowElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, [role="button"]')) return;
    if (useDrawer) tableProps.onRowSelect!(item.id);
    else setExpanded((v) => !v);
  };

  return (
    <>
      <tr
        id={rowId}
        className={cx(
          'msg-row--clickable cursor-pointer',
          expanded && 'msg-row--expanded',
          selected && 'msg-row--selected is-selected',
        )}
        onClick={handleRowClick}
      >
        {renderCells(tableProps.columns, item, cellContext(tableProps))}
        {!useDrawer ? (
          <td className="msg-detail__chevron-cell w-8 text-right">
            <button
              type="button"
              className={cx(
                'msg-detail__chevron-btn icon-btn',
                expanded && 'msg-detail__chevron-btn--open',
              )}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((v) => !v);
              }}
              aria-expanded={expanded}
              aria-label={toggleLabel}
              title={toggleLabel}
            >
              <ChevronDown
                aria-hidden="true"
                className={cx('size-3.5 transition-transform', expanded && 'rotate-180')}
              />
            </button>
          </td>
        ) : null}
      </tr>
      {expanded && !useDrawer ? (
        <tr className="msg-detail__row">
          <td colSpan={tableProps.columns.length + 1} className="msg-detail__cell bg-sunken">
            <MessageDetails messageId={item.id} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export default function MessageTable(props: MessageTableProps) {
  const ctx = cellContext(props);
  const rowId = (item: MessageRow) =>
    props.rowIdPrefix ? `${props.rowIdPrefix}${item.id}` : undefined;
  const { sorted, sort, toggle } = useTableSort(props.items, sortValue);
  return (
    <table className="data data-table">
      <thead>
        <tr>
          {props.columns.map((col) => (
            <SortableTh key={col} sortKey={col} sort={sort} onSort={toggle}>
              {/* A click on a header's info icon opens its tooltip without sorting. */}
              <span
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('.info-tooltip')) e.stopPropagation();
                }}
              >
                {columnHeader(col, props.showHeaderTooltips)}
              </span>
            </SortableTh>
          ))}
          {props.expandable ? <th className="msg-detail__chevron-th" /> : null}
        </tr>
      </thead>
      <tbody>
        {sorted.map((item) =>
          props.expandable ? (
            <ExpandableRow key={item.id} item={item} tableProps={props} rowId={rowId(item)} />
          ) : (
            <tr key={item.id} id={rowId(item)}>
              {renderCells(props.columns, item, ctx)}
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}
