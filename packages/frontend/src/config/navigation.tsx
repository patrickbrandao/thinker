import {
  BrainCircuit,
  Cctv,
  Settings,
  ShieldCheck,
  Terminal,
  Unplug,
  Users,
  CreditCard,
  FlaskConical,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  ScrollText,
  MessagesSquare,
  LayoutArrowRight,
  Zap,
  type LucideIcon,
  Network,
  BellRing,
  Brain,
  BrainCog,
  EthernetPort,
} from 'lucide-react';
import { t, type TranslationKey } from '../i18n/index.js';
import { LIVE_AGENTS_PAGE } from '../pages/sessions/session-format.js';
import { connectionBreadcrumbSignal } from '../services/connection-breadcrumb-store.js';

/**
 * The main menu. The sidebar, the topbar trail and the ⌘K "Go to" commands
 * all read this list, so a new page is added here once. Account, organization,
 * administration and integrations live in the user menu (UserMenu.tsx).
 */
export interface NavItem {
  key: string;
  to: string;
  label: TranslationKey;
  icon: LucideIcon;
  /** Extra path prefixes that also mark the item active. */
  match?: string[];
}

export interface NavGroup {
  key: string;
  /** Group heading; the first group has none. */
  label?: TranslationKey;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  {
    key: 'main',
    label: 'nav.sectionObservability',
    items: [
      { key: 'overview', to: '/overview', label: 'nav.overview', icon: LayoutDashboard },
      {
        key: 'liveAgents',
        to: LIVE_AGENTS_PAGE,
        label: 'nav.liveAgents',
        icon: Cctv,
      },
      { key: 'sessions', to: '/sessions', label: 'nav.sessions', icon: MessagesSquare },
      { key: 'requests', to: '/messages', label: 'nav.requests', icon: ScrollText },
      { key: 'alerts', to: '/alerts', label: 'nav.alerts', icon: BellRing },
      { key: 'topology', to: '/topology', label: 'nav.topology', icon: LayoutArrowRight },
    ],
  },
  {
    key: 'clients',
    label: 'nav.sectionClients',
    items: [{ key: 'harnesses', to: '/harnesses', label: 'nav.harnesses', icon: BrainCircuit }],
  },
  {
    key: 'providers',
    label: 'nav.sectionProviders',
    items: [
      { key: 'local', to: '/providers/local', label: 'nav.local', icon: HardDrive },
      { key: 'usage', to: '/providers/usage-based', label: 'nav.usageBased', icon: KeyRound },
      {
        key: 'subscriptions',
        to: '/providers/subscriptions',
        label: 'nav.subscriptions',
        icon: CreditCard,
      },
    ],
  },
  {
    key: 'aiModels',
    label: 'nav.sectionAiModels',
    items: [
      { key: 'models', to: '/providers/models', label: 'nav.models', icon: Brain },
      {
        key: 'virtualModels',
        to: '/providers/virtual-models',
        label: 'nav.virtualModels',
        icon: BrainCog,
      },
    ],
  },
  {
    key: 'tools',
    label: 'nav.sectionTools',
    items: [{ key: 'playground', to: '/playground', label: 'nav.playground', icon: FlaskConical }],
  },
];

/**
 * The path the menu highlights. A connection page belongs to the list of its
 * account kind (Local, Usage-based or Subscriptions), known once it loads.
 */
function menuPath(pathname: string): string {
  if (!pathname.startsWith('/providers/connections/')) return pathname;
  const crumb = connectionBreadcrumbSignal();
  return crumb.name ? crumb.backLink : pathname;
}

export function isNavActive(item: NavItem, rawPathname: string): boolean {
  const pathname = menuPath(rawPathname);
  return [item.to, ...(item.match ?? [])].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Pages reached from the user menu. Not in the sidebar, but the topbar shows
 * their title and icon like a menu item's.
 */
export const USER_MENU_PAGES: NavItem[] = [
  { key: 'account', to: '/account', label: 'nav.accountPreferences', icon: Settings },
  { key: 'organization', to: '/organization', label: 'nav.organization', icon: Users },
  { key: 'triggers', to: '/triggers', label: 'nav.triggers', icon: Zap },
  { key: 'proxyServers', to: '/proxy-servers', label: 'nav.proxyServers', icon: Network },
  { key: 'ipPrefixLists', to: '/ip-prefix-lists', label: 'nav.ipPrefixLists', icon: EthernetPort },
  { key: 'adminUsers', to: '/admin/users', label: 'nav.users', icon: ShieldCheck },
  { key: 'mcp', to: '/integrations/mcp', label: 'nav.mcpServer', icon: Unplug },
  { key: 'cli', to: '/integrations/cli', label: 'nav.cli', icon: Terminal },
];

/** The menu item the current path belongs to, for the topbar title. */
export function activeNavItem(pathname: string): NavItem | undefined {
  for (const group of NAVIGATION) {
    const hit = group.items.find((item) => isNavActive(item, pathname));
    if (hit) return hit;
  }
  return USER_MENU_PAGES.find((item) => isNavActive(item, pathname));
}

export const navLabel = (item: NavItem): string => t(item.label);
