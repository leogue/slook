import { clsx } from 'clsx';
import type { MouseEventHandler, ReactNode } from 'react';

export type CardProps = {
  variant?: 'raised' | 'filled' | 'outlined' | 'hero';
  onClick?: MouseEventHandler<HTMLButtonElement>;
  className?: string;
  children: ReactNode;
};

const variants = {
  raised: 'rounded-lg bg-surface-raised p-6 text-ink',
  filled: 'rounded-lg bg-surface-container p-6 text-ink',
  outlined: 'rounded-lg p-6 text-ink inset-ring inset-ring-outline-soft',
  hero: 'rounded-xl bg-primary-container p-8 text-on-primary-container',
};

/** `onClick` makes the whole card a button. One `hero` per page. */
export function Card({ variant = 'raised', onClick, className, children }: CardProps) {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={clsx(
          'motion-shape focus-ring flex cursor-pointer flex-col items-stretch text-left active:rounded-md',
          variants[variant],
          variant === 'filled' ? 'hover:bg-surface-container-high' : 'hover:shadow-1',
          className,
        )}
      >
        {children}
      </button>
    );
  }
  return <div className={clsx('block', variants[variant], className)}>{children}</div>;
}
