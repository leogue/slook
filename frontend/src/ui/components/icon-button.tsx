import { clsx } from 'clsx';
import type { ButtonHTMLAttributes } from 'react';
import { useToolbarVariant } from '../internal/toolbar-context';

export type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'aria-pressed'
> & {
  /** Required accessible name: the icon alone says nothing to a screen reader. */
  label: string;
  variant?: 'standard' | 'outlined' | 'tonal' | 'filled';
  size?: 'sm' | 'md' | 'lg';
  pressed?: boolean;
};

const variants = {
  standard: 'text-ink-muted',
  outlined: 'text-ink-muted inset-ring inset-ring-outline',
  tonal: 'bg-primary-container text-on-primary-container',
  filled: 'bg-primary text-on-primary',
};

/** Selected: a rounded square, or a disc inside a `Toolbar`. */
export function IconButton({
  label,
  variant = 'standard',
  size = 'md',
  pressed,
  type = 'button',
  className,
  ...rest
}: IconButtonProps) {
  const toolbar = useToolbarVariant();

  let look: string;
  if (toolbar === 'standard') {
    look = pressed
      ? 'rounded-pill bg-primary text-on-primary enabled:active:rounded-md'
      : 'rounded-pill text-ink enabled:active:rounded-md';
  } else if (toolbar === 'vibrant') {
    look = pressed
      ? 'rounded-pill bg-surface-raised text-ink enabled:active:rounded-md'
      : 'rounded-pill text-on-primary-container enabled:active:rounded-md';
  } else {
    look = pressed
      ? 'rounded-sm bg-primary text-on-primary'
      : clsx('rounded-pill enabled:active:rounded-sm', variants[variant]);
  }

  return (
    <button
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      className={clsx(
        'state-layer motion-shape focus-ring inline-flex shrink-0 items-center justify-center',
        size === 'lg'
          ? 'size-14 [&_.icon]:size-6'
          : size === 'sm'
            ? 'size-8 [&_.icon]:size-[18px]'
            : 'size-10',
        look,
        className,
      )}
      {...rest}
    />
  );
}
