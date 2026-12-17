import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export type ToastProps = {
  /** `null` hides the toast. */
  message: ReactNode | null;
  /** Optional action, e.g. « Voir ». */
  action?: { label: string; onClick: () => void };
  /** Vertical place, to stay clear of a bottom bar; defaults to `bottom-6`. */
  placement?: string;
  className?: string;
};

/**
 * Short confirmation at the bottom of the screen, announced politely. The page decides how
 * long it stays (about four seconds); it never carries an error the user must act on.
 */
export function Toast({ message, action, placement = 'bottom-6', className }: ToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        'pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4',
        placement,
      )}
    >
      {message && (
        <div
          className={clsx(
            'pointer-events-auto flex items-center gap-4 rounded-md bg-surface-inverse py-3 pr-2 pl-4 text-body text-on-surface-inverse shadow-3',
            'transition-[opacity,translate] duration-280 ease-spring starting:translate-y-4 starting:opacity-0 motion-reduce:transition-none',
            !action && 'pr-4',
            className,
          )}
        >
          <span>{message}</span>
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              className="state-layer focus-ring rounded-sm px-3 py-1.5 text-label text-primary-container"
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
