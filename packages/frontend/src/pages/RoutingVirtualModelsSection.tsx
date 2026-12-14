import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { GripVertical } from 'lucide-react';
import VirtualModelCard from '../components/VirtualModelCard.js';
import VirtualModelSnippetModal from '../components/VirtualModelSnippetModal.js';
import { ConfirmDialog, cx } from '../components/ui.js';
import {
  deleteVirtualModel,
  detachVirtualModel,
  listVirtualModels,
  promoteVirtualModel,
  reorderVirtualModels,
  setVirtualModelOverride,
  type VirtualModel,
} from '../services/api/virtual-models.js';
import type {
  AuthType,
  AvailableModel,
  CustomProviderData,
  ModelRoute,
  RequestParamDefaults,
  RoutingProvider,
} from '../services/api.js';
import { toast } from '../services/toast-store.js';
import { useResource } from '../lib/use-resource.js';
import { t } from '../i18n/index.js';
import { deleteVirtualModelPrompt } from '../services/virtual-model-form.js';
import { ROUTE_STATUS_CHANGED_EVENT } from '../services/api/route-status.js';

// The create/edit modal only mounts on click; keep it out of the route chunk.
const VirtualModelModal = lazy(() => import('../components/VirtualModelModal.js'));
const LinkedVirtualModelModal = lazy(() => import('../components/LinkedVirtualModelModal.js'));

