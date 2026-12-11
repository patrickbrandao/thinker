import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router';
import { Plus, Waypoints } from 'lucide-react';
import ErrorState from '../../components/ErrorState.js';
import RouteChainCard from '../../components/RouteChainCard.js';
import type { VirtualModelModalApi } from '../../components/VirtualModelModal.js';
import { Button, ConfirmDialog, EmptyState, Modal, Skel, Switch, cx } from '../../components/ui.js';
import { t } from '../../i18n/index.js';
import { useResource } from '../../lib/use-resource.js';
import { getAgents } from '../../services/api/agents.js';
import {
  asVirtualModel,
  createGlobalVirtualModel,
  deleteGlobalVirtualModel,
  getTenantAvailableModels,
  getTenantCustomProviders,
  getTenantProviders,
  listGlobalVirtualModels,
  updateGlobalVirtualModel,
  type GlobalVirtualModel,
} from '../../services/api/global-virtual-models.js';
import type { AuthType, ModelRoute } from '../../services/api.js';
import type { VirtualModelRouteInput } from 'thinker-shared';
import { toast } from '../../services/toast-store.js';

// The create/edit window only mounts on click; keep it out of the route chunk.
const VirtualModelModal = lazy(() => import('../../components/VirtualModelModal.js'));

interface Harness {
  agent_name: string;
  display_name?: string;
}

/** Saves through the global virtual models API; errors show inline in the window. */
const globalApi: VirtualModelModalApi = {
  create: (input) =>
    createGlobalVirtualModel(
      {
        name: input.name,
        override_route: input.override_route ?? null,
        fallback_routes: input.fallback_routes ?? [],
        continue_on_default: input.continue_on_default,
        response_mode: input.response_mode,
        capability_mode: input.capability_mode,
        effort_fit: input.effort_fit,
      },
      true,
    ).then(asVirtualModel),
  update: (id, patch) => updateGlobalVirtualModel(id, patch, true).then(asVirtualModel),
  setResponseMode: (id, mode) =>
    updateGlobalVirtualModel(id, { response_mode: mode }, true).then(asVirtualModel),
  toggle: (id, enabled) => updateGlobalVirtualModel(id, { enabled }, true).then(asVirtualModel),
};

