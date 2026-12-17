import { useEffect } from 'react';

/** Panel of a menu or a listbox: large radius, inset rows, shadow because it floats. */
export const floatingPanel =
  'fixed z-50 flex flex-col gap-0.5 overflow-y-auto rounded-lg bg-surface-overlay p-2 text-ink shadow-3 outline-none ' +
  'transition-[opacity,scale] duration-200 ease-spring starting:scale-95 starting:opacity-0 motion-reduce:transition-none';

/** One row of a floating panel; `data-active` marks the keyboard or pointer highlight. */
export const floatingItem =
  'flex min-h-11 w-full shrink-0 cursor-pointer items-center gap-3 rounded-md px-3 text-left text-body-lg ' +
  'transition-colors duration-150 ease-standard motion-reduce:transition-none ' +
  'data-[active=true]:bg-ink/8 active:bg-ink/12 aria-disabled:cursor-not-allowed aria-disabled:opacity-38 aria-disabled:active:bg-transparent';

export const floatingSeparator = 'mx-3 my-2 h-px shrink-0 border-0 bg-outline-soft';

const MARGIN = 8;

export type Placement = {
  left: number;
  top: number;
  width?: number;
  maxHeight: number;
  origin: string;
};

/**
 * Places a panel under (or, without room, above) an anchor rectangle, inside the viewport.
 * `align` picks which edge of the anchor the panel lines up with.
 */
export function placeBelow(
  anchor: { left: number; right: number; top: number; bottom: number },
  size: { width: number; height: number },
  { align = 'start', gap = 4 }: { align?: 'start' | 'end'; gap?: number } = {},
): Placement {
  const spaceBelow = innerHeight - anchor.bottom - gap - MARGIN;
  const spaceAbove = anchor.top - gap - MARGIN;
  const below = size.height <= spaceBelow || spaceBelow >= spaceAbove;
  const maxHeight = Math.max(120, below ? spaceBelow : spaceAbove);
  const height = Math.min(size.height, maxHeight);
  let left = align === 'end' ? anchor.right - size.width : anchor.left;
  left = Math.min(Math.max(MARGIN, left), innerWidth - size.width - MARGIN);
  return {
    left: Math.max(MARGIN, left),
    top: below ? anchor.bottom + gap : anchor.top - gap - height,
    maxHeight,
    origin: `${below ? 'top' : 'bottom'} ${align === 'end' ? 'right' : 'left'}`,
  };
}

/** Closes a floating panel on outside pointer down, resize and scroll outside of it. */
export function useDismiss(
  open: boolean,
  inside: Array<{ current: HTMLElement | null }>,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const contains = (target: EventTarget | null) =>
      target instanceof Node && inside.some((ref) => ref.current?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (!contains(event.target)) close();
    };
    const onScroll = (event: Event) => {
      if (!contains(event.target)) close();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, inside, close]);
}
