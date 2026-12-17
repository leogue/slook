import { clsx } from 'clsx';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from 'react';

type Look = {
  variant?: 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';
  size?: 'sm' | 'md' | 'lg';
};

export type ButtonProps = Look &
  (
    | (ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined; ref?: Ref<HTMLButtonElement> })
    | (AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; ref?: Ref<HTMLAnchorElement> })
  );

const variants = {
  filled: 'bg-primary text-on-primary',
  tonal: 'bg-primary-container text-on-primary-container',
  outlined: 'text-primary inset-ring inset-ring-outline',
  text: 'text-primary',
  danger: 'bg-danger text-on-danger',
};

const sizes = {
  sm: 'h-8 px-4 text-label-sm enabled:active:rounded-xs',
  md: 'h-10 text-label enabled:active:rounded-sm',
  lg: 'h-14 px-8 gap-3 text-body-lg font-semibold enabled:active:rounded-md',
};

/** Pill button. With `href`, a link that looks like a button. One `filled` per view. */
export function buttonClass({ variant = 'filled', size = 'md' }: Look = {}): string {
  return clsx(
    'state-layer motion-shape focus-ring inline-flex items-center justify-center gap-2 rounded-pill whitespace-nowrap [&_.icon]:-ml-2',
    variants[variant],
    sizes[size],
    size === 'md' && (variant === 'text' ? 'px-4' : 'px-6'),
  );
}

export function Button(props: ButtonProps) {
  if (props.href === undefined) {
    const { variant, size, className, type = 'button', ...rest } = props;
    return (
      <button type={type} className={clsx(buttonClass({ variant, size }), className)} {...rest} />
    );
  }
  const { variant, size, className, ...rest } = props;
  return <a className={clsx(buttonClass({ variant, size }), className)} {...rest} />;
}
