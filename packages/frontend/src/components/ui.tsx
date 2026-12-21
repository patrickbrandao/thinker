/**
 * Console primitives (skill: components.md). Pages build on these and on the
 * classes in styles/base.css and shell.css; colors only from tokens.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, type LinkProps } from 'react-router';
import { X } from 'lucide-react';
import { useFocusTrap } from '../services/use-focus-trap.js';
import { t } from '../i18n/index.js';

/** Joins class names, skipping falsy ones. */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'ghost' | 'quiet' | 'danger';
type Size = 'sm' | 'md' | 'lg';

function buttonClass(variant: Variant = 'primary', size: Size = 'md', block?: boolean) {
  return cx(
    'btn',
    variant !== 'primary' && `btn-${variant}`,
    size !== 'md' && `btn-${size}`,
    block && 'btn-block',
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  block?: boolean;
  busy?: boolean;
}

export function Button({
  variant,
  size,
  block,
  busy,
  className,
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(buttonClass(variant, size, block), className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  block,
  className,
  ...rest
}: LinkProps & { variant?: Variant; size?: Size; block?: boolean }) {
  return <Link className={cx(buttonClass(variant, size, block), className)} {...rest} />;
}

export function IconButton({
  label,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      className={cx('icon-btn', className)}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Panel({
  title,
  icon,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cx('panel', className)}>
      {title || actions ? (
        <div className="panel-head">
          {title ? (
            <h2>
              {icon}
              {title}
            </h2>
          ) : (
            <span />
          )}
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cx('panel-body', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Label + control + hint. Pass the control as children with className="field". */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="hint" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : hint ? (
        <p className="hint">{hint}</p>
      ) : null}
    </div>
  );
}

type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'accent' | 'info' | 'outline';

export function Badge({
  tone = 'neutral',
  mono,
  children,
  className,
  title,
}: {
  tone?: Tone;
  mono?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      className={cx('badge', tone !== 'neutral' && `is-${tone}`, mono && 'mono', className)}
      title={title}
    >
      {children}
    </span>
  );
}

export function Status({
  tone = 'off',
  pulse,
  children,
}: {
  tone?: 'ok' | 'off' | 'warn' | 'danger';
  pulse?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={cx('status', tone !== 'off' && `is-${tone}`, pulse && 'is-pulse')}>
      {children}
    </span>
  );
}

export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  count?: number;
  icon?: ReactNode;
  to?: string;
}

export function Tabs<K extends string>({
  items,
  value,
  onChange,
  className,
  label,
  end,
}: {
  items: TabItem<K>[];
  value: K;
  onChange?: (key: K) => void;
  className?: string;
  label?: string;
  /** Actions on the right end of the tab row (e.g. a Manage button). */
  end?: ReactNode;
}) {
  return (
    <div className={cx('tabs', className)} role="tablist" aria-label={label}>
      {items.map((item) => {
        const content = (
          <>
            {item.icon}
            {item.label}
            {item.count !== undefined ? <span className="count">{item.count}</span> : null}
          </>
        );
        return item.to ? (
          <Link
            key={item.key}
            to={item.to}
            role="tab"
            aria-selected={value === item.key}
            className={cx('tab', value === item.key && 'is-active')}
          >
            {content}
          </Link>
        ) : (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={value === item.key}
            className={cx('tab', value === item.key && 'is-active')}
            onClick={() => onChange?.(item.key)}
          >
            {content}
          </button>
        );
      })}
      {end ? <div className="ml-auto flex shrink-0 items-center gap-2 pb-1">{end}</div> : null}
    </div>
  );
}

/** Closes something when a pointer goes down outside `ref` or Escape is pressed. */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onClose: () => void,
): void {
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [ref, open, onClose]);
}

/**
 * Dropdown menu. `trigger` receives the props to spread on its button.
 * Placement: `align` right/left, `up` opens above the trigger.
 */
export function Menu({
  trigger,
  children,
  align = 'left',
  up,
  className,
  label,
}: {
  trigger: (props: {
    onClick: () => void;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string;
  }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'left' | 'right';
  up?: boolean;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, open, close);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {trigger({
        onClick: () => setOpen((o) => !o),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': id,
      })}
      {open ? (
        <div
          id={id}
          role="menu"
          aria-label={label}
          className={cx('menu', className)}
          style={{
            [align === 'right' ? 'right' : 'left']: 0,
            ...(up ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
          }}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('[data-menu-close]')) close();
          }}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      ) : null}
    </div>
  );
}

export function MenuItem({
  icon,
  children,
  to,
  onSelect,
  danger,
  active,
  meta,
  href,
}: {
  icon?: ReactNode;
  children: ReactNode;
  to?: string;
  href?: string;
  onSelect?: () => void;
  danger?: boolean;
  active?: boolean;
  meta?: ReactNode;
}) {
  const className = cx('menu-item', danger && 'is-danger', active && 'is-active');
  const content = (
    <>
      {icon}
      <span className="truncate">{children}</span>
      {meta ? <span className="menu-meta">{meta}</span> : null}
    </>
  );
  if (to)
    return (
      <Link to={to} role="menuitem" className={className} data-menu-close onClick={onSelect}>
        {content}
      </Link>
    );
  if (href)
    return (
      <a
        href={href}
        role="menuitem"
        className={className}
        data-menu-close
        target="_blank"
        rel="noopener noreferrer"
      >
        {content}
      </a>
    );
  return (
    <button type="button" role="menuitem" className={className} data-menu-close onClick={onSelect}>
      {content}
    </button>
  );
}

