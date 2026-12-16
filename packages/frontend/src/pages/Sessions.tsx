import { useEffect, useMemo, useState } from 'react';
import { Cctv } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { platformIcon } from 'thinker-shared';
import ErrorState from '../components/ErrorState.js';
import Select, { type SelectOption } from '../components/Select.js';
import { ThemedIcon } from '../components/setup-ui.js';
import { Badge, Button, cx, Skel, Tabs } from '../components/ui.js';
import { SessionCost } from '../components/ZeroCost.js';
import SessionsBubbleChart from '../components/sessions/SessionsBubbleChart.js';
import { LiveDot, WatchLiveButton } from '../components/live-session/WatchLiveButton.js';
import { t } from '../i18n/index.js';
import { SortableTh, useTableSort } from '../lib/table-sort.js';
import { useResource } from '../lib/use-resource.js';
import { getAgents } from '../services/api.js';
import { getSessions, getSessionsTimeline } from '../services/api/sessions.js';
import { formatDateTime, formatNumber, formatTimeAgo } from '../services/formatters.js';
import { getModelDisplayName } from '../services/model-display.js';
import { isActive, LIVE_AGENTS_PAGE, shortId, spanLabel } from './sessions/session-format.js';

const PAGE_SIZE = 50;
/** While "Running" is on the page polls, so sessions come and go on their own. */
const RUNNING_REFRESH_MS = 5_000;

interface AgentOption {
  agent_name: string;
  agent_platform?: string | null;
  agent_category?: string | null;
}

