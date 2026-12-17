import { clsx } from 'clsx';
import type { ButtonHTMLAttributes } from 'react';
import { AnimatedCheck } from '../internal/check-icon';

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> & {
  pressed?: boolean;
};

/** A filter or a suggestion, never an action with consequences. */
export function Chip({ pressed, type = 'button', className, children, ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={clsx(
        'state-layer motion-shape focus-ring inline-flex h-8 items-center justify-center gap-1 px-3 text-label-sm [&>.icon]:size-4',
        pressed
          ? 'rounded-md bg-secondary-container text-on-secondary-container'
          : 'rounded-sm text-ink inset-ring inset-ring-outline',
        className,
      )}
      {...rest}
    >
      <AnimatedCheck shown={Boolean(pressed)} size={16} gap={4} />
      {children}
    </button>
  );
}
