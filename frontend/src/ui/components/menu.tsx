import { clsx } from 'clsx';
import {
  type ComponentType,
  type KeyboardEvent,
  type Ref,
  type SVGProps,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { floatingItem, floatingPanel, floatingSeparator } from '../internal/floating';

export type MenuItem =
  | {
      label: string;
      icon?: ComponentType<SVGProps<SVGSVGElement>>;
      onSelect: () => void;
      danger?: boolean;
      disabled?: boolean;
      /** One key that selects the item while the menu is open, shown on the right. */
      shortcut?: string;
      /** A second line under the label. */
      description?: string;
      /** Makes the item one choice of an exclusive set (menuitemradio) with a check mark. */
      checked?: boolean;
    }
  | 'separator';

export type MenuAnchor = HTMLElement | { x: number; y: number };

export type MenuHandle = {
  /** Under a button (`start` or `end` aligned) or at the pointer (context menu). */
  open: (anchor: MenuAnchor, align?: 'start' | 'end') => void;
  close: () => void;
};

export type MenuProps = {
  label: string;
  items: MenuItem[];
  ref?: Ref<MenuHandle>;
  /** Called whenever the menu closes, by selection or dismissal. */
  onClose?: () => void;
  /** Visible heading above the items, e.g. « Vous notifier à propos de… ». */
  title?: string;
};

type Request = { x: number; y: number; above: number; alignedEnd: boolean };
type Placement = { left: number; top: number; origin: string };

const MARGIN = 8;

/**
 * Floating menu: stays in the viewport; arrows, Home, End, item shortcuts, Escape; closes on
 * outside click. Rendered in a portal (the body, or the open dialog it comes from), so a
 * transformed or scrolling ancestor cannot move or clip it.
 */
export function Menu({ label, items, ref, onClose, title }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const close = useCallback(() => {
    onCloseRef.current?.();
    setRequest(null);
    setPlacement(null);
    returnFocus.current?.focus();
    returnFocus.current = null;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      open(anchor, align = 'end') {
        returnFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        // Inside a modal dialog, the menu must stay in its top layer.
        setHost(
          (anchor instanceof HTMLElement ? anchor.closest<HTMLElement>('dialog[open]') : null) ??
            document.body,
        );
        if (anchor instanceof HTMLElement) {
          const rect = anchor.getBoundingClientRect();
          setRequest({
            x: align === 'end' ? rect.right : rect.left,
            y: rect.bottom + 4,
            above: rect.top - 4,
            alignedEnd: align === 'end',
          });
        } else {
          setRequest({ x: anchor.x, y: anchor.y, above: anchor.y, alignedEnd: false });
        }
        setPlacement(null);
      },
      close,
    }),
    [close],
  );

  // Measure once rendered, then keep the menu inside the viewport.
  useLayoutEffect(() => {
    if (!request || placement || !menu.current) return;
    const { width, height } = menu.current.getBoundingClientRect();
    const toTheLeft = request.alignedEnd || request.x + width > innerWidth - MARGIN;
    const left = toTheLeft ? request.x - width : request.x;
    const below = request.y + height <= innerHeight - MARGIN;
    setPlacement({
      left: Math.max(MARGIN, left),
      top: below ? request.y : Math.max(MARGIN, request.above - height),
      origin: `${below ? 'top' : 'bottom'} ${left < request.x ? 'right' : 'left'}`,
    });
  }, [request, placement]);

  useEffect(() => {
    // preventScroll: focusing must not scroll the page under the menu, which would close it.
    if (placement) enabledItems(menu.current)[0]?.focus({ preventScroll: true });
  }, [placement]);

  useEffect(() => {
    if (!request) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const onScroll = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [request, close]);

  if (!request || !host) return null;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const all = enabledItems(menu.current);
    const index = all.indexOf(document.activeElement as HTMLButtonElement);
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (move) {
      event.preventDefault();
      all[(index + move + all.length) % all.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      all[event.key === 'Home' ? 0 : all.length - 1]?.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close();
    } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const match = items.find(
        (item) =>
          item !== 'separator' &&
          !item.disabled &&
          item.shortcut?.toLowerCase() === event.key.toLowerCase(),
      );
      if (match && match !== 'separator') {
        event.preventDefault();
        close();
        match.onSelect();
      }
    }
  }

  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      style={{
        left: placement?.left ?? request.x,
        top: placement?.top ?? request.y,
        transformOrigin: placement?.origin,
        visibility: placement ? 'visible' : 'hidden',
      }}
      className={clsx(
        floatingPanel,
        'min-w-64',
        items.some((item) => item !== 'separator' && item.description) && 'max-w-96',
      )}
    >
      {title && (
        <p aria-hidden="true" className="px-3 pt-1 pb-2 text-label-sm text-ink-muted">
          {title}
        </p>
      )}
      {items.map((item, index) =>
        item === 'separator' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: separators have no identity
          <hr key={index} className={floatingSeparator} />
        ) : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked is only set with role menuitemradio
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: labels may repeat, order is stable
            key={index}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            aria-keyshortcuts={item.shortcut}
            disabled={item.disabled}
            // The pointer moves the focus, so a single row is ever highlighted.
            onPointerMove={(event) => event.currentTarget.focus()}
            onClick={() => {
              close();
              item.onSelect();
            }}
            className={clsx(
              floatingItem,
              'outline-none focus:bg-ink/8 disabled:cursor-not-allowed disabled:opacity-38',
              item.danger ? 'text-danger' : 'text-ink',
            )}
          >
            {item.icon && (
              <item.icon
                className={clsx(
                  'icon self-start mt-2.5',
                  item.danger ? 'text-danger' : item.checked ? 'text-primary' : 'text-ink-muted',
                  !item.description && 'mt-0 self-center',
                )}
                aria-hidden="true"
              />
            )}
            {item.description ? (
              <span className="grid min-w-0 flex-1 py-2">
                <span className={clsx('truncate', item.checked && 'font-semibold text-primary')}>
                  {item.label}
                </span>
                <span className="text-body text-ink-muted">{item.description}</span>
              </span>
            ) : (
              <span
                className={clsx(
                  'min-w-0 flex-1 truncate',
                  item.checked && 'font-semibold text-primary',
                )}
              >
                {item.label}
              </span>
            )}
            {item.checked && (
              <svg className="icon text-primary" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            )}
            {item.shortcut && (
              <span aria-hidden="true" className="text-label-sm text-ink-muted">
                {item.shortcut}
              </span>
            )}
          </button>
        ),
      )}
    </div>,
    host,
  );
}

function enabledItems(menu: HTMLElement | null): HTMLButtonElement[] {
  return [
    ...(menu?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? []),
  ];
}
