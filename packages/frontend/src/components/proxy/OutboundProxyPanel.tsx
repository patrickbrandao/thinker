import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Network } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { useResource } from '../../lib/use-resource.js';
import {
  getProxyAssignment,
  listProxies,
  listProxyProfiles,
  setProxyAssignment,
  type ChainItem,
  type ProxyAssignment,
  type ProxyMode,
  type ProxyTargetType,
} from '../../services/api/proxies.js';
import { toast } from '../../services/toast-store.js';
import { Badge, Button, Panel } from '../ui.js';
import OutboundSelect, {
  baseOutboundOptions,
  decodeOutbound,
  encodeOutbound,
} from './OutboundSelect.js';
import { groupChain } from './proxy-chain.js';

/** "A → B | C (session affinity) → Direct": balanced lines joined by "|". */
export function chainText(chain: ChainItem[]): string {
  return groupChain(chain)
    .map((items) => {
      const names = items
        .map((item) => (item.kind === 'direct' ? t('proxies.egress.direct') : item.name))
        .join(' | ');
      const mode = items[0]?.mode;
      return mode === 'affinity' || mode === 'request'
        ? `${names} (${t(`proxies.lines.short.${mode}`)})`
        : names;
    })
    .join(' → ');
}

/** Label of a mode: "Global proxy", "Direct", "Profile X" or "Server X". */
export function modeLabel(mode: ProxyMode, name?: string | null): string {
  if (mode === 'direct') return t('proxies.assignment.direct');
  if (mode === 'profile') return t('proxies.assignment.profileNamed', { name: name ?? '?' });
  if (mode === 'proxy') return t('proxies.assignment.proxyNamed', { name: name ?? '?' });
  return t('proxies.assignment.global');
}

/** "Effective: Profile X (A → B)" / "Global proxy" / "Direct". */
export function EffectiveProxyBadge({ assignment }: { assignment: ProxyAssignment }) {
  const { mode, chain, profile_name, proxy_name, global } = assignment.effective;
  const label =
    mode === 'profile'
      ? `${modeLabel(mode, profile_name)}${chain.length ? ` (${chainText(chain)})` : ''}`
      : mode === 'global' && !global
        ? t('proxies.assignment.globalNone')
        : modeLabel(mode, proxy_name);
  const tone = mode === 'direct' ? 'neutral' : mode === 'global' ? 'info' : 'accent';
  return (
    <Badge tone={tone} title={global ?? undefined}>
      {label}
    </Badge>
  );
}

/**
 * How a connection or a trigger leaves Thinker: inherit (connections: the
 * provider default; triggers: the global proxy), global proxy, direct, an
 * outbound profile or one proxy server (which fails closed).
 */
export default function OutboundProxyPanel({
  targetType,
  targetId,
  title,
  description,
  canManage,
  bare,
}: {
  targetType: ProxyTargetType;
  targetId: string;
  title?: string;
  description?: string;
  canManage: boolean;
  /** Render without the panel frame (inside a dialog). */
  bare?: boolean;
}) {
  const assignment = useResource(async () => {
    const res = await getProxyAssignment(targetType, targetId);
    // Anything but an assignment (older backend, unexpected payload) hides the section.
    if (!res || !res.effective) throw new Error('bad assignment');
    return res;
  }, [targetType, targetId]);
  const profiles = useResource(async () => (await listProxyProfiles())?.profiles ?? [], []);
  const proxies = useResource(async () => (await listProxies())?.proxies ?? [], []);
  const [value, setValue] = useState('inherit');
  const [saving, setSaving] = useState(false);
  const isConnection = targetType === 'connection';

  useEffect(() => {
    if (assignment.data) setValue(encodeOutbound(assignment.data));
  }, [assignment.data]);

  if (assignment.error) return null;

  const saved = assignment.data ? encodeOutbound(assignment.data) : '';
  const dirty = !!assignment.data && value !== saved;
  const inherited = assignment.data?.inherited;

  const save = async () => {
    const [mode, refId] = decodeOutbound(value);
    setSaving(true);
    try {
      assignment.setData(await setProxyAssignment(targetType, targetId, mode, refId));
      toast.success(t('proxies.binding.saved'));
    } catch {
      // toasted
    } finally {
      setSaving(false);
    }
  };

  const body = (
    <div className="flex flex-col gap-3">
      {description ? <p className="m-0 text-sm text-muted">{description}</p> : null}
      {assignment.data ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">{t('proxies.binding.effectiveLabel')}</span>
          <EffectiveProxyBadge assignment={assignment.data} />
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">{t('common.loading')}</p>
      )}
      {assignment.data ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full max-w-[360px]">
            <OutboundSelect
              label={t('proxies.binding.mode')}
              value={value}
              disabled={!canManage}
              onChange={setValue}
              iconFor={(v) => (v === 'inherit' && isConnection ? 'inherit-provider' : v)}
              options={[
                {
                  value: 'inherit',
                  label:
                    isConnection && inherited
                      ? t('proxies.assignment.inheritProvider', {
                          mode: modeLabel(
                            inherited.mode,
                            inherited.mode === 'proxy'
                              ? inherited.proxy_name
                              : inherited.profile_name,
                          ),
                        })
                      : t('proxies.assignment.inheritGlobal'),
                },
                ...baseOutboundOptions(profiles.data ?? [], proxies.data ?? []).filter(
                  (o) => isConnection || o.value !== 'global',
                ),
              ]}
            />
          </div>
          {canManage ? (
            <>
              <Button size="sm" busy={saving} disabled={!dirty} onClick={() => void save()}>
                {t('common.save')}
              </Button>
              {dirty ? (
                <Button variant="ghost" size="sm" onClick={() => setValue(saved)}>
                  {t('common.cancel')}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      {value.startsWith('proxy:') ? (
        <p className="hint m-0">{t('proxies.assignment.proxyHint')}</p>
      ) : null}
      {canManage && profiles.data?.length === 0 && proxies.data?.length === 0 ? (
        <p className="hint m-0">
          {t('proxies.binding.noProxies')}{' '}
          <Link to="/proxy-servers" className="link-action">
            {t('proxies.binding.manageProxies')}
          </Link>
        </p>
      ) : null}
    </div>
  );

  if (bare) {
    return (
      <div>
        <span className="label">{title ?? t('proxies.binding.title')}</span>
        {body}
      </div>
    );
  }
  return (
    <Panel title={title ?? t('proxies.binding.title')} icon={<Network aria-hidden="true" />}>
      {body}
    </Panel>
  );
}