/** Which harnesses use a global virtual model: all of them, or a picked set. */
function HarnessesWindow(props: {
  model: GlobalVirtualModel;
  harnesses: Harness[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [all, setAll] = useState(props.model.all_harnesses);
  const [picked, setPicked] = useState(() => new Set(props.model.links.map((l) => l.agent_name)));
  const [saving, setSaving] = useState(false);
  const title = t('providers.virtualModels.harnessesTitle', { name: props.model.name });

  const save = async () => {
    setSaving(true);
    try {
      await updateGlobalVirtualModel(props.model.id, {
        all_harnesses: all,
        ...(all ? {} : { agents: [...picked] }),
      });
      props.onSaved();
    } catch {
      // fetchMutate already showed the backend message.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={props.onClose} title={title} label={title}>
      <div className="global-virtual-model-harnesses">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-sm font-medium text-ink">
              {t('providers.virtualModels.allHarnesses')}
            </span>
            <p className="hint mt-0.5">{t('providers.virtualModels.allHarnessesDesc')}</p>
          </div>
          <Switch
            checked={all}
            onChange={setAll}
            label={t('providers.virtualModels.allHarnesses')}
          />
        </div>

        <div
          className={cx('mt-4 flex max-h-72 flex-col gap-1 overflow-y-auto', all && 'opacity-60')}
        >
          {props.harnesses.length === 0 ? (
            <p className="text-sm text-muted">{t('providers.virtualModels.noHarnesses')}</p>
          ) : null}
          {props.harnesses.map((h) => {
            const link = props.model.links.find((l) => l.agent_name === h.agent_name);
            return (
              <label key={h.agent_name} className="check text-sm">
                <input
                  type="checkbox"
                  disabled={all}
                  checked={all || picked.has(h.agent_name)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.currentTarget.checked) next.add(h.agent_name);
                    else next.delete(h.agent_name);
                    setPicked(next);
                  }}
                />
                <span className="truncate">{h.display_name || h.agent_name}</span>
                {link && link.alias !== props.model.name ? (
                  <code className="font-mono text-xs text-muted">{link.alias}</code>
                ) : null}
                {link && !link.enabled ? (
                  <span className="badge">{t('models.vmCard.inactive')}</span>
                ) : null}
              </label>
            );
          })}
        </div>
        <p className="hint mt-3">{t('providers.virtualModels.conflictHint')}</p>

        <div className="actions">
          <Button variant="ghost" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button busy={saving} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Providers → Virtual models (ADR 0019): virtual models defined once for the
 * organization. Each harness links the ones it uses, under its own alias, and
 * reads the chain from here.
 */
export default function VirtualModels() {
  const list = useResource(() => listGlobalVirtualModels(), []);
  const models = useResource(() => getTenantAvailableModels().catch(() => []), []);
  const providers = useResource(() => getTenantProviders().catch(() => []), []);
  const customProviders = useResource(() => getTenantCustomProviders().catch(() => []), []);
  const harnesses = useResource(
    () =>
      (getAgents() as Promise<{ agents?: Harness[] }>).then((d) => d.agents ?? []).catch(() => []),
    [],
  );

  const [modal, setModal] = useState<GlobalVirtualModel | 'new' | null>(null);
  const [harnessesFor, setHarnessesFor] = useState<GlobalVirtualModel | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GlobalVirtualModel | null>(null);
  const [deleting, setDeleting] = useState(false);

  const items = list.data ?? [];
  const reload = () => void list.reload();
  const save = async (id: string, input: Parameters<typeof updateGlobalVirtualModel>[1]) => {
    try {
      await updateGlobalVirtualModel(id, input);
    } finally {
      reload();
    }
  };

  const remove = async (model: GlobalVirtualModel) => {
    setDeleting(true);
    try {
      await deleteGlobalVirtualModel(model.id);
      toast.success(t('models.section.deleted', { name: model.name }));
      reload();
    } catch {
      // fetchMutate already showed the backend message.
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const linksLine = (g: GlobalVirtualModel) => {
    if (g.all_harnesses) {
      return <span className="badge is-accent">{t('providers.virtualModels.allHarnesses')}</span>;
    }
    if (g.links.length === 0) {
      return <span className="text-muted">{t('providers.virtualModels.notLinked')}</span>;
    }
    return g.links.map((l) => (
      <Link
        key={l.link_id}
        to={`/harnesses/${encodeURIComponent(l.agent_name)}/routing`}
        className={cx('badge', !l.enabled && 'opacity-60')}
        title={
          l.alias !== g.name ? t('providers.virtualModels.asAlias', { alias: l.alias }) : undefined
        }
      >
        {l.agent_display_name || l.agent_name}
      </Link>
    ));
  };

  const createButton = (
    <Button size="sm" onClick={() => setModal('new')}>
      <Plus aria-hidden="true" />
      {t('models.section.create')}
    </Button>
  );

  return (
    <div className="page full">
      <title>{t('common.pageTitle', { page: t('nav.virtualModels') })}</title>
      <div className="page-head">
        <p className="m-0 max-w-2xl text-sm text-muted">{t('providers.virtualModels.subtitle')}</p>
        <div className="page-actions">{createButton}</div>
      </div>

      {list.error ? (
        <ErrorState error={list.error} onRetry={reload} />
      ) : list.loading && !list.data ? (
        <Skel width="100%" height={160} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Waypoints aria-hidden="true" />}
          title={t('providers.virtualModels.emptyTitle')}
          description={t('providers.virtualModels.emptyBody')}
          action={createButton}
        />
      ) : (
        <div className="routing-cards grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(280px,340px))]">
          {items.map((g) => (
            <RouteChainCard
              key={g.id}
              agentName=""
              chain={g}
              cardClass="routing-card--virtual-model"
              classList={{ 'routing-card--virtual-model-inactive': !g.enabled }}
              routeStatus={g.route_status}
              models={models.data ?? []}
              customProviders={customProviders.data ?? []}
              connectedProviders={providers.data ?? []}
              onOverride={(
                model: string,
                provider: string,
                authType?: AuthType,
                keyLabel?: string,
              ) =>
                save(g.id, {
                  override_route: { model, provider, authType, ...(keyLabel ? { keyLabel } : {}) },
                })
              }
              onFallbacksUpdate={reload}
              persistFallbacks={(names: string[], routes?: ModelRoute[]) =>
                save(g.id, {
                  fallback_routes: routes
                    ? routes.map((r): VirtualModelRouteInput => ({
                        model: r.model,
                        provider: r.provider,
                        authType: r.authType,
                        ...(r.keyLabel ? { keyLabel: r.keyLabel } : {}),
                      }))
                    : names.map((model) => ({ model })),
                })
              }
              persistClearFallbacks={() => save(g.id, { fallback_routes: [] })}
              persistClearChain={() => save(g.id, { override_route: null, fallback_routes: [] })}
              paramsScope=""
              titleContent={
                <code className="routing-card__auto header-tier-card__name truncate rounded-control border border-accent bg-accent-tint px-1.5 py-px font-mono font-bold text-accent">
                  {g.name}
                </code>
              }
              titleExtra={
                !g.enabled ? <span className="badge">{t('models.vmCard.inactive')}</span> : null
              }
              details={
                <div className="flex flex-wrap items-center gap-1 text-xs">
                  <span className="text-muted">{t('providers.virtualModels.usedBy')}</span>
                  {linksLine(g)}
                </div>
              }
              renderMenu={(close) => {
                const item = (label: string, action: () => void, danger = false) => (
                  <button
                    type="button"
                    className={cx('menu-item', danger && 'is-danger')}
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
                    {item(t('models.vmCard.edit'), () => setModal(g))}
                    {item(t('providers.virtualModels.harnesses'), () => setHarnessesFor(g))}
                    {item(t('models.vmCard.delete'), () => setPendingDelete(g), true)}
                  </>
                );
              }}
            />
          ))}
        </div>
      )}

      {modal ? (
        <Suspense fallback={null}>
          <VirtualModelModal
            key={modal === 'new' ? 'new' : modal.id}
            api={globalApi}
            existing={items.map(asVirtualModel)}
            editing={modal === 'new' ? undefined : asVirtualModel(modal)}
            models={models.data ?? []}
            customProviders={customProviders.data ?? []}
            connectedProviders={providers.data ?? []}
            onClose={() => setModal(null)}
            onSaved={(saved) => {
              if (modal === 'new') toast.success(t('models.section.created', { name: saved.name }));
              setModal(null);
              reload();
            }}
            onPartialSave={reload}
            onDelete={
              modal === 'new'
                ? undefined
                : () => {
                    setPendingDelete(modal);
                    setModal(null);
                  }
            }
          />
        </Suspense>
      ) : null}

      {harnessesFor ? (
        <HarnessesWindow
          key={harnessesFor.id}
          model={harnessesFor}
          harnesses={harnesses.data ?? []}
          onClose={() => setHarnessesFor(null)}
          onSaved={() => {
            setHarnessesFor(null);
            reload();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={!!pendingDelete}
        title={t('models.vmCard.delete')}
        message={
          pendingDelete
            ? t('providers.virtualModels.deletePrompt', {
                name: pendingDelete.name,
                n: pendingDelete.links.length,
              })
            : ''
        }
        confirmLabel={t('common.delete')}
        danger
        busy={deleting}
        onConfirm={() => pendingDelete && void remove(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
