import { clsx } from 'clsx';
import { type InputHTMLAttributes, type ReactNode, useEffect, useRef } from 'react';

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> & {
  indeterminate?: boolean;
  children: ReactNode;
};

/** For a form confirmed by a button. Checked, the box becomes a disc. */
export function Checkbox({ indeterminate = false, className, children, ...rest }: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (input.current) input.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-3', className)}>
      <input
        ref={input}
        type="checkbox"
        className="focus-ring relative m-0 size-5 shrink-0 cursor-pointer appearance-none rounded-xs inset-ring-2 inset-ring-outline transition-[background-color,border-radius] duration-150 ease-standard checked:rounded-pill checked:bg-primary checked:inset-ring-0 checked:after:absolute checked:after:top-[3.5px] checked:after:left-[6.5px] checked:after:h-[9px] checked:after:w-[5px] checked:after:rotate-45 checked:after:border-r-2 checked:after:border-b-2 checked:after:border-on-primary indeterminate:rounded-pill indeterminate:bg-primary indeterminate:inset-ring-0 indeterminate:after:absolute indeterminate:after:top-[9px] indeterminate:after:left-[5px] indeterminate:after:h-0.5 indeterminate:after:w-2.5 indeterminate:after:rounded-[1px] indeterminate:after:bg-on-primary disabled:cursor-not-allowed disabled:opacity-38 motion-reduce:transition-none"
        {...rest}
      />
      {children}
    </label>
  );
}
