import { clsx } from 'clsx';
import type { ButtonHTMLAttributes, ComponentType, SVGProps } from 'react';

export type HeaderButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'children'
> & {
  /** Full accessible name, e.g. « Membres : 4 ». */
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Optional number shown after the icon (members, pins). */
  count?: number;
};

/**
 * One action of a conversation header. Every header action shares this shape: 32px high,
 * 18px icon, muted ink, rounded rectangle, the same hover veil; a count makes it wider.
 */
export function HeaderButton({
  label,
  icon: Icon,
  count,
  type = 'button',
  className,
  ...rest
}: HeaderButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'state-layer motion-shape focus-ring inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-sm text-label text-ink-muted hover:text-ink enabled:active:rounded-xs aria-expanded:bg-ink/8 aria-expanded:text-ink',
        count === undefined ? 'px-0' : 'pr-2.5 pl-2',
        className,
      )}
      {...rest}
    >
      <Icon className="icon size-[18px]" aria-hidden="true" />
      {count !== undefined && (
        <span aria-hidden="true" className="tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}
