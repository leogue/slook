import { clsx } from 'clsx';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';

export type PanelResizerProps = {
  /** Current width of the panel on the right of the handle, in pixels. */
  value: number;
  min: number;
  max: number;
  onChange: (width: number) => void;
  /** Width restored on double click. */
  defaultValue: number;
  /** Accessible name, e.g. « Redimensionner le fil ». */
  label: string;
  className?: string;
};

const STEP = 16;

/**
 * Vertical handle on the left edge of a side panel: drag it, or focus it and use the arrow
 * keys, Home and End (WAI-ARIA window splitter). A line shows on hover, focus and drag;
 * double click restores the default width.
 */
export function PanelResizer({
  value,
  min,
  max,
  onChange,
  defaultValue,
  label,
  className,
}: PanelResizerProps) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const clamp = (width: number) => Math.round(Math.min(Math.max(width, min), max));

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width: value };
    setDragging(true);
    // While dragging, the whole page shows the resize cursor and selects no text.
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    // The panel is on the right: moving the handle left makes it wider.
    onChange(clamp(start.current.width - (event.clientX - start.current.x)));
  }

  function stop() {
    start.current = null;
    setDragging(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = {
      ArrowLeft: value + STEP,
      ArrowRight: value - STEP,
      Home: max,
      End: min,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      onChange(clamp(next));
    }
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter, not a static rule
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={() => onChange(clamp(defaultValue))}
      onKeyDown={onKeyDown}
      className={clsx(
        'group/resizer absolute inset-y-0 left-0 z-40 w-3 -translate-x-1/2 cursor-col-resize touch-none outline-none',
        // The visible line: hidden at rest, it appears after a short hover, on focus and while dragging.
        'after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:bg-primary after:opacity-0 after:transition-opacity after:duration-150',
        'hover:after:opacity-100 hover:after:delay-150 focus-visible:after:opacity-100 data-dragging:after:opacity-100 data-dragging:after:delay-0',
        className,
      )}
    />
  );
}
