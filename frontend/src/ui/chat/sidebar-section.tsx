import { clsx } from 'clsx';
import { NavArrowDown, Plus } from 'iconoir-react';
import { type ComponentType, type ReactNode, type SVGProps, useId } from 'react';

export type SidebarSectionItem = {
  key: string;
  node: ReactNode;
  /** Stays visible when the section is folded: the active conversation. */
  keep?: boolean;
};

export type SidebarSectionProps = {
  title: string;
  /** Section icon, in the same 24px column as the conversation icons. */
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  items: SidebarSectionItem[];
  collapsed: boolean;
  onToggle: () => void;
  /** Unread messages of the conversations hidden by folding (muted ones excluded). */
  hiddenUnread?: number;
  /** Last row of the section, always visible when unfolded: « Ajouter un canal ». */
  add?: { label: string; onClick: () => void };
};

/**
 * A group of conversations, indented under its title so the hierarchy reads at a glance.
 * The section icon turns into a chevron on hover or keyboard focus; the whole title row
 * folds the group. Folded, only the active conversation stays, and the title shows the
 * unread count of what it hides, so nothing needing attention disappears.
 */
export function SidebarSection({
  title,
  icon: Icon,
  items,
  collapsed,
  onToggle,
  hiddenUnread = 0,
  add,
}: SidebarSectionProps) {
  const id = useId();
  const icon =
    'icon absolute size-[18px] transition-[opacity,rotate] duration-200 ease-standard motion-reduce:transition-none';

  return (
    <section aria-labelledby={`${id}-title`} className="group/section flex flex-col">
      <h2 id={`${id}-title`}>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={`${id}-list`}
          onClick={onToggle}
          className="group/title state-layer motion-shape focus-ring flex h-8 w-full items-center gap-2 rounded-sm px-2.5 text-left text-label text-ink-muted transition-colors hover:text-ink enabled:active:rounded-xs"
        >
          <span aria-hidden="true" className="relative grid size-5 shrink-0 place-items-center">
            <Icon
              className={clsx(
                icon,
                collapsed
                  ? 'opacity-0'
                  : 'group-hover/title:opacity-0 group-focus-visible/title:opacity-0',
              )}
            />
            <NavArrowDown
              className={clsx(
                icon,
                collapsed
                  ? '-rotate-90 opacity-100'
                  : 'opacity-0 group-hover/title:opacity-100 group-focus-visible/title:opacity-100',
              )}
            />
          </span>
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {collapsed && hiddenUnread > 0 && (
            <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-primary px-1.5 text-label-sm text-on-primary tabular-nums">
              <span className="sr-only">, non lus masqués : </span>
              {hiddenUnread > 99 ? '99+' : hiddenUnread}
            </span>
          )}
        </button>
      </h2>
      {/* Children start under the title text: padding 10 + icon 20 + gap 8 = 38px. */}
      <ul id={`${id}-list`} className="flex flex-col [--row-inset:38px]">
        {items.map((item) => {
          const hidden = collapsed && !item.keep;
          return (
            <Row key={item.key} hidden={hidden}>
              {item.node}
            </Row>
          );
        })}
        {add && (
          <Row hidden={collapsed}>
            <button
              type="button"
              onClick={add.onClick}
              className="state-layer motion-shape focus-ring flex h-9 w-full items-center gap-2.5 rounded-sm pr-2.5 pl-[var(--row-inset,0.625rem)] text-left text-body text-ink-muted hover:text-ink enabled:active:rounded-xs"
            >
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center">
                <span className="grid size-5 place-items-center rounded-[6px] bg-surface-container-high">
                  <Plus className="icon size-3.5" />
                </span>
              </span>
              {add.label}
            </button>
          </Row>
        )}
      </ul>
    </section>
  );
}

/** Folds in height, and leaves the tab order while folded. */
function Row({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return (
    <li
      inert={hidden}
      className={clsx(
        'grid transition-[grid-template-rows,opacity] duration-200 ease-standard motion-reduce:transition-none',
        hidden ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
      )}
    >
      <div className="min-h-0 overflow-hidden pt-0.5">{children}</div>
    </li>
  );
}