export interface RoutingVirtualModelsSectionProps {
  agentName: string;
  models: AvailableModel[];
  customProviders: CustomProviderData[];
  connectedProviders: RoutingProvider[];
  /** Card rendered first in the grid (the `auto` chain). */
  leading?: ReactNode;
  /** Receives the opener of the create modal, for a button outside the section. */
  onCreateRef?: (open: () => void) => void;
  /** Receives the opener of the "link a global model" window (ADR 0019). */
  onLinkRef?: (open: () => void) => void;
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

/** Move `ids[from]` to position `to`. */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/**
 * "Virtual models" on a harness's Routing page (ADR 0004): model names the
 * harness can send in `model`, each with its own chain, laid out in the same
 * grid as the `auto` card. Cards are keyed by id, so a reload or a reorder
 * moves them instead of remounting them.
 */
export default function RoutingVirtualModelsSection(props: RoutingVirtualModelsSectionProps) {
  const dataRef = useRef<VirtualModel[] | undefined>(undefined);
  const list = useResource<VirtualModel[]>(
    () =>
      listVirtualModels(props.agentName).catch((err) => {
        toast.error(err instanceof Error ? err.message : t('models.section.loadFailed'));
        // A failed reload keeps what is on screen.
        return dataRef.current ?? [];
      }),
    [props.agentName],
  );
  dataRef.current = list.data;
  const reloadList = list.reload;
  useEffect(() => {
    const reload = () => void reloadList();
    window.addEventListener(ROUTE_STATUS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(ROUTE_STATUS_CHANGED_EVENT, reload);
  }, [reloadList]);
  const items: VirtualModel[] = list.data ?? [];
  const mutate = list.setData;

  const [modal, setModal] = useState<VirtualModel | 'new' | null>(null);
  const [linkModal, setLinkModal] = useState<VirtualModel | 'new' | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Pick<
    VirtualModel,
    'id' | 'name' | 'global_id'
  > | null>(null);
  const [pendingConvert, setPendingConvert] = useState<{
    kind: 'promote' | 'detach';
    vm: VirtualModel;
  } | null>(null);
  const [converting, setConverting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [snippetFor, setSnippetFor] = useState<VirtualModel | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const [armedId, setArmedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const { onCreateRef, onLinkRef } = props;

  useEffect(() => {
    onCreateRef?.(() => setModal('new'));
  }, [onCreateRef]);
  useEffect(() => {
    onLinkRef?.(() => setLinkModal('new'));
  }, [onLinkRef]);

  const replace = (saved: VirtualModel) =>
    mutate((prev) => prev?.map((v) => (v.id === saved.id ? saved : v)));

  /**
   * `shadows` and `context_length` are computed on read, and a chain or name
   * change moves them: reload the list after every write.
   */
  const reload = () => void list.reload();

  const handleOverride = async (
    vm: VirtualModel,
    model: string,
    provider: string,
    authType?: AuthType,
    keyLabel?: string,
  ) => {
    try {
      replace(
        await setVirtualModelOverride(props.agentName, vm.id, model, provider, authType, keyLabel),
      );
      reload();
    } catch (err) {
      // fetchMutate already showed the backend message; callers that save a
      // whole chain (the model manager) need the failure to roll back.
      reload();
      throw err;
    }
  };

  const handleFallbacksUpdate = (vm: VirtualModel, routes: ModelRoute[] | null | undefined) => {
    // A reset clears the primary too: only the reload knows the result.
    if (routes !== undefined) {
      mutate((prev) => prev?.map((v) => (v.id === vm.id ? { ...v, fallback_routes: routes } : v)));
    }
    reload();
  };

  const handleConvert = async (kind: 'promote' | 'detach', vm: VirtualModel) => {
    setConverting(true);
    try {
      replace(
        kind === 'promote'
          ? await promoteVirtualModel(props.agentName, vm.id)
          : await detachVirtualModel(props.agentName, vm.id),
      );
      toast.success(
        t(kind === 'promote' ? 'models.section.promoted' : 'models.section.detached', {
          name: vm.name,
        }),
      );
      reload();
    } catch {
      // fetchMutate already showed the backend message.
    } finally {
      setConverting(false);
      setPendingConvert(null);
    }
  };

  const handleDelete = async (vm: Pick<VirtualModel, 'id' | 'name'>) => {
    setDeleting(true);
    try {
      await deleteVirtualModel(props.agentName, vm.id);
      mutate((prev) => prev?.filter((v) => v.id !== vm.id));
      toast.success(t('models.section.deleted', { name: vm.name }));
    } catch {
      // fetchMutate already showed the backend message.
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  /** Focus the moved card's handle again, after React has moved it. */
  const focusHandle = (id: string) => {
    const handle = [
      ...(listRef.current?.querySelectorAll<HTMLElement>('[data-vm-handle]') ?? []),
    ].find((el) => el.dataset.vmHandle === id);
    handle?.focus();
  };

  const reorder = async (from: number, to: number, opts: { refocus?: boolean } = {}) => {
    const current = items;
    if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) {
      return;
    }
    const ids = moveId(
      current.map((v) => v.id),
      from,
      to,
    );
    const byId = new Map(current.map((v) => [v.id, v]));
    const moved = current[from]!;
    const next = ids.map((id, i) => ({ ...byId.get(id)!, sort_order: i }));
    // Moving a node in the DOM drops its focus, even when it is reused: commit
    // the move now so the handle can be focused again right after.
    flushSync(() => {
      mutate(next);
      setAnnouncement(`"${moved.name}" moved to position ${to + 1} of ${ids.length}`);
    });
    if (opts.refocus) focusHandle(moved.id);
    try {
      await reorderVirtualModels(props.agentName, ids);
    } catch {
      reload();
    }
  };

  const endDrag = () => {
    setDragId(null);
    setDropId(null);
    setArmedId(null);
  };

  return (
    <section className="routing-section routing-section--virtual-models">
      {props.leading || items.length > 0 ? (
        <div
          ref={listRef}
          className="routing-cards virtual-model-list grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(280px,340px))]"
          role="list"
        >
          {props.leading ? <div role="listitem">{props.leading}</div> : null}
          {items.map((vm, index) => (
            <div
              key={vm.id}
              className={cx(
                'virtual-model-slot rounded-surface transition-opacity',
                dragId === vm.id && 'virtual-model-slot--dragging',
                dropId === vm.id &&
                  dragId !== vm.id &&
                  'virtual-model-slot--drop-target outline-2 outline-offset-2 outline-accent',
              )}
              role="listitem"
              draggable={armedId === vm.id}
              onDragStart={(e) => {
                setDragId(vm.id);
                e.dataTransfer?.setData('text/plain', vm.id);
                if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setDropId(vm.id);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const from = items.findIndex((v) => v.id === dragId);
                endDrag();
                void reorder(from, index);
              }}
              onDragEnd={endDrag}
            >
              <VirtualModelCard
                agentName={props.agentName}
                virtualModel={vm}
                models={props.models}
                customProviders={props.customProviders}
                connectedProviders={props.connectedProviders}
                onOverride={(m: string, p: string, a?: AuthType, label?: string) =>
                  handleOverride(vm, m, p, a, label)
                }
                onFallbacksUpdate={(_models: string[], routes?: ModelRoute[] | null) =>
                  handleFallbacksUpdate(vm, routes)
                }
                onEdit={() => (vm.global_id ? setLinkModal(vm) : setModal(vm))}
                onPromote={
                  vm.global_id ? undefined : () => setPendingConvert({ kind: 'promote', vm })
                }
                onDetach={
                  vm.global_id && !vm.global_all_harnesses
                    ? () => setPendingConvert({ kind: 'detach', vm })
                    : undefined
                }
                onDelete={() => setPendingDelete(vm)}
                onShowExample={() => setSnippetFor(vm)}
                onMoveUp={index > 0 ? () => void reorder(index, index - 1) : undefined}
                onMoveDown={
                  index < items.length - 1 ? () => void reorder(index, index + 1) : undefined
                }
                getModelParams={props.getModelParams}
                setModelParams={props.setModelParams}
                dragHandle={
                  items.length > 1 ? (
                    <button
                      type="button"
                      className="virtual-model-card__drag icon-btn size-6 cursor-grab"
                      data-vm-handle={vm.id}
                      aria-label={t('models.section.reorder', { name: vm.name })}
                      title={t('models.section.dragToReorder')}
                      onPointerDown={() => setArmedId(vm.id)}
                      onPointerUp={() => {
                        if (!dragId) setArmedId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                          e.preventDefault();
                          void reorder(index, index - 1, { refocus: true });
                        } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          void reorder(index, index + 1, { refocus: true });
                        }
                      }}
                    >
                      <GripVertical aria-hidden="true" className="size-3.5" />
                    </button>
                  ) : null
                }
              />
            </div>
          ))}
        </div>
      ) : null}

      {modal ? (
        <Suspense fallback={null}>
          <VirtualModelModal
            key={modal === 'new' ? 'new' : modal.id}
            agentName={props.agentName}
            existing={items}
            editing={modal === 'new' ? undefined : modal}
            models={props.models}
            customProviders={props.customProviders}
            connectedProviders={props.connectedProviders}
            onClose={() => setModal(null)}
            onSaved={(saved: VirtualModel) => {
              const created = modal === 'new';
              setModal(null);
              if (created) {
                mutate((prev) => [...(prev ?? []), saved]);
                toast.success(t('models.section.created', { name: saved.name }));
              } else {
                replace(saved);
              }
              reload();
            }}
            onPartialSave={(saved: VirtualModel) => {
              replace(saved);
              reload();
            }}
            onDelete={
              modal === 'new'
                ? undefined
                : (id: string) => {
                    setModal(null);
                    setPendingDelete({ id, name: modal.name });
                  }
            }
          />
        </Suspense>
      ) : null}

      {linkModal ? (
        <Suspense fallback={null}>
          <LinkedVirtualModelModal
            key={linkModal === 'new' ? 'new' : linkModal.id}
            agentName={props.agentName}
            existing={items}
            editing={linkModal === 'new' ? undefined : linkModal}
            onClose={() => setLinkModal(null)}
            onSaved={(saved: VirtualModel, created: boolean) => {
              setLinkModal(null);
              if (created) {
                mutate((prev) => [...(prev ?? []), saved]);
                toast.success(t('models.section.linked', { name: saved.name }));
              } else {
                replace(saved);
              }
              reload();
            }}
          />
        </Suspense>
      ) : null}

      <ConfirmDialog
        open={!!pendingConvert}
        title={
          pendingConvert?.kind === 'detach' ? t('models.vmCard.detach') : t('models.vmCard.promote')
        }
        message={
          pendingConvert
            ? t(
                pendingConvert.kind === 'detach'
                  ? 'models.section.detachPrompt'
                  : 'models.section.promotePrompt',
                { name: pendingConvert.vm.name },
              )
            : ''
        }
        confirmLabel={t('common.confirm')}
        busy={converting}
        onConfirm={() =>
          pendingConvert && void handleConvert(pendingConvert.kind, pendingConvert.vm)
        }
        onCancel={() => setPendingConvert(null)}
      />

      <ConfirmDialog
        open={!!pendingDelete}
        title={pendingDelete?.global_id ? t('models.vmCard.unlink') : t('models.vmCard.delete')}
        message={
          pendingDelete
            ? pendingDelete.global_id
              ? t('models.section.unlinkPrompt', { name: pendingDelete.name })
              : deleteVirtualModelPrompt(pendingDelete.name)
            : ''
        }
        confirmLabel={pendingDelete?.global_id ? t('models.vmCard.unlink') : t('common.delete')}
        danger
        busy={deleting}
        onConfirm={() => pendingDelete && void handleDelete(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />

      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {snippetFor ? (
        <VirtualModelSnippetModal
          key={snippetFor.id}
          agentName={props.agentName}
          virtualModel={snippetFor}
          onClose={() => setSnippetFor(null)}
        />
      ) : null}
    </section>
  );
}
