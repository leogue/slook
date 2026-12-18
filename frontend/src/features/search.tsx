import { useParams } from '@tanstack/react-router';
import { Clock, Search, User, Xmark } from 'iconoir-react';
import {
  type ComponentType,
  Fragment,
  type ReactNode,
  type SVGProps,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { ChannelsIcon, Chip } from '#ui';
import type { Channel } from '../app/api';
import { isDirect } from '../app/convert';
import { useSpace } from '../app/space';
import { createStore } from '../app/store';
import { useGo, type ViewSearch } from './navigation';

/** The search box, open with what it starts from, or closed. */
const box = createStore<ViewSearch | null>(null);
export const openSearch = (start: ViewSearch = {}) => box.set(start);

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** Accents and case aside: « Réunion » is found by « reunion ». */
export const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

const RECENT_KEY = 'slook.search.recent';
function recentSearches(workspace: string): ViewSearch[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}');
    const mine = (all as Record<string, unknown>)?.[workspace];
    return Array.isArray(mine)
      ? (mine as ViewSearch[]).filter((s) => typeof s?.q === 'string')
      : [];
  } catch {
    return [];
  }
}
function remember(workspace: string, search: ViewSearch) {
  try {
    const all = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}') as Record<string, unknown>;
    const same = (other: ViewSearch) =>
      other.q === search.q && other.in === search.in && other.from === search.from;
    const next = [search, ...recentSearches(workspace).filter((other) => !same(other))];
    localStorage.setItem(RECENT_KEY, JSON.stringify({ ...all, [workspace]: next.slice(0, 5) }));
  } catch {
    // A convenience only.
  }
}

/** Words of a search, as shown in a result: matches stand out. */
/** Whether a word of the text answers a searched word, as the server does: the start of a
 *  word, or the same word with an ending (« maquettes » for « maquette » and back). */
function answers(word: string, terms: string[]) {
  const folded = fold(word);
  return terms.some((term) =>
    term.length < 3
      ? folded === term
      : folded.startsWith(term) || (folded.length >= 3 && term.startsWith(folded)),
  );
}

