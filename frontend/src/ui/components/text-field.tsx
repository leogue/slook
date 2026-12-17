import { clsx } from 'clsx';
import { type InputHTMLAttributes, useId } from 'react';

export type TextFieldProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'aria-invalid' | 'aria-describedby'
> & {
  /** Always visible. */
  label: string;
  help?: string;
  /** Says what to correct; replaces `help` while present. */
  error?: string;
};

export function TextField({ label, help, error, className, ...rest }: TextFieldProps) {
  const helpId = useId();
  const message = error ?? help;

  return (
    <div className={clsx('grid min-w-0 content-start gap-2', className)}>
      <label className="grid gap-2">
        <span className="text-label text-ink">{label}</span>
        <input
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? helpId : undefined}
          className={clsx(
            'h-12 w-full rounded-md bg-transparent px-4 text-body text-ink outline-none transition-shadow duration-150 ease-standard placeholder:text-ink-muted disabled:cursor-not-allowed disabled:opacity-38 motion-reduce:transition-none',
            error
              ? 'inset-ring-2 inset-ring-danger'
              : 'inset-ring inset-ring-outline-soft hover:inset-ring-outline focus-visible:inset-ring-2 focus-visible:inset-ring-focus',
          )}
          {...rest}
        />
      </label>
      {message && (
        <span
          id={helpId}
          className={clsx('text-label-sm', error ? 'text-danger' : 'text-ink-muted')}
        >
          {message}
        </span>
      )}
    </div>
  );
}
