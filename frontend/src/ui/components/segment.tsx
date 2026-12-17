import { clsx } from 'clsx';
import type { ButtonHTMLAttributes } from 'react';
import { AnimatedCheck } from '../internal/check-icon';

export type SegmentProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> & {
  pressed: boolean;
};

/**
 * One choice of a `ButtonGroup`: selected, it becomes a pill with a check mark.
 * Radii are exactly half the 40px height, so the whole spring is visible:
 * with rounded-pill (64px) nothing would move until the radius drops below 20px.
 */
export function Segment({ pressed, type = 'button', className, children, ...rest }: SegmentProps) {
  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={clsx(
        'state-layer motion-shape focus-ring inline-flex h-10 items-center justify-center gap-2 px-5 text-label enabled:active:rounded-sm [&>.icon]:-ml-1 [&>.icon]:size-[18px]',
        // The selected fill is a layer that blooms from the center with the spring,
        // instead of a flat color crossfade that goes through washed-out tones.
        'overflow-hidden bg-surface-container-high after:absolute after:inset-0 after:-z-10 after:rounded-[inherit] after:bg-primary after:transition-[opacity,scale] after:duration-280 after:ease-spring motion-reduce:after:transition-none',
        pressed
          ? 'rounded-[20px] text-on-primary after:opacity-100 after:scale-100'
          : 'rounded-xs text-ink first:rounded-l-[20px] last:rounded-r-[20px] after:opacity-0 after:scale-x-75 after:scale-y-50',
        className,
      )}
      {...rest}
    >
      <AnimatedCheck shown={pressed} size={18} gap={8} />
      {children}
    </button>
  );
}
