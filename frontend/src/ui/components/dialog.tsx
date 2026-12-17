import { clsx } from 'clsx';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { IconButton } from './icon-button';

export type DialogProps = {
  open: boolean;
  /** Called when the dialog closes itself (Escape) or after `open` turns false. */
  onClose: () => void;
  title: string;
  description?: string;
  /** While an operation runs, Escape does not close the dialog. */
  busy?: boolean;
  size?: 'md' | 'lg';
  /** Accessible name of a « × » button in the corner; without it, no close button. */
  closeLabel?: string;
  children: ReactNode;
};

/**
 * Centered modal on the native `<dialog>`: focus trap, Escape and top layer for free.
 * Mark the element to focus on opening with `data-autofocus`.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  busy = false,
  size = 'md',
  closeLabel,
  children,
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      // showModal focuses the first focusable element (often the close button):
      // hand the focus to the field marked for it, if any.
      element.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={onClose}
      className={clsx(
        'fixed inset-4 m-auto w-auto rounded-xl bg-surface-raised p-6 text-ink shadow-3 backdrop:bg-scrim sm:p-8',
        'transition-[opacity,scale] duration-200 ease-standard starting:open:scale-95 starting:open:opacity-0 motion-reduce:transition-none',
        size === 'lg' ? 'max-w-xl' : 'max-w-md',
      )}
    >
      <div className="flex items-start gap-4">
        <h2 id={`${id}-title`} className="min-w-0 flex-1 font-display text-title-lg">
          {title}
        </h2>
        {closeLabel && (
          <IconButton
            label={closeLabel}
            size="sm"
            disabled={busy}
            onClick={onClose}
            className="-mt-1 -mr-2"
          >
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </IconButton>
        )}
      </div>
      {description && (
        <p id={`${id}-description`} className="mt-3 break-words text-ink-muted">
          {description}
        </p>
      )}
      {children}
    </dialog>
  );
}
