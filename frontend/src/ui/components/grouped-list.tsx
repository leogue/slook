import { clsx } from 'clsx';
import { type MouseEventHandler, type ReactNode, useId } from 'react';

export type GroupedListProps<Item extends { id: string }> = {
  title: string;
  description?: string;
  items: Item[];
  children: (item: Item) => ReactNode;
  actionLabel?: string;
  actionIcon?: ReactNode;
  onAction?: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  /** Rows lead somewhere: they get the hover veil; stretch the link with `after:absolute after:inset-0`. */
  linked?: boolean;
  className?: string;
};

/** Short settings lists managed one by one: header, rows, optional full-width final action. */
export function GroupedList<Item extends { id: string }>({
  title,
  description,
  items,
  children,
  actionLabel,
  actionIcon,
  onAction,
  disabled = false,
  linked = false,
  className,
}: GroupedListProps<Item>) {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={clsx('flex flex-col gap-1', className)}>
      <header className="rounded-t-xl rounded-b-xs bg-surface-raised px-6 py-6 sm:px-8">
        <div className="flex items-center gap-3">
          <h2 id={titleId} className="font-display text-title-lg">
            {title}
          </h2>
          <span className="rounded-pill bg-surface-container px-3 py-1 text-label-sm">
            {items.length}
          </span>
        </div>
        {description && <p className="mt-2 text-ink-muted">{description}</p>}
      </header>
      <ul aria-labelledby={titleId} className="flex flex-col gap-1">
        {items.map((item) => (
          <li
            key={item.id}
            className={clsx(
              'group flex items-center gap-4 rounded-xs bg-surface-raised px-6 py-5 sm:px-8',
              !actionLabel && 'last:rounded-b-xl',
              linked && 'state-layer',
            )}
          >
            {children(item)}
          </li>
        ))}
      </ul>
      {actionLabel && (
        <button
          type="button"
          onClick={onAction}
          disabled={disabled}
          className="state-layer motion-shape focus-ring flex w-full items-center gap-3 rounded-t-xs rounded-b-xl bg-surface-raised px-6 py-5 text-left text-body-lg text-primary sm:px-8"
        >
          {actionIcon}
          {actionLabel}
        </button>
      )}
    </section>
  );
}
