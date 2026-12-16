import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Trap Tab focus inside `container` while `open` is true and restore focus
 * to the previously-focused element on close.
 *
 * `aria-modal="true"` tells screen readers a dialog traps focus, but keyboard
 * users can still Tab their way out without this — so we wrap focus
 * imperatively at the first/last focusable element.
 */
export function useFocusTrap(
  open: boolean,
  container: RefObject<HTMLElement | null>,
  options?: {
    initialFocus?: () => HTMLElement | null | undefined;
    /** false: focus moves in on open and back on close, but Tab may leave (floating windows). */
    trap?: boolean;
  },
): void {
  const initialFocus = options?.initialFocus;
  const trap = options?.trap ?? true;
  // Capture the opener during render as `open` turns true — BEFORE React commits
  // the dialog's DOM and applies `autoFocus` to any field inside it.
  const prevOpenRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  if (open && !prevOpenRef.current) {
    openerRef.current =
      typeof document !== 'undefined'
        ? ((document.activeElement as HTMLElement | null) ?? null)
        : null;
  }
  prevOpenRef.current = open;

  useEffect(() => {
    if (!open) return;
    const root = container.current;
    if (!root) return;

    const previouslyFocused =
      openerRef.current ?? (document.activeElement as HTMLElement | null) ?? null;
    openerRef.current = null;

    // If a child inside the dialog already received focus (e.g. via autoFocus),
    // respect it instead of stealing focus back to the header close button.
    const alreadyInside =
      document.activeElement !== null &&
      document.activeElement !== root &&
      root.contains(document.activeElement);

    if (!alreadyInside) {
      const initial = initialFocus?.();
      if (initial) {
        initial.focus();
      } else {
        const body = root.querySelector<HTMLElement>('.floating-window-body');
        const bodyFocusables = body?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
        const focusables =
          bodyFocusables && bodyFocusables.length > 0
            ? bodyFocusables
            : root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
        if (focusables.length > 0) focusables[0]!.focus();
        else if (root.tabIndex >= 0 || root.hasAttribute('tabindex')) root.focus();
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (!trap || event.key !== 'Tab') return;
      const list = root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (list.length === 0) {
        event.preventDefault();
        return;
      }
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    root.addEventListener('keydown', onKeyDown);

    return () => {
      root.removeEventListener('keydown', onKeyDown);
      if (
        previouslyFocused &&
        !root.contains(previouslyFocused) &&
        document.contains(previouslyFocused)
      ) {
        previouslyFocused.focus();
      }
    };
    // initialFocus is read once per open, like the dialog's first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, container]);
}
