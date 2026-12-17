import { clsx } from 'clsx';
import type { ButtonHTMLAttributes } from 'react';

export type FabProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'tertiary' | 'tonal' | 'primary';
  extended?: boolean;
};

const variants = {
  tertiary: 'bg-tertiary-container text-on-tertiary-container',
  tonal: 'bg-primary-container text-on-primary-container',
  primary: 'bg-primary text-on-primary',
};

/** One per screen: the only yellow fill of an app. */
export function Fab({
  variant = 'tertiary',
  extended = false,
  type = 'button',
  className,
  ...rest
}: FabProps) {
  return (
    <button
      type={type}
      className={clsx(
        'state-layer motion-shape focus-ring inline-flex h-14 min-w-14 items-center justify-center gap-3 rounded-lg text-body-lg font-semibold shadow-2 hover:shadow-3 enabled:active:rounded-md [&_.icon]:size-6',
        extended ? 'pr-6 pl-5' : 'px-4',
        variants[variant],
        className,
      )}
      {...rest}
    />
  );
}
