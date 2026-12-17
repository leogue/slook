import { clsx } from 'clsx';
import type { InputHTMLAttributes, ReactNode } from 'react';

export type SwitchProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'role' | 'children'
> & {
  /** Names the setting. */
  children: ReactNode;
};

/** For a setting applied immediately. */
export function Switch({ className, children, ...rest }: SwitchProps) {
  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-3', className)}>
      <input
        type="checkbox"
        // biome-ignore lint/a11y/useAriaPropsForRole: a native checkbox exposes its checked state to the switch role
        role="switch"
        className="focus-ring relative m-0 h-8 w-13 shrink-0 cursor-pointer appearance-none rounded-pill bg-surface-container-high inset-ring-2 inset-ring-outline transition-[background-color,box-shadow] duration-150 ease-standard after:absolute after:top-2 after:left-2 after:size-4 after:rounded-pill after:bg-outline after:transition-all after:duration-280 after:ease-spring checked:bg-primary checked:inset-ring-0 checked:after:top-1 checked:after:left-6 checked:after:size-6 checked:after:bg-on-primary active:after:w-7 checked:active:after:left-5 disabled:cursor-not-allowed disabled:opacity-38 motion-reduce:transition-none motion-reduce:after:transition-none"
        {...rest}
      />
      {children}
    </label>
  );
}
