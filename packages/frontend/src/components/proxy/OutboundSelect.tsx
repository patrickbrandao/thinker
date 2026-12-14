import type { ReactNode } from 'react';
import { ChevronDown, Cog, GlobeLock, Layers, Server, Waypoints } from 'lucide-react';
import { t } from '../../i18n/index.js';
import type { AssignmentMode } from '../../services/api/proxies.js';
import { cx, Menu, MenuItem } from '../ui.js';

export interface OutboundOption {
  /** `inherit`, `global`, `direct`, `profile:<id>` or `proxy:<id>`. */
  value: string;
  label: string;
}

/** Select value of a stored assignment. */
export function encodeOutbound(a: {
  mode: AssignmentMode;
  profile_id?: string | null;
  proxy_id?: string | null;
}): string {
  if (a.mode === 'profile' && a.profile_id) return `profile:${a.profile_id}`;
  if (a.mode === 'proxy' && a.proxy_id) return `proxy:${a.proxy_id}`;
  return a.mode;
}

/** Mode of a select value and the profile or proxy server it points to. */
export function decodeOutbound(value: string): [AssignmentMode, string | null] {
  const match = /^(profile|proxy):(.+)$/.exec(value);
  return match ? [match[1] as AssignmentMode, match[2]!] : [value as AssignmentMode, null];
}

/** Icon of an outbound option: cog (global default), globe-lock (direct), waypoints (profile), server. */
export function outboundIcon(value: string): ReactNode {
  if (value === 'direct') return <GlobeLock aria-hidden="true" />;
  if (value.startsWith('profile:')) return <Waypoints aria-hidden="true" />;
  if (value.startsWith('proxy:')) return <Server aria-hidden="true" />;
  if (value === 'inherit-provider') return <Layers aria-hidden="true" />;
  return <Cog aria-hidden="true" />;
}

/** Options for the global default, direct, each profile and each proxy server. */
export function baseOutboundOptions(
  profiles: Array<{ id: string; name: string }>,
  proxies: Array<{ id: string; name: string; enabled: boolean }> = [],
): OutboundOption[] {
  return [
    { value: 'global', label: t('proxies.assignment.global') },
    { value: 'direct', label: t('proxies.assignment.direct') },
    ...profiles.map((p) => ({
      value: `profile:${p.id}`,
      label: t('proxies.assignment.profileNamed', { name: p.name }),
    })),
    ...proxies.map((p) => ({
      value: `proxy:${p.id}`,
      label: t('proxies.assignment.proxyNamed', {
        name: p.enabled ? p.name : t('proxies.binding.disabledOption', { name: p.name }),
      }),
    })),
  ];
}

/**
 * Dropdown of outbound options with an icon per option (a native select
 * cannot show icons). `iconFor` maps an option value to its icon key.
 */
export default function OutboundSelect({
  value,
  options,
  onChange,
  disabled,
  label,
  iconFor = (v) => v,
  className,
}: {
  value: string;
  options: OutboundOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  label: string;
  iconFor?: (value: string) => string;
  className?: string;
}) {
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <Menu
      label={label}
      className="max-h-72 overflow-auto"
      trigger={(props) => (
        <button
          type="button"
          {...props}
          aria-label={label}
          disabled={disabled}
          className={cx(
            'field flex w-full min-w-[220px] items-center gap-2 text-left [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted',
            className,
          )}
        >
          {current ? outboundIcon(iconFor(current.value)) : null}
          <span className="min-w-0 flex-1 truncate">{current?.label ?? '—'}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      )}
    >
      {options.map((option) => (
        <MenuItem
          key={option.value}
          icon={outboundIcon(iconFor(option.value))}
          active={option.value === value}
          onSelect={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
