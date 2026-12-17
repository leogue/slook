import { clsx } from 'clsx';
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

export type TooltipProps = {
  content: ReactNode;
  /** A single focusable element, usually a button. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  side?: 'top' | 'bottom';
  /** Which edge of the trigger the tooltip lines up with, to stay inside a container. */
  align?: 'start' | 'center' | 'end';
  /**
   * Link the text to the trigger with aria-describedby. Turn off when the tooltip only
   * repeats the trigger's accessible name (icon buttons).
   */
  describe?: boolean;
  className?: string;
};

const DELAY_MS = 400;

/**
 * Short explanation on hover or keyboard focus, after a short delay. It stays while the
 * pointer moves onto it and Escape hides it (WCAG 1.4.13). Never the only way to reach
 * information needed to act.
 */
export function Tooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  describe = true,
  className,
}: TooltipProps) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(true), delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setShown(false);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!shown) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Hide the tooltip without closing the dialog or menu around it.
        event.stopPropagation();
        clearTimeout(timer.current);
        setShown(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shown]);

  const trigger =
    describe && shown && isValidElement(children)
      ? cloneElement(children, { 'aria-describedby': id })
      : children;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only tracks hover and focus of its trigger
    <span
      className="relative inline-flex"
      onPointerEnter={() => show(DELAY_MS)}
      onPointerLeave={hide}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) show(0);
      }}
      onBlur={hide}
      onPointerDown={hide}
    >
      {trigger}
      {/* Only in the page while shown: hidden, it would still widen scrollable areas. */}
      {shown && (
        <span
          id={id}
          role="tooltip"
          className={clsx(
            'absolute z-50 w-max max-w-72 rounded-sm bg-surface-inverse px-3 py-2 text-label-sm text-on-surface-inverse shadow-2',
            'transition-[opacity,scale] duration-150 ease-standard starting:scale-95 starting:opacity-0 motion-reduce:transition-none',
            side === 'top' ? 'bottom-full mb-2 origin-bottom' : 'top-full mt-2 origin-top',
            align === 'center' && 'left-1/2 -translate-x-1/2',
            align === 'start' && 'left-0',
            align === 'end' && 'right-0',
            className,
          )}
        >
          {content}
        </span>
      )}
    </span>
  );
}
