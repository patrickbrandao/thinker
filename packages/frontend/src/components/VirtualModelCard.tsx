import type { ReactNode } from 'react';
import type {
  AuthType,
  AvailableModel,
  CustomProviderData,
  ModelRoute,
  RequestParamDefaults,
  RoutingProvider,
} from '../services/api.js';
import {
  clearVirtualModelOverride,
  clearVirtualModelFallbacks,
  setVirtualModelFallbacks,
  type VirtualModel,
} from '../services/api/virtual-models.js';
import RouteChainCard from './RouteChainCard.js';
import VirtualModelShadowWarning from './VirtualModelShadowWarning.js';
import VirtualModelTitle from './VirtualModelTitle.js';
import { modelParamsScopeForVirtualModel } from 'thinker-shared';
import { t } from '../i18n/index.js';
import { Link2 } from 'lucide-react';
import { cx } from './ui.js';

export interface VirtualModelCardProps {
  agentName: string;
  virtualModel: VirtualModel;
  models: AvailableModel[];
  customProviders: CustomProviderData[];
  connectedProviders: RoutingProvider[];
  onOverride: (
    model: string,
    provider: string,
    authType?: AuthType,
    providerKeyLabel?: string,
  ) => void | Promise<void>;
  onFallbacksUpdate: (fallbacks: string[], routes?: ModelRoute[] | null) => void;
  onEdit: () => void;
  onDelete: () => void;
  onShowExample: () => void;
  /** Local model: turn it into a global one. */
  onPromote?: () => void;
  /** Link: turn it into a local copy. Absent when the global one is on every harness. */
  onDetach?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Drag handle rendered before the name, supplied by the section. */
  dragHandle?: ReactNode;
  getModelParams?: (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
  ) => RequestParamDefaults | null;
  setModelParams?: (
    scope: string,
    provider: string,
    authType: AuthType,
    model: string,
    params: RequestParamDefaults | null,
  ) => Promise<unknown>;
}

/**
 * A virtual model (ADR 0004): the shared route-chain card (primary and up to
 * 9 fallbacks) titled "Virtual model: <name>", with the shadowing warning.
 * The switches live in the edit modal.
 */
export default function VirtualModelCard(props: VirtualModelCardProps) {
  const vm = props.virtualModel;
  const linked = !!vm.global_id;
  // A link takes traffic only while the global model is enabled too.
  const active = vm.enabled && !vm.global_disabled;

  return (
    <RouteChainCard
      agentName={props.agentName}
      chain={vm}
      cardClass="routing-card--virtual-model"
      classList={{ 'routing-card--virtual-model-inactive': !active }}
      routeStatus={vm.route_status}
      statusTarget={linked ? undefined : { chain: 'virtual_model', chainKey: vm.id }}
      readOnly={linked}
      attention={active && vm.routable === false}
      models={props.models}
      customProviders={props.customProviders}
      connectedProviders={props.connectedProviders}
      onOverride={props.onOverride}
      onFallbacksUpdate={props.onFallbacksUpdate}
      persistFallbacks={(models, routes) =>
        setVirtualModelFallbacks(props.agentName, vm.id, models, routes)
      }
      persistClearFallbacks={() => clearVirtualModelFallbacks(props.agentName, vm.id)}
      persistClearChain={() => clearVirtualModelOverride(props.agentName, vm.id)}
      paramsScope={modelParamsScopeForVirtualModel(vm.id)}
      getModelParams={props.getModelParams}
      setModelParams={props.setModelParams}
      titleLeading={props.dragHandle}
      titleContent={<VirtualModelTitle name={vm.name} onShowExample={props.onShowExample} />}
      titleExtra={
        <>
          {linked ? (
            <span
              className="virtual-model-card__linked badge is-info"
              title={t('models.vmCard.linkedTitle', { name: vm.global_name ?? vm.name })}
            >
              <Link2 aria-hidden="true" className="size-3" />
              {t('models.vmCard.linked')}
            </span>
          ) : null}
          {!active ? (
            <span className="virtual-model-card__inactive badge">
              {vm.enabled ? t('models.vmCard.globalDisabled') : t('models.vmCard.inactive')}
            </span>
          ) : null}
        </>
      }
      details={
        <>
          {linked && vm.global_name && vm.global_name !== vm.name ? (
            <p className="virtual-model-card__global m-0 text-xs text-muted">
              {t('models.vmCard.linkedTo', { name: vm.global_name })}
            </p>
          ) : null}
          <VirtualModelShadowWarning shadows={vm.shadows ?? []} enabled={vm.enabled} />
        </>
      }
      renderMenu={(close) => {
        const item = (label: string, action: () => void, danger = false) => (
          <button
            type="button"
            className={cx(
              'header-tier-card__menu-item menu-item',
              danger && 'header-tier-card__menu-item--danger is-danger',
            )}
            onClick={() => {
              close();
              action();
            }}
          >
            {label}
          </button>
        );
        return (
          <>
            {item(t('models.vmCard.copyExample'), props.onShowExample)}
            {item(linked ? t('models.vmCard.editLink') : t('models.vmCard.edit'), props.onEdit)}
            {props.onPromote ? item(t('models.vmCard.promote'), props.onPromote) : null}
            {props.onDetach ? item(t('models.vmCard.detach'), props.onDetach) : null}
            {props.onMoveUp ? item(t('models.vmCard.moveUp'), () => props.onMoveUp?.()) : null}
            {props.onMoveDown
              ? item(t('models.vmCard.moveDown'), () => props.onMoveDown?.())
              : null}
            {linked && vm.global_all_harnesses
              ? null
              : item(
                  linked ? t('models.vmCard.unlink') : t('models.vmCard.delete'),
                  props.onDelete,
                  true,
                )}
          </>
        );
      }}
    />
  );
}
