import { clsx } from 'clsx';
import type { HTMLAttributes } from 'react';

export type ButtonGroupProps = Omit<HTMLAttributes<HTMLDivElement>, 'aria-label'> & {
  label: string;
};

/** Two to five `Segment`s; the check mark is added by `Segment`. */
export function ButtonGroup({ label, className, ...rest }: ButtonGroupProps) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a <fieldset> would need a <legend>; the label is aria-only
    <div
      role="group"
      aria-label={label}
      className={clsx('inline-flex gap-0.5', className)}
      {...rest}
    />
  );
}
