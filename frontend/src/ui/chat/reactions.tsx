import { clsx } from 'clsx';
import { EmojiAddIcon } from '../internal/emoji-add-icon';
import type { ChatReaction } from './types';

export type ReactionsProps = {
  reactions: ChatReaction[];
  onToggle: (emoji: string) => void;
  /** Opens the emoji picker anchored on the clicked button. */
  onAdd?: (anchor: HTMLElement) => void;
  /** Names behind a reaction, once known. */
  peopleOf?: (emoji: string) => string | undefined;
  /** The pointer or the focus reached a reaction: time to load its names. */
  onPeek?: (emoji: string) => void;
};

function describe({ emoji, count, mine }: ChatReaction): string {
  const people = count === 1 ? '1 personne' : `${count} personnes`;
  if (mine) return `${emoji}, ${people} dont vous. Retirer votre réaction`;
  return `${emoji}, ${people}. Réagir avec ${emoji}`;
}

/** Reactions under a bubble: yours are tinted and pressed; a new one pops in. */
export function Reactions({ reactions, onToggle, onAdd, peopleOf, onPeek }: ReactionsProps) {
  const visible = reactions.filter((reaction) => reaction.count > 0);
  if (visible.length === 0) return null;

  return (
    <ul aria-label="Réactions" className="flex flex-wrap items-center gap-1">
      {visible.map((reaction) => (
        <li key={reaction.emoji}>
          <button
            type="button"
            aria-pressed={reaction.mine}
            aria-label={describe(reaction)}
            title={peopleOf?.(reaction.emoji)}
            onPointerEnter={() => onPeek?.(reaction.emoji)}
            onFocus={() => onPeek?.(reaction.emoji)}
            onClick={() => onToggle(reaction.emoji)}
            className={clsx(
              'state-layer motion-shape focus-ring inline-flex h-7 items-center gap-1 rounded-pill px-2 text-label-sm',
              'transition-[scale,opacity] duration-280 ease-spring starting:scale-50 starting:opacity-0 motion-reduce:transition-none',
              reaction.mine
                ? 'bg-primary-container text-on-primary-container inset-ring inset-ring-primary'
                : 'bg-surface-container text-ink',
            )}
          >
            {/* The key restarts the bump each time the state changes. */}
            <span
              key={reaction.mine ? 'mine' : 'other'}
              aria-hidden="true"
              className={clsx('text-body', reaction.mine && 'animate-pop')}
            >
              {reaction.emoji}
            </span>
            <span key={reaction.count} aria-hidden="true" className="animate-pop tabular-nums">
              {reaction.count}
            </span>
          </button>
        </li>
      ))}
      {onAdd && (
        <li>
          <button
            type="button"
            aria-label="Ajouter une réaction"
            onClick={(event) => onAdd(event.currentTarget)}
            className="state-layer motion-shape focus-ring inline-flex h-7 w-9 items-center justify-center rounded-pill text-ink-muted inset-ring inset-ring-outline-soft [&_.icon]:size-4"
          >
            <EmojiAddIcon />
          </button>
        </li>
      )}
    </ul>
  );
}
