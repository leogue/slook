import { clsx } from 'clsx';
import { type ReactNode, useId } from 'react';

export type DataTableColumn = { label: string; hidden?: boolean };

export type DataTableProps<Item extends { id: string }> = {
  /** Accessible name; also the visible heading when `title` is set. */
  label: string;
  title?: boolean;
  description?: string;
  actions?: ReactNode;
  columns: DataTableColumn[];
  items: Item[];
  /** One `<td>` per column. */
  row: (item: Item) => ReactNode;
  empty?: string;
  footer?: ReactNode;
  className?: string;
};

/** Data to browse and compare: rules between rows, no container. */
export function DataTable<Item extends { id: string }>({
  label,
  title = false,
  description,
  actions,
  columns,
  items,
  row,
  empty,
  footer,
  className,
}: DataTableProps<Item>) {
  const titleId = useId();
  const Element = title ? 'section' : 'div';

  return (
    <Element aria-labelledby={title ? titleId : undefined} className={clsx('min-w-0', className)}>
      {title && (
        <div className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <h2 id={titleId} className="font-display text-title-lg">
                {label}
              </h2>
              <span className="rounded-pill bg-surface-container px-3 py-1 text-label-sm">
                {items.length}
              </span>
            </div>
            {actions}
          </div>
          {description && <p className="mt-2 max-w-2xl text-ink-muted">{description}</p>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table
          aria-label={label}
          className="w-full border-separate border-spacing-0 text-left [&_td]:border-b [&_td]:border-outline-soft [&_td]:px-4 [&_td]:py-3 [&_td]:align-middle [&_td]:transition-colors [&_td]:duration-150 [&_td]:ease-standard motion-reduce:[&_td]:transition-none"
        >
          <thead>
            <tr>
              {columns.map((column, index) => (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are static and positional
                  key={index}
                  scope="col"
                  className="border-y border-outline-soft px-4 py-3 text-label whitespace-nowrap text-ink"
                >
                  <span className={column.hidden ? 'sr-only' : undefined}>{column.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr
                key={item.id}
                className="group relative [&:has(+tr:hover)>td]:border-transparent hover:[&>td]:border-transparent hover:[&>td]:bg-surface-container hover:[&>td:first-child]:rounded-l-sm hover:[&>td:last-child]:rounded-r-sm"
              >
                {row(item)}
              </tr>
            ))}
            {items.length === 0 && empty && (
              <tr>
                <td colSpan={columns.length} className="py-8! text-center text-ink-muted">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {footer && (
        <div className="flex flex-wrap items-center gap-4 px-4 py-4 text-label text-ink-muted">
          {footer}
        </div>
      )}
    </Element>
  );
}
