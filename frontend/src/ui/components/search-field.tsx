import { clsx } from 'clsx';
import type { InputHTMLAttributes, Ref } from 'react';

export type SearchFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'aria-label' | 'type' | 'size'
> & {
  /** Accessible name: the pill has no visible label. */
  label: string;
  /** `sm`: 32px, for a top bar. */
  size?: 'sm' | 'md';
  /** Keyboard shortcut shown at the end, e.g. « ⌘K ». The page binds it. */
  shortcut?: string;
  ref?: Ref<HTMLInputElement>;
};

export function SearchField({
  label,
  size = 'md',
  shortcut,
  className,
  ref,
  ...rest
}: SearchFieldProps) {
  const small = size === 'sm';
  return (
    <div className={clsx('group/search relative min-w-0', className)}>
      <svg
        className={clsx(
          'icon pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-muted',
          small ? 'left-3 size-4' : 'left-4',
        )}
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <input
        ref={ref}
        type="search"
        aria-label={label}
        aria-keyshortcuts={shortcut?.replace('⌘', 'Meta+')}
        className={clsx(
          'w-full rounded-pill bg-surface-container-high text-ink outline-none transition-[box-shadow,background-color] duration-150 ease-standard placeholder:text-ink-muted focus-visible:inset-ring-2 focus-visible:inset-ring-focus motion-reduce:transition-none',
          small ? 'h-8 pl-9 text-body' : 'h-12 pl-12 text-body',
          shortcut ? (small ? 'pr-12' : 'pr-14') : 'pr-4',
        )}
        {...rest}
      />
      {shortcut && (
        <span
          aria-hidden="true"
          className={clsx(
            'pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-xs px-1.5 font-sans text-label-sm text-ink-muted inset-ring inset-ring-outline-soft transition-opacity duration-150 group-focus-within/search:opacity-0',
            small ? 'right-2' : 'right-3',
          )}
        >
          {shortcut}
        </span>
      )}
    </div>
  );
}
