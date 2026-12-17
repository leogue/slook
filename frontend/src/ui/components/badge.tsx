import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export type BadgeProps = {
  tone?: 'primary' | 'secondary' | 'tertiary' | 'warning' | 'neutral' | 'muted';
  className?: string;
  children: ReactNode;
};

const tones = {
  primary: 'bg-primary-container text-on-primary-container',
  secondary: 'bg-secondary-container text-on-secondary-container',
  tertiary: 'bg-tertiary-container text-on-tertiary-container',
  warning: 'bg-warning-container text-on-warning-container',
  neutral: 'bg-surface-container text-ink',
  muted: 'bg-surface-container-high text-ink-muted',
};

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return (
    <span className={clsx('rounded-pill px-3 py-1 text-label-sm', tones[tone], className)}>
      {children}
    </span>
  );
}