/** Harness sessions, latest activity first. */
export default function Sessions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const range = searchParams.get('range') || '7d';
  const agent = searchParams.get('agent') || '';
  const running = searchParams.get('running') === '1';
  const withErrors = searchParams.get('errors') === '1';
  const withSubagents = searchParams.get('subagents') === '1';
  const view: 'list' | 'chart' = searchParams.get('view') === 'chart' ? 'chart' : 'list';
  const filters = {
    range,
    agent_name: agent || undefined,
    running: running ? 'true' : undefined,
    has_errors: withErrors ? 'true' : undefined,
    has_subagents: withSubagents ? 'true' : undefined,
  };
  const [page, setPage] = useState(0);
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const activeCursor = cursors[page];

  const setParam = (key: string, value: string) => {
    setPage(0);
    setCursors([undefined]);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  };

  const agents = useResource(async () => {
    const data = (await getAgents()) as { agents?: AgentOption[] } | AgentOption[];
    return Array.isArray(data) ? data : (data?.agents ?? []);
  }, []);
  const platformOf = useMemo(() => {
    const map = new Map<string, AgentOption>();
    for (const a of agents.data ?? []) map.set(a.agent_name, a);
    return map;
  }, [agents.data]);

  const sessions = useResource(
    () =>
      getSessions({
        ...filters,
        limit: String(PAGE_SIZE),
        ...(activeCursor ? { cursor: activeCursor } : { offset: String(page * PAGE_SIZE) }),
      }),
    [range, agent, running, withErrors, withSubagents, page, activeCursor],
    { enabled: view === 'list' },
  );
  const timeline = useResource(
    () => getSessionsTimeline(filters),
    [range, agent, running, withErrors, withSubagents],
    { enabled: view === 'chart' },
  );
  const reloadView = view === 'chart' ? timeline.reload : sessions.reload;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void reloadView(), RUNNING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [running, reloadView]);
  // Whether any session is running now, for the "Live agents" button icon.
  const liveNow = useResource(
    async () => (await getSessions({ running: 'true', range: '24h', limit: '1' })).items.length > 0,
    [],
  );
  const reloadLiveNow = liveNow.reload;
  useEffect(() => {
    const timer = setInterval(() => void reloadLiveNow(), RUNNING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [reloadLiveNow]);
  const chip = (key: string, on: boolean, label: string) => (
    <button
      type="button"
      className={cx('feedback-tag btn btn-sm', on ? 'feedback-tag--selected' : 'btn-ghost')}
      aria-pressed={on}
      onClick={() => setParam(key, on ? '' : '1')}
    >
      {label}
    </button>
  );

  const harnessIcon = (name: string | null) => {
    const info = name ? platformOf.get(name) : undefined;
    const src = info?.agent_platform
      ? platformIcon(info.agent_platform, info.agent_category ?? null)
      : null;
    return src ? (
      <ThemedIcon src={src} size={14} className="platform-icon shrink-0 rounded-[3px]" />
    ) : null;
  };

  const agentOptions: SelectOption[] = [
    { label: t('sessions.allHarnesses'), value: '' },
    ...(agents.data ?? [])
      .map((a) => a.agent_name)
      .sort()
      .map((name) => ({ label: name, value: name, icon: harnessIcon(name) })),
  ];
  const rangeOptions: SelectOption[] = ['24h', '7d', '30d', '90d', '365d'].map((value) => ({
    value,
    label: t(`messages.log.range.${value}` as 'messages.log.range.7d'),
  }));

  const items = sessions.data?.items ?? [];
  const { sorted, sort, toggle } = useTableSort(
    items,
    (
      s,
      key:
        | 'session'
        | 'harness'
        | 'started'
        | 'duration'
        | 'requests'
        | 'tokens'
        | 'cost'
        | 'models'
        | 'lastActivity',
    ) =>
      key === 'session'
        ? s.id
        : key === 'harness'
          ? s.agent_name
          : key === 'started'
            ? Date.parse(s.started_at)
            : key === 'duration'
              ? Date.parse(s.last_at) - Date.parse(s.started_at)
              : key === 'requests'
                ? s.requests
                : key === 'tokens'
                  ? s.input_tokens + s.output_tokens
                  : key === 'cost'
                    ? s.cost
                    : key === 'models'
                      ? s.models[0] && getModelDisplayName(s.models[0])
                      : Date.parse(s.last_at),
  );

  return (
    <div className="page full">
      <title>{t('sessions.pageTitle')}</title>
      <meta name="description" content={t('sessions.metaDescription')} />
      <div className="page-head">
        <Button
          variant="ghost"
          size="sm"
          className="whitespace-nowrap"
          title={t('sessions.liveAgentsHint')}
          onClick={() => navigate(LIVE_AGENTS_PAGE)}
        >
          {liveNow.data ? <LiveDot /> : <Cctv aria-hidden="true" className="size-4" />}
          {t('sessions.liveAgents')}
        </Button>
        <div className="page-actions w-full lg:w-auto lg:justify-end">
          {chip('running', running, t('sessions.filter.running'))}
          {chip('errors', withErrors, t('sessions.filter.withErrors'))}
          {chip('subagents', withSubagents, t('sessions.filter.withSubagents'))}
          <div className="w-full sm:w-44">
            <Select value={agent} onChange={(v) => setParam('agent', v)} options={agentOptions} />
          </div>
          <div className="w-full sm:w-44">
            <Select value={range} onChange={(v) => setParam('range', v)} options={rangeOptions} />
          </div>
        </div>
      </div>

      <Tabs<'list' | 'chart'>
        className="mb-4"
        label={t('sessions.title')}
        value={view}
        onChange={(v) => setParam('view', v === 'chart' ? 'chart' : '')}
        items={[
          { key: 'list', label: t('sessions.view.list') },
          { key: 'chart', label: t('sessions.view.chart') },
        ]}
      />

      {view === 'chart' ? (
        timeline.error ? (
          <ErrorState error={timeline.error} onRetry={() => void timeline.reload()} />
        ) : !timeline.data ? (
          <Skel height={360} />
        ) : timeline.data.points.length === 0 ? (
          <div className="empty">
            <h3>{t('sessions.emptyTitle')}</h3>
            <p className="max-w-md text-sm">{t('sessions.emptyBody')}</p>
          </div>
        ) : (
          <SessionsBubbleChart
            data={timeline.data}
            onOpen={(id) => navigate(`/sessions/${encodeURIComponent(id)}`)}
          />
        )
      ) : sessions.error ? (
        <ErrorState error={sessions.error} onRetry={() => void sessions.reload()} />
      ) : sessions.loading && !sessions.data ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skel key={i} height={36} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="empty">
          <h3>{t('sessions.emptyTitle')}</h3>
          <p className="max-w-md text-sm">{t('sessions.emptyBody')}</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data data-table">
              <thead>
                <tr>
                  <SortableTh sortKey="session" sort={sort} onSort={toggle}>
                    {t('sessions.col.session')}
                  </SortableTh>
                  <SortableTh sortKey="harness" sort={sort} onSort={toggle}>
                    {t('sessions.col.harness')}
                  </SortableTh>
                  <SortableTh sortKey="started" sort={sort} onSort={toggle}>
                    {t('sessions.col.started')}
                  </SortableTh>
                  <SortableTh sortKey="duration" sort={sort} onSort={toggle}>
                    {t('sessions.col.duration')}
                  </SortableTh>
                  <SortableTh sortKey="requests" sort={sort} onSort={toggle} className="text-right">
                    {t('sessions.col.requests')}
                  </SortableTh>
                  <SortableTh sortKey="tokens" sort={sort} onSort={toggle} className="text-right">
                    {t('sessions.col.tokens')}
                  </SortableTh>
                  <SortableTh sortKey="cost" sort={sort} onSort={toggle} className="text-right">
                    {t('sessions.col.cost')}
                  </SortableTh>
                  <SortableTh sortKey="models" sort={sort} onSort={toggle}>
                    {t('sessions.col.models')}
                  </SortableTh>
                  <SortableTh sortKey="lastActivity" sort={sort} onSort={toggle}>
                    {t('sessions.col.lastActivity')}
                  </SortableTh>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {sorted.map((s) => {
                  const to = `/sessions/${encodeURIComponent(s.id)}`;
                  const active = isActive(s.last_at);
                  return (
                    <tr
                      key={`${s.agent_id}:${s.id}`}
                      className="msg-row--clickable cursor-pointer"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('a, button')) return;
                        navigate(to);
                      }}
                    >
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            to={to}
                            className="mono whitespace-nowrap text-xs text-ink"
                            title={s.id}
                          >
                            {shortId(s.id)}
                          </Link>
                          {s.subagents > 0 ? (
                            <Badge>{t('sessions.subagents', { count: s.subagents })}</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          {harnessIcon(s.agent_name)}
                          {s.agent_name ?? '—'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-xs">{formatDateTime(s.started_at)}</td>
                      <td className="whitespace-nowrap">{spanLabel(s.started_at, s.last_at)}</td>
                      <td className="text-right tabular-nums">
                        {formatNumber(s.requests)}
                        {s.failed > 0 ? (
                          <div className="text-xs text-danger">
                            {t('sessions.failed', { count: s.failed })}
                          </div>
                        ) : null}
                      </td>
                      <td
                        className="text-right tabular-nums"
                        title={t('sessions.tokensInOut', {
                          input: formatNumber(s.input_tokens),
                          output: formatNumber(s.output_tokens),
                        })}
                      >
                        {formatNumber(s.input_tokens + s.output_tokens)}
                      </td>
                      <td className="whitespace-nowrap text-right tabular-nums">
                        <SessionCost session={s} />
                      </td>
                      <td className="max-w-[260px]">
                        <div className="flex flex-wrap gap-1">
                          {s.models.slice(0, 2).map((m) => (
                            <Badge key={m} className="max-w-[200px] truncate" title={m}>
                              {getModelDisplayName(m)}
                            </Badge>
                          ))}
                          {s.models.length > 2 ? (
                            <Badge title={s.models.slice(2).join(', ')}>
                              {t('sessions.more', { count: s.models.length - 2 })}
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted">
                        {formatTimeAgo(s.last_at) ?? formatDateTime(s.last_at)}
                      </td>
                      <td className="whitespace-nowrap text-right">
                        {active ? (
                          <WatchLiveButton sessionId={s.id} live inFlight={s.in_flight > 0} />
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {page > 0 || sessions.data?.has_more ? (
            <div className="flex items-center justify-end gap-2 pt-3">
              <Button
                variant="ghost"
                size="sm"
                disabled={page === 0 || sessions.loading}
                onClick={() => setPage((p) => p - 1)}
              >
                {t('sessions.prev')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!sessions.data?.has_more || sessions.loading}
                onClick={() => {
                  const nextCursor = sessions.data?.next_cursor ?? undefined;
                  setCursors((prev) => {
                    const next = prev.slice(0, page + 1);
                    next[page + 1] = nextCursor;
                    return next;
                  });
                  setPage((p) => p + 1);
                }}
              >
                {t('sessions.next')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