export function Highlighted({ text, words }: { text: string; words?: string }) {
  const terms = fold(words ?? '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (!terms.length) return <>{text}</>;
  // Odd parts are words, even parts what lies between them.
  const parts = text.split(/([\p{L}\p{N}]+)/u);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 && answers(part, terms) ? (
          <mark
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move.
            key={index}
            className="rounded-xs bg-tertiary-container px-0.5 text-on-tertiary-container"
          >
            {part}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts never move.
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** In the top bar: looks like a field, opens the search box. ⌘K opens it from anywhere. */
export function SearchTrigger({ current }: { current?: ViewSearch }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch(current ?? {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current]);
  const open = box.use() !== null;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-keyshortcuts="Meta+K Control+K"
      onClick={() => openSearch(current ?? {})}
      className="state-layer focus-ring flex h-8 w-full max-w-md min-w-0 items-center gap-2 rounded-pill bg-surface-container-high pr-2 pl-3 text-left text-body text-ink-muted"
    >
      <Search className="icon size-4 shrink-0" aria-hidden="true" />
      <span className={current?.q ? 'min-w-0 flex-1 truncate text-ink' : 'min-w-0 flex-1 truncate'}>
        {current?.q || 'Rechercher'}
      </span>
      <kbd className="rounded-xs px-1.5 font-sans text-label-sm inset-ring inset-ring-outline-soft">
        ⌘K
      </kbd>
    </button>
  );
}

type Option = { key: string; icon: Icon; label: ReactNode; hint?: string; run: () => void };

/** Search box over the top bar, in the manner of Slack: filters as tokens, then suggestions. */
export function SearchPalette() {
  const start = box.use();
  if (!start) return null;
  return <Palette start={start} onClose={() => box.set(null)} />;
}

function Palette({ start, onClose }: { start: ViewSearch; onClose: () => void }) {
  const { channels = [], people, me, labelOf, session } = useSpace();
  const { channel: openId } = useParams({ strict: false });
  const go = useGo();
  const [q, setQ] = useState(start.q ?? '');
  const [inId, setIn] = useState(start.in);
  const [fromId, setFrom] = useState(start.from);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const workspace = session.space.workspace;

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const open = channels.find((channel) => channel.id === openId);
  const scope = channels.find((channel) => channel.id === inId);
  const author = people.find((person) => person.id === fromId);
  const where = (channel: Channel) => (isDirect(channel) ? labelOf(channel) : channel.title);
  const text = q.trim().slice(0, 256);

  function submit(search: ViewSearch) {
    const words = search.q?.trim().slice(0, 256);
    if (!words) return;
    const next = { q: words, in: search.in, from: search.from };
    remember(workspace, next);
    onClose();
    void go.view('search', next);
  }

  const words = (
    <span className="font-semibold text-ink">
      {text}
      {scope && ` · dans ${isDirect(scope) ? '' : '#'}${where(scope)}`}
      {author && ` · de ${author.name}`}
    </span>
  );
  const options: Option[] = [];
  if (text) {
    options.push({
      key: 'all',
      icon: Search,
      label: <>Afficher les résultats pour : {words}</>,
      hint: 'Entrée',
      run: () => submit({ q: text, in: inId, from: fromId }),
    });
    if (open && inId !== open.id) {
      options.push({
        key: 'here',
        icon: ChannelsIcon,
        label: (
          <>
            Afficher les résultats {isDirect(open) ? 'dans cette conversation' : 'dans ce canal'}{' '}
            pour : <span className="font-semibold text-ink">{text}</span>
          </>
        ),
        run: () => submit({ q: text, in: open.id, from: fromId }),
      });
    }
    const wanted = fold(text);
    for (const channel of channels
      .filter((channel) => channel.joined && fold(where(channel)).includes(wanted))
      .slice(0, 4)) {
      options.push({
        key: `channel:${channel.id}`,
        icon: ChannelsIcon,
        label: isDirect(channel) ? where(channel) : `# ${channel.title}`,
        hint: 'Ouvrir',
        run: () => {
          onClose();
          void go.channel(channel.id);
        },
      });
    }
    for (const person of people
      .filter((person) => person.id !== fromId && fold(person.name).includes(wanted))
      .slice(0, 3)) {
      options.push({
        key: `person:${person.id}`,
        icon: User,
        label: <>Messages de {person.name}</>,
        hint: 'Filtrer',
        run: () => {
          setFrom(person.id);
          setQ('');
          setActive(0);
          input.current?.focus();
        },
      });
    }
  } else {
    for (const recent of recentSearches(workspace)) {
      const place = channels.find((channel) => channel.id === recent.in);
      const by = people.find((person) => person.id === recent.from);
      options.push({
        key: `recent:${recent.q}:${recent.in ?? ''}:${recent.from ?? ''}`,
        icon: Clock,
        label: (
          <>
            {recent.q}
            {(place || by) && (
              <span className="text-ink-muted">
                {place && ` · dans ${isDirect(place) ? '' : '#'}${where(place)}`}
                {by && ` · de ${by.name}`}
              </span>
            )}
          </>
        ),
        run: () => submit(recent),
      });
    }
  }
  const selected = Math.min(active, options.length - 1);

  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label="Fermer la recherche"
        className="fixed inset-0 z-40 cursor-default bg-scrim/40 transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Rechercher"
        aria-modal="true"
        className="fixed inset-x-2 top-1.5 z-50 mx-auto max-w-2xl overflow-hidden rounded-lg border border-outline-soft bg-surface-overlay shadow-3 transition-[opacity,translate] duration-200 ease-spring starting:-translate-y-2 starting:opacity-0 motion-reduce:transition-none"
      >
        <form
          className="flex min-h-14 items-center gap-2 px-4"
          onSubmit={(event) => {
            event.preventDefault();
            options[selected]?.run();
          }}
        >
          <Search className="icon size-5 shrink-0 text-ink-muted" aria-hidden="true" />
          {scope && (
            <Token
              label={`${isDirect(scope) ? '' : '# '}dans:${where(scope)}`}
              onRemove={() => setIn(undefined)}
            />
          )}
          {author && <Token label={`de:${author.name}`} onRemove={() => setFrom(undefined)} />}
          <input
            ref={input}
            role="combobox"
            aria-label="Rechercher dans les messages"
            aria-expanded={options.length > 0}
            aria-controls={list}
            aria-activedescendant={options[selected] ? `${list}-${selected}` : undefined}
            aria-autocomplete="list"
            maxLength={256}
            placeholder={scope || author ? 'Des mots à chercher' : 'Rechercher'}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setActive((selected + step + options.length) % Math.max(1, options.length));
              } else if (event.key === 'Backspace' && !q) {
                // Like a deleted word: the last filter goes first.
                if (author) setFrom(undefined);
                else if (scope) setIn(undefined);
              }
            }}
            className="h-14 min-w-24 flex-1 bg-transparent text-body-lg text-ink outline-none placeholder:text-ink-muted"
          />
          {(q || scope || author) && (
            <button
              type="button"
              className="state-layer focus-ring shrink-0 rounded-sm px-2 py-1 text-label text-ink-muted"
              onClick={() => {
                setQ('');
                setIn(undefined);
                setFrom(undefined);
                input.current?.focus();
              }}
            >
              Effacer
            </button>
          )}
        </form>
        <div className="flex flex-wrap gap-2 border-b border-outline-soft px-4 pb-3">
          {open && (
            <Chip
              pressed={inId === open.id}
              onClick={() => setIn(inId === open.id ? undefined : open.id)}
            >
              {isDirect(open) ? 'Dans cette conversation' : 'Dans ce canal'}
            </Chip>
          )}
          {me && (
            <Chip
              pressed={fromId === me.id}
              onClick={() => setFrom(fromId === me.id ? undefined : me.id)}
            >
              De moi
            </Chip>
          )}
        </div>
        {options.length > 0 ? (
          <div
            id={list}
            role="listbox"
            aria-label="Suggestions"
            className="max-h-[50dvh] overflow-y-auto py-2"
          >
            {!text && (
              <div role="presentation" className="px-4 pt-1 pb-2 text-label-sm text-ink-muted">
                Recherches récentes
              </div>
            )}
            {options.map((option, index) => (
              <div
                key={option.key}
                id={`${list}-${index}`}
                role="option"
                aria-selected={index === selected}
                tabIndex={-1}
                onMouseMove={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={option.run}
                onKeyDown={() => {}}
                className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-body text-ink ${index === selected ? 'bg-ink/8' : ''}`}
              >
                <option.icon className="icon size-5 shrink-0 text-ink-muted" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.hint && index === selected && (
                  <kbd className="rounded-xs px-1.5 font-sans text-label-sm text-ink-muted inset-ring inset-ring-outline-soft">
                    {option.hint}
                  </kbd>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="px-4 py-6 text-center text-body text-ink-muted">
            {scope || author
              ? 'Saisissez les mots à chercher avec ces filtres.'
              : 'Cherchez des mots dans les messages, les fichiers texte et les PDF.'}
          </p>
        )}
        <footer className="flex items-center gap-4 border-t border-outline-soft px-4 py-2 text-label-sm text-ink-muted">
          <span>
            <Key>↑</Key> <Key>↓</Key> Sélectionner
          </span>
          <span>
            <Key>Entrée</Key> Valider
          </span>
          <span>
            <Key>Échap</Key> Fermer
          </span>
        </footer>
      </div>
    </>
  );
}

function Key({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-xs px-1 font-sans inset-ring inset-ring-outline-soft">{children}</kbd>
  );
}

function Token({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex h-8 max-w-56 shrink-0 items-center gap-1 rounded-sm bg-primary-container pr-1 pl-2.5 text-label text-on-primary-container">
      <span className="truncate">{label}</span>
      <button
        type="button"
        aria-label={`Retirer le filtre ${label}`}
        onClick={onRemove}
        className="state-layer focus-ring grid size-6 place-items-center rounded-xs"
      >
        <Xmark className="icon size-4" aria-hidden="true" />
      </button>
    </span>
  );
}
