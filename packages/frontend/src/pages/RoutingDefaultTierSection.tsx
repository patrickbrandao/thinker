import type {
  AuthType,
  AvailableModel,
  CustomProviderData,
  RequestParamDefaults,
  ResponseMode,
  RoutingProvider,
  TierAssignment,
} from '../services/api.js';
import { DEFAULT_STAGE, type StageDef } from '../services/providers.js';
import { cx } from '../components/ui.js';
import RoutingTierCard from './RoutingTierCard.js';
import { t } from '../i18n/index.js';

export interface RoutingDefaultTierSectionProps {
  agentName: string;
  tier: TierAssignment | undefined;
  models: AvailableModel[];
  customProviders: CustomProviderData[];
  activeProviders: RoutingProvider[];
  connectedProviders: RoutingProvider[];
  tiersLoading: boolean;
  changingTier: string | null;
  resettingTier: string | null;
  resettingAll: boolean;
  addingFallback: string | null;
  onDropdownOpen: (tierId: string) => void;
  onOverride: (tierId: string, model: string, provider: string, authType?: AuthType) => void;
  onPinKey?: (
    tierId: string,
    providerId: string,
    providerKeyLabel: string | null,
    authType?: AuthType,
  ) => void;
  onReset: (tierId: string) => void;
  onFallbackUpdate: (tierId: string, fallbacks: string[]) => void;
  onAddFallback: (tierId: string) => void;
  getFallbacksFor: (tierId: string) => string[];
  getTier: (tierId: string) => TierAssignment | undefined;
  responseMode: ResponseMode;
  changingResponseMode: boolean;
  onResponseModeChange: (mode: ResponseMode) => void | Promise<void>;
  embedded?: boolean;
  /**
   * Read saved per-route params from the parent's loaded map. Threaded
   * down to every model row across the tier card + fallback list so each
   * affordance shows the configured-state badge without per-row fetches.
   */
  getModelParams?: (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
  ) => RequestParamDefaults | null;
  /**
   * Persist new params for a single route. Parent is responsible for the
   * server call and the local cache update; this section just threads the
   * callback down to the affordance.
   */
  setModelParams?: (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
    params: RequestParamDefaults | null,
  ) => Promise<unknown>;
}

export default function RoutingDefaultTierSection(props: RoutingDefaultTierSectionProps) {
  const card = (stage: StageDef, tier: TierAssignment | undefined) => (
    <RoutingTierCard
      key={stage.id}
      stage={stage}
      tier={tier}
      models={props.models}
      customProviders={props.customProviders}
      activeProviders={props.activeProviders}
      tiersLoading={props.tiersLoading}
      changingTier={props.changingTier}
      resettingTier={props.resettingTier}
      resettingAll={props.resettingAll}
      addingFallback={props.addingFallback}
      agentName={props.agentName}
      onDropdownOpen={props.onDropdownOpen}
      onOverride={props.onOverride}
      onPinKey={props.onPinKey}
      onReset={props.onReset}
      onFallbackUpdate={props.onFallbackUpdate}
      onAddFallback={props.onAddFallback}
      getFallbacksFor={props.getFallbacksFor}
      connectedProviders={props.connectedProviders}
      getModelParams={props.getModelParams}
      setModelParams={props.setModelParams}
    />
  );

  const cards = (
    <div className={cx('grid grid-cols-1', props.embedded && 'mx-auto w-full max-w-2xl')}>
      {card(DEFAULT_STAGE, props.tier)}
    </div>
  );

  const subtitle = t('routing.defaultSubtitle');

  if (props.embedded) {
    return (
      <div className="flex flex-col gap-4">
        <span className="text-sm text-muted">{subtitle}</span>
        {cards}
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-ink">{t('routing.defaultTier.title')}</h2>
        <span className="text-sm text-muted">{subtitle}</span>
      </div>
      {cards}
    </section>
  );
}