export const MenuSeparator = () => <div className="menu-sep" role="separator" />;
export const MenuHeading = ({ children }: { children: ReactNode }) => (
  <div className="menu-heading">{children}</div>
);

/**
 * Dialog window in a portal. By default it is a FLOATING window (ADR 0015):
 * no blocking backdrop, draggable by its title bar, and it closes only when
 * the user asks (the X, Cancel/Save in the content, or Escape) — never on a
 * click outside. `modal` turns it into a blocking modal (dimmed backdrop,
 * trapped focus); use it only when a case explicitly asks for a modal. Even
 * then a click outside does not close it.
 */
export function Modal({
  open,
  title,
  onClose,
  wide,
  children,
  label,
  modal,
}: {
  open: boolean;
  title?: ReactNode;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
  label?: string;
  /** Blocking modal instead of a floating window; only when explicitly requested. */
  modal?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(open && !!modal, ref);
  useEffect(() => {
    if (!open || !modal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, modal, onClose]);
  if (!open) return null;
  if (!modal) {
    return (
      <FloatingWindow
        open
        title={title}
        label={label}
        onClose={onClose}
        className={cx('floating-window--fit', wide && 'floating-window--wide')}
      >
        {children}
      </FloatingWindow>
    );
  }
  return createPortal(
    <div className="overlay">
      <div
        ref={ref}
        className={cx('modal', wide && 'wide')}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (typeof title === 'string' ? title : undefined)}
        tabIndex={-1}
      >
        {title ? (
          <div className="modal-head">
            <h2>{title}</h2>
            <IconButton label={t('common.close')} onClick={onClose}>
              <X />
            </IconButton>
          </div>
        ) : null}
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * In-app confirmation (never `window.confirm`, which embedded browsers such as
 * the desktop app's pane dismiss silently, returning false).
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel}>
      <p className="text-sm text-ink">{message}</p>
      <div className="actions mt-4 flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant={danger ? 'danger' : undefined} busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

/**
 * A non-modal window: no backdrop, the page behind stays usable and a click
 * outside never closes it. Dragged by its title bar; resized from its corner;
 * closed by its X or Escape. The title bar and `footer` stay put while the
 * body scrolls. `icon` sits left of the title. A form inside the body can put
 * its buttons in that fixed footer with `WindowFooter`.
 */
const WindowFooterSlot = createContext<HTMLElement | null>(null);

/**
 * The action buttons of a form: in a FloatingWindow they render in its fixed
 * footer (outside the scrolling body); anywhere else, in place.
 */
export function WindowFooter({ children }: { children: ReactNode }) {
  const slot = useContext(WindowFooterSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

export function FloatingWindow({
  open,
  title,
  label,
  icon,
  onClose,
  footer,
  className,
  children,
}: {
  open: boolean;
  title?: ReactNode;
  /** Accessible name when the title is not plain text. */
  label?: string;
  icon?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Focus moves into the window and back on close, but Tab may leave it: the
  // page behind stays usable (floating, not modal).
  useFocusTrap(open, ref, { trap: false });
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [footEl, setFootEl] = useState<HTMLDivElement | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A modal or open dropdown/menu takes Escape for itself; among stacked
      // floating windows only the topmost (last opened) one closes.
      if (document.querySelector('.overlay, [role="listbox"], [role="menu"]')) return;
      const windows = document.querySelectorAll('.floating-window');
      if (windows.length && windows[windows.length - 1] !== ref.current) return;
      event.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const rect = ref.current?.getBoundingClientRect();
    if (!d || !rect) return;
    // Keep the title bar on screen so the window can always be grabbed again.
    const x = Math.min(Math.max(event.clientX - d.dx, 0), window.innerWidth - rect.width);
    const y = Math.min(Math.max(event.clientY - d.dy, 0), window.innerHeight - 48);
    setPos({ x, y });
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  return createPortal(
    <div
      ref={ref}
      className={cx('floating-window', className)}
      role="dialog"
      aria-modal="false"
      aria-label={label ?? (typeof title === 'string' ? title : undefined)}
      tabIndex={-1}
      style={pos ? { left: pos.x, top: pos.y, transform: 'none' } : undefined}
    >
      <div
        className="modal-head floating-window-head"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <h2 className="flex min-w-0 items-center gap-2">
          {icon}
          <span className="truncate">{title}</span>
        </h2>
        <IconButton label={t('common.close')} onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="modal-body floating-window-body">
        <WindowFooterSlot.Provider value={footEl}>{children}</WindowFooterSlot.Provider>
      </div>
      {/* Empty (no footer, no WindowFooter) collapses through :empty. */}
      <div className="floating-window-foot" ref={setFootEl}>
        {footer}
      </div>
    </div>,
    document.body,
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      {description ? <p className="max-w-md text-sm">{description}</p> : null}
      {action}
    </div>
  );
}

export function Skel({ width, height }: { width?: number | string; height?: number | string }) {
  return <span className="skel" style={{ width, height }} aria-hidden="true" />;
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="kbd">{children}</kbd>;

export function Avatar({ name }: { name: string | null | undefined }) {
  const initial = (name ?? '').trim().charAt(0) || '?';
  return (
    <span className="avatar" aria-hidden="true">
      {initial}
    </span>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}
