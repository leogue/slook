import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export type AlertProps = {
  tone?: 'danger' | 'warning' | 'success';
  className?: string;
  children: ReactNode;
};

const tones = {
  danger: 'bg-danger-container text-on-danger-container',
  warning: 'bg-warning-container text-on-warning-container',
  success: 'bg-success-container text-on-success-container',
};

/** Message after an action: danger and warning interrupt screen readers, success is polite. */
export function Alert({ tone = 'danger', className, children }: AlertProps) {
  return (
    <p
      role={tone === 'success' ? 'status' : 'alert'}
      className={clsx('rounded-md px-4 py-3 break-words', tones[tone], className)}
    >
      {children}
    </p>
  );
}
