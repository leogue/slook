import { clsx } from 'clsx';
import type { HTMLAttributes } from 'react';
import { ToolbarContext, type ToolbarVariant } from '../internal/toolbar-context';

export type ToolbarProps = Omit<HTMLAttributes<HTMLDivElement>, 'aria-label'> & {
  label: string;
  variant?: ToolbarVariant;
};

/** Floating pill of seven actions at most; `IconButton`s inside adapt their look. */
export function Toolbar({ label, variant = 'standard', className, ...rest }: ToolbarProps) {
  return (
    <ToolbarContext value={variant}>
      <div
        role="toolbar"
        aria-label={label}
        className={clsx(
          'inline-flex items-center gap-1 rounded-pill p-2 shadow-2',
          variant === 'vibrant'
            ? 'bg-primary-container text-on-primary-container'
            : 'bg-surface-container-high text-ink',
          className,
        )}
        {...rest}
      />
    </ToolbarContext>
  );
}

export function ToolbarSeparator() {
  // biome-ignore lint/a11y/useSemanticElements: a vertical rule inside a flex row; <hr> is horizontal
  return <span role="separator" aria-orientation="vertical" className="mx-1 h-6 w-px bg-outline" />;
}
