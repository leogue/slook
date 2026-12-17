import { clsx } from 'clsx';
import {
  Airplane,
  Clock,
  Emoji as EmojiIcon,
  Heart,
  Leaf,
  LightBulb,
  PizzaSlice,
  SoccerBall,
} from 'iconoir-react';
import {
  type ComponentType,
  type KeyboardEvent,
  type SVGProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SearchField } from '../components/search-field';
import { type Placement, placeBelow, useDismiss } from '../internal/floating';
import {
  type Emoji,
  type EmojiCategory,
  frequentEmojis,
  loadEmojis,
  recordUse,
  savedTone,
  saveTone,
  searchEmojis,
  withTone,
} from './emoji-data';

function FlagIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

const TABS: { id: string; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: 'frequent', label: 'Fréquemment utilisés', icon: Clock },
  { id: 'smileys', label: 'Smileys et personnes', icon: EmojiIcon },
  { id: 'nature', label: 'Animaux et nature', icon: Leaf },
  { id: 'food', label: 'Nourriture et boissons', icon: PizzaSlice },
  { id: 'travel', label: 'Voyages et lieux', icon: Airplane },
  { id: 'activities', label: 'Activités', icon: SoccerBall },
  { id: 'objects', label: 'Objets', icon: LightBulb },
  { id: 'symbols', label: 'Symboles', icon: Heart },
  { id: 'flags', label: 'Drapeaux', icon: FlagIcon },
];

const TONES = [
  'Couleur par défaut',
  'Peau claire',
  'Peau moyennement claire',
  'Peau légèrement mate',
  'Peau mate',
  'Peau foncée',
];

const MAX_RESULTS = 180;

export type EmojiPickerProps = {
  /** Element the picker opens from; `null` keeps it closed. */
  anchor: HTMLElement | null;
  onPick: (emoji: string) => void;
  onClose: () => void;
};

/**
 * Full emoji picker: category shortcuts, French search on names and keywords, frequently
 * used first, skin tone, preview of the emoji under the pointer or the keyboard focus.
 */
