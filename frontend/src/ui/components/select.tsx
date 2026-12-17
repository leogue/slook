import { clsx } from 'clsx';
import {
  type ComponentType,
  type KeyboardEvent,
  type SVGProps,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  floatingItem,
  floatingPanel,
  type Placement,
  placeBelow,
  useDismiss,
} from '../internal/floating';

export type SelectOption = {
  value: string;
  label: string;
  /** Second line, in muted text. */
  description?: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  disabled?: boolean;
};

export type SelectProps = {
  label: string;
  help?: string;
  /** Small pill inside a row; the label is kept for screen readers only. */
  compact?: boolean;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  /** Submits the value with a form through a hidden input. */
  name?: string;
  disabled?: boolean;
  className?: string;
};

const TYPEAHEAD_RESET_MS = 600;

/**
 * Select-only combobox (WAI-ARIA APG): focus stays on the field, the highlighted option is
 * announced through aria-activedescendant. Keyboard: arrows, Home, End, Page keys, Enter,
 * Space, Escape, Alt+arrows and type-ahead.
 */
export function Select({
  label,
  help,
  compact = false,
  options,
  value: controlled,
  defaultValue,
  onValueChange,
  placeholder = 'Choisir',
  name,
  disabled = false,
  className,
}: SelectProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const listbox = useRef<HTMLDivElement>(null);
  const [uncontrolled, setUncontrolled] = useState(defaultValue);
  const value = controlled ?? uncontrolled;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const typed = useRef({ text: '', at: 0 });

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];
  const enabled = useMemo(
    () => options.flatMap((option, index) => (option.disabled ? [] : [index])),
    [options],
  );

  const close = useCallback(() => {
    setOpen(false);
    setPlacement(null);
  }, []);
  const inside = useMemo(() => [trigger, listbox], []);
  useDismiss(open, inside, close);

  function show(index = selectedIndex >= 0 ? selectedIndex : (enabled[0] ?? -1)) {
    if (disabled) return;
    setActive(index);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    if (controlled === undefined) setUncontrolled(option.value);
    if (option.value !== value) onValueChange?.(option.value);
    close();
  }

  // Measure the rendered panel, then place it under (or above) the field.
  useLayoutEffect(() => {
    if (!open || placement || !trigger.current || !listbox.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const width = Math.max(anchor.width, listbox.current.scrollWidth);
    setPlacement({
      ...placeBelow(anchor, { width, height: listbox.current.scrollHeight }),
      width,
    });
  }, [open, placement]);

  useLayoutEffect(() => {
    if (!open || active < 0) return;
    listbox.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  function step(from: number, direction: 1 | -1, count = 1): number {
    const position = enabled.indexOf(from);
    if (position < 0) return direction > 0 ? (enabled[0] ?? -1) : (enabled.at(-1) ?? -1);
    const next = Math.min(Math.max(position + direction * count, 0), enabled.length - 1);
    return enabled[next] ?? from;
  }

  function typeahead(key: string): number | undefined {
    const now = Date.now();
    const text = (now - typed.current.at > TYPEAHEAD_RESET_MS ? '' : typed.current.text) + key;
    typed.current = { text: text.toLocaleLowerCase(), at: now };
    const start = open ? active : selectedIndex;
    const ordered = [...enabled.filter((i) => i > start), ...enabled.filter((i) => i <= start)];
    // A repeated single letter cycles through the options starting with it.
    const query = [...typed.current.text].every((c) => c === typed.current.text[0])
      ? typed.current.text[0]
      : typed.current.text;
    return ordered.find((i) => options[i]?.label.toLocaleLowerCase().startsWith(query ?? ''));
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key, altKey } = event;
    if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey) {
      const match = typeahead(key);
      if (match !== undefined) open ? setActive(match) : show(match);
      return;
    }
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        show();
      } else if (key === 'Home' || key === 'End') {
        event.preventDefault();
        show(key === 'Home' ? enabled[0] : enabled.at(-1));
      }
      return;
    }
    const moves: Record<string, () => number> = {
      ArrowDown: () => step(active, 1),
      ArrowUp: () => step(active, -1),
      PageDown: () => step(active, 1, 10),
      PageUp: () => step(active, -1, 10),
      Home: () => enabled[0] ?? -1,
      End: () => enabled.at(-1) ?? -1,
    };
    if (altKey && key === 'ArrowUp') {
      event.preventDefault();
      choose(active);
    } else if (moves[key]) {
      event.preventDefault();
      setActive(moves[key]());
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      choose(active);
    } else if (key === 'Escape') {
      event.preventDefault();
      close();
    } else if (key === 'Tab') {
      close();
    }
  }

  const SelectedIcon = selected?.icon;

  return (
    <div className={clsx('grid min-w-0 content-start gap-2', className)}>
      <span id={`${id}-label`} className={compact ? 'sr-only' : 'text-label text-ink'}>
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-labelledby={`${id}-label`}
        aria-describedby={help ? `${id}-help` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-activedescendant={open && active >= 0 ? `${id}-option-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
        className={clsx(
          'group relative flex w-full cursor-pointer items-center gap-3 text-left text-ink outline-none transition-[box-shadow,background-color] duration-150 ease-standard focus-visible:inset-ring-2 focus-visible:inset-ring-focus disabled:cursor-not-allowed disabled:opacity-38 motion-reduce:transition-none',
          compact
            ? 'h-9 rounded-pill bg-surface-container pr-9 pl-4 text-label hover:bg-surface-container-high'
            : [
                'h-12 rounded-md pr-12 pl-4 text-body',
                open
                  ? 'inset-ring-2 inset-ring-focus'
                  : 'inset-ring inset-ring-outline-soft hover:inset-ring-outline',
              ],
        )}
      >
        {SelectedIcon && <SelectedIcon className="icon text-ink-muted" aria-hidden="true" />}
        <span className={clsx('min-w-0 flex-1 truncate', !selected && 'text-ink-muted')}>
          {selected?.label ?? placeholder}
        </span>
        <svg
          className={clsx(
            'icon pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-muted transition-[rotate] duration-280 ease-spring motion-reduce:transition-none',
            compact ? 'right-3 size-4' : 'right-4',
            open && 'rotate-180',
          )}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
      {help && (
        <span id={`${id}-help`} className="text-label-sm text-ink-muted">
          {help}
        </span>
      )}
      {open && (
        <div
          ref={listbox}
          id={`${id}-listbox`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          tabIndex={-1}
          // Keep focus on the field while clicking an option.
          onMouseDown={(event) => event.preventDefault()}
          style={{
            left: placement?.left ?? 0,
            top: placement?.top ?? 0,
            minWidth: placement?.width,
            maxHeight: placement?.maxHeight,
            transformOrigin: placement?.origin,
            visibility: placement ? 'visible' : 'hidden',
          }}
          className={floatingPanel}
        >
          {options.map((option, index) => {
            const Icon = option.icon;
            const isSelected = index === selectedIndex;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox owns the keyboard (aria-activedescendant)
              // biome-ignore lint/a11y/useFocusableInteractive: options are never focused in this pattern
              <div
                key={option.value}
                id={`${id}-option-${index}`}
                data-index={index}
                role="option"
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                data-active={index === active}
                onPointerMove={() => !option.disabled && setActive(index)}
                onClick={() => choose(index)}
                className={clsx(floatingItem, option.description && 'py-2')}
              >
                {Icon && <Icon className="icon text-ink-muted" aria-hidden="true" />}
                <span className="grid min-w-0 flex-1">
                  <span className={clsx('truncate', isSelected && 'font-semibold')}>
                    {option.label}
                  </span>
                  {option.description && (
                    <span className="truncate text-body text-ink-muted">{option.description}</span>
                  )}
                </span>
                <svg
                  className={clsx('icon text-primary', !isSelected && 'invisible')}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
