import { Xmark } from 'iconoir-react';
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { IconButton, PanelResizer } from '#ui';

const MIN = 320;
const DEFAULT = 416;
const KEY = 'slook.layout.side-width';
/** Sidebar width plus the room always kept for the conversation. */
const KEEP_FOR_MAIN = 288 + 360;

function savedWidth(): number {
  try {
    const value = Number(localStorage.getItem(KEY));
    return Number.isFinite(value) && value >= MIN ? value : DEFAULT;
  } catch {
    return DEFAULT;
  }
}
const widest = () => Math.max(MIN, Math.min(720, innerWidth - KEEP_FOR_MAIN));

/** Panel on the right of the conversation; it covers it on a small screen. */
export function SidePanel({
  title,
  subtitle,
  label = title,
  closeLabel,
  onClose,
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  label?: string;
  closeLabel: string;
  /** Buttons for the panel's content, just before the close button. */
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(savedWidth);
  const [max, setMax] = useState(widest);
  useEffect(() => {
    const onResize = () => setMax(widest());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <aside
      aria-label={label}
      style={{ '--side-width': `${Math.min(width, max)}px` } as CSSProperties}
      className="absolute inset-0 z-30 flex flex-col bg-surface transition-[opacity,translate] duration-280 ease-spring starting:translate-x-8 starting:opacity-0 motion-reduce:transition-none lg:relative lg:w-(--side-width) lg:shrink-0 lg:border-l lg:border-outline-soft"
    >
      <PanelResizer
        label="Redimensionner le panneau"
        className="hidden lg:block"
        value={Math.min(width, max)}
        min={MIN}
        max={max}
        defaultValue={DEFAULT}
        onChange={(next) => {
          setWidth(next);
          try {
            localStorage.setItem(KEY, String(next));
          } catch {
            // A preference only.
          }
        }}
      />
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-6">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-title">{title}</h2>
          {subtitle && <p className="truncate text-label-sm text-ink-muted">{subtitle}</p>}
        </div>
        {actions}
        <IconButton label={closeLabel} onClick={onClose}>
          <Xmark className="icon" aria-hidden="true" />
        </IconButton>
      </header>
      {children}
    </aside>
  );
}