export function EmojiPicker({ anchor, onPick, onClose }: EmojiPickerProps) {
  const panel = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [categories, setCategories] = useState<EmojiCategory[] | null>(null);
  const [query, setQuery] = useState('');
  const [tone, setTone] = useState(savedTone);
  const [choosingTone, setChoosingTone] = useState(false);
  const [preview, setPreview] = useState<Emoji | null>(null);
  const [active, setActive] = useState('frequent');
  const [placement, setPlacement] = useState<Placement | null>(null);
  const inside = useMemo(() => [panel], []);
  const open = anchor !== null;

  const close = useCallback(() => {
    setPlacement(null);
    onClose();
    anchor?.focus();
  }, [anchor, onClose]);
  useDismiss(open, inside, close);

  useEffect(() => {
    if (open) void loadEmojis().then(setCategories);
  }, [open]);

  // Each opening starts fresh, placed against its anchor, with the search focused.
  useLayoutEffect(() => {
    if (!anchor || !panel.current) return;
    setQuery('');
    setPreview(null);
    setActive('frequent');
    setChoosingTone(false);
    const rect = anchor.getBoundingClientRect();
    setPlacement(
      placeBelow(rect, panel.current.getBoundingClientRect(), {
        align: rect.left > innerWidth / 2 ? 'end' : 'start',
      }),
    );
    search.current?.focus();
  }, [anchor]);

  const all = useMemo(() => categories?.flatMap((category) => category.emojis) ?? [], [categories]);
  const byEmoji = useMemo(() => new Map(all.map((emoji) => [emoji.emoji, emoji])), [all]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: frequent emojis are re-read on each opening
  const sections = useMemo(() => {
    if (query.trim()) {
      return [{ id: 'results', label: 'Résultats', emojis: searchEmojis(all, query, MAX_RESULTS) }];
    }
    if (!categories) return [];
    const frequent = frequentEmojis().flatMap((emoji) => byEmoji.get(emoji) ?? []);
    return [{ id: 'frequent', label: 'Fréquemment utilisés', emojis: frequent }, ...categories];
  }, [query, all, categories, byEmoji, anchor]);

  if (!anchor) return null;

  function pick(emoji: Emoji) {
    recordUse(emoji.emoji);
    onPick(withTone(emoji, tone));
    close();
  }

  function jump(id: string) {
    setQuery('');
    setActive(id);
    requestAnimationFrame(() => {
      const section = scroller.current?.querySelector<HTMLElement>(`[data-section="${id}"]`);
      if (scroller.current && section) scroller.current.scrollTop = section.offsetTop;
    });
  }

  function onScroll() {
    const element = scroller.current;
    if (!element || query) return;
    let current = 'frequent';
    for (const section of element.querySelectorAll<HTMLElement>('[data-section]')) {
      if (section.offsetTop <= element.scrollTop + 8) current = section.dataset.section ?? current;
    }
    setActive(current);
  }

  function buttons(): HTMLButtonElement[] {
    return [...(scroller.current?.querySelectorAll<HTMLButtonElement>('button[data-emoji]') ?? [])];
  }

  // Arrows move in the grid by position, across category boundaries.
  function onGridKeyDown(event: KeyboardEvent<HTMLElement>) {
    const all = buttons();
    const current = document.activeElement as HTMLButtonElement;
    const index = all.indexOf(current);
    if (index < 0) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      all[index + (event.key === 'ArrowRight' ? 1 : -1)]?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const down = event.key === 'ArrowDown';
    const from = current.getBoundingClientRect();
    const rows = all
      .map((button) => ({ button, rect: button.getBoundingClientRect() }))
      .filter(({ rect }) => (down ? rect.top > from.top + 4 : rect.top < from.top - 4));
    if (rows.length === 0) {
      if (!down) search.current?.focus();
      return;
    }
    const rowTop = down
      ? Math.min(...rows.map(({ rect }) => rect.top))
      : Math.max(...rows.map(({ rect }) => rect.top));
    const target = rows
      .filter(({ rect }) => Math.abs(rect.top - rowTop) < 4)
      .sort((a, b) => Math.abs(a.rect.left - from.left) - Math.abs(b.rect.left - from.left))[0];
    target?.button.focus();
  }

  const hand = byEmoji.get('✋');
  const results = sections[0]?.id === 'results' ? sections[0].emojis : null;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Choisir une réaction"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        } else if ((event.target as HTMLElement).dataset.emoji !== undefined) {
          onGridKeyDown(event);
        }
      }}
      style={{
        left: placement?.left ?? 0,
        top: placement?.top ?? 0,
        maxHeight: placement?.maxHeight,
        transformOrigin: placement?.origin,
        visibility: placement ? 'visible' : 'hidden',
      }}
      className="fixed z-50 flex h-[27rem] w-[22.5rem] flex-col overflow-hidden rounded-lg bg-surface-overlay text-ink shadow-3 transition-[opacity,scale] duration-200 ease-spring starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
    >
      <div className="flex items-center justify-between border-b border-outline-soft px-2 pt-2">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            aria-current={!results && active === id ? 'true' : undefined}
            onClick={() => jump(id)}
            className={clsx(
              'focus-ring relative grid size-9 place-items-center rounded-sm transition-colors duration-150 hover:bg-ink/8 [&_svg]:size-[18px] [&_svg]:fill-none [&_svg]:stroke-current [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round] [&_svg]:[stroke-width:2]',
              'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-pill after:bg-primary after:transition-transform after:duration-280 after:ease-spring',
              !results && active === id
                ? 'text-primary after:scale-x-100'
                : 'text-ink-muted after:scale-x-0',
            )}
          >
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>

      <div className="p-3 pb-1">
        <SearchField
          ref={search}
          size="sm"
          label="Rechercher un emoji"
          placeholder="Rechercher parmi tous les emoji"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              buttons()[0]?.focus();
            } else if (event.key === 'Enter' && results?.[0]) {
              event.preventDefault();
              pick(results[0]);
            }
          }}
        />
      </div>

      <div
        ref={scroller}
        onScroll={onScroll}
        className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-2"
      >
        {!categories ? (
          <p className="grid h-full place-items-center text-label text-ink-muted">
            Chargement des emoji…
          </p>
        ) : results?.length === 0 ? (
          <p className="grid h-full place-items-center px-6 text-center text-body text-ink-muted">
            Aucun emoji ne correspond à « {query.trim()} ».
          </p>
        ) : (
          sections.map((section) => (
            <section key={section.id} data-section={section.id} aria-label={section.label}>
              <h3 className="sticky top-0 z-10 bg-surface-overlay px-1 pt-2 pb-1 text-label-sm text-ink-muted">
                {section.label}
              </h3>
              <div className="grid grid-cols-9">
                {section.emojis.map((emoji) => (
                  <button
                    key={emoji.emoji}
                    type="button"
                    data-emoji
                    aria-label={emoji.label}
                    onClick={() => pick(emoji)}
                    onPointerEnter={() => setPreview(emoji)}
                    onFocus={() => setPreview(emoji)}
                    className="grid aspect-square place-items-center rounded-sm text-title-lg outline-none transition-[scale,background-color] duration-150 ease-standard hover:scale-115 hover:bg-ink/8 focus-visible:bg-ink/8 focus-visible:inset-ring-2 focus-visible:inset-ring-focus active:scale-95 motion-reduce:transition-none"
                  >
                    {withTone(emoji, tone)}
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      <div className="flex h-14 shrink-0 items-center gap-3 border-t border-outline-soft px-3">
        {choosingTone && hand ? (
          <fieldset className="flex flex-1 items-center justify-between">
            <legend className="sr-only">Couleur de peau</legend>
            {TONES.map((name, index) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={tone === index}
                onClick={() => {
                  setTone(index);
                  saveTone(index);
                  setChoosingTone(false);
                }}
                className={clsx(
                  'state-layer focus-ring grid size-9 place-items-center rounded-sm text-title-lg',
                  tone === index && 'bg-ink/8 inset-ring-2 inset-ring-primary',
                )}
              >
                {withTone(hand, index)}
              </button>
            ))}
          </fieldset>
        ) : (
          <>
            <span aria-hidden="true" className="w-8 text-center text-headline leading-none">
              {preview ? withTone(preview, tone) : ''}
            </span>
            <span className="min-w-0 flex-1 truncate text-label text-ink-muted" aria-live="polite">
              {preview ? preview.label : 'Choisissez un emoji'}
            </span>
            {hand && (
              <button
                type="button"
                aria-label={`Couleur de peau : ${TONES[tone]}`}
                title="Couleur de peau"
                onClick={() => setChoosingTone(true)}
                className="state-layer focus-ring grid size-9 place-items-center rounded-sm text-title-lg"
              >
                {withTone(hand, tone)}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
