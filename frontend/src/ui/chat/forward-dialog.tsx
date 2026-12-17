import { clsx } from 'clsx';
import { Check, Hashtag, Link, Lock } from 'iconoir-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Alert } from '../components/alert';
import { Avatar } from '../components/avatar';
import { Button } from '../components/button';
import { Dialog } from '../components/dialog';
import { IconButton } from '../components/icon-button';
import { Tooltip } from '../components/tooltip';
import { floatingItem } from '../internal/floating';
import { useAutosize } from './composer';
import { normalize } from './emoji-data';
import { ForwardedQuote } from './message';
import type { ChatAuthor, ChatMessage } from './types';

export type ForwardDestination = {
  id: string;
  kind: 'public' | 'private' | 'direct';
  /** « #produit » or « Alice Martin ». */
  label: string;
  members?: ChatAuthor[];
};

export type ForwardDialogProps = {
  open: boolean;
  onClose: () => void;
  message: ChatMessage | null;
  author?: ChatAuthor;
  /** Where the message comes from; a private source triggers a warning. */
  source: { label: string; private: boolean };
  /** Conversations the user may post in, the source excluded. */
  destinations: ForwardDestination[];
  onForward: (destinationId: string, note: string) => void;
  onCopyLink: () => void;
};

/**
 * Forward a message: pick one conversation, write a note, check the quoted message.
 * The server never copies the text: it stores a reference, shown only to people who can
 * already read the source. A private source is therefore said out loud before sending.
 */
export function ForwardDialog({
  open,
  onClose,
  message,
  author,
  source,
  destinations,
  onForward,
  onCopyLink,
}: ForwardDialogProps) {
  const [destination, setDestination] = useState<ForwardDestination | null>(null);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const noteField = useAutosize(note);

  useEffect(() => {
    if (!open) return;
    setDestination(null);
    setNote('');
    setCopied(false);
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Transférer ce message"
      size="lg"
      closeLabel="Fermer"
    >
      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!destination || !note.trim()) return;
          onForward(destination.id, note.trim());
          onClose();
        }}
      >
        <DestinationField
          destinations={destinations}
          value={destination}
          onChange={setDestination}
        />

        {destination && source.private && (
          <Alert tone="warning">
            Ce message vient de {source.label}, une conversation privée. Sans accès à celle-ci, les
            membres de {destination.label} ne verront que votre message d’accompagnement.
          </Alert>
        )}

        <textarea
          ref={noteField}
          rows={2}
          aria-label="Message d’accompagnement"
          placeholder="Dites pourquoi vous le transférez"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          className="max-h-48 min-h-20 w-full resize-none rounded-md bg-transparent px-4 py-3 text-body-lg text-ink outline-none inset-ring inset-ring-outline-soft transition-shadow duration-150 placeholder:text-ink-muted hover:inset-ring-outline focus-visible:inset-ring-2 focus-visible:inset-ring-focus motion-reduce:transition-none"
        />

        {message?.text && (
          <ForwardedQuote
            clamp
            author={author}
            forward={{
              authorId: message.authorId,
              source: source.label,
              text: message.text,
              sentAt: message.sentAt,
            }}
          />
        )}

        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <Tooltip
            align="start"
            content={`Copie l’adresse de ce message pour la coller ailleurs. Seules les personnes qui ont accès à ${source.label} pourront l’ouvrir.`}
          >
            <Button
              variant="outlined"
              onClick={() => {
                onCopyLink();
                setCopied(true);
              }}
            >
              {copied ? (
                <Check className="icon" aria-hidden="true" />
              ) : (
                <Link className="icon" aria-hidden="true" />
              )}
              {copied ? 'Lien copié' : 'Copier le lien'}
            </Button>
          </Tooltip>
          <Button type="submit" disabled={!destination || !note.trim()}>
            Transférer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DestinationIcon({ destination }: { destination: ForwardDestination }) {
  const first = destination.members?.[0];
  if (destination.kind === 'direct' && first) {
    return (
      <span aria-hidden="true" className="flex">
        <Avatar
          label=""
          seed={(destination.members?.length ?? 0) > 1 ? destination.label : first.name}
          kind={first.kind}
          size="xs"
          src={(destination.members?.length ?? 0) > 1 ? undefined : first.avatar}
        >
          {(destination.members?.length ?? 0) > 1 ? destination.members?.length : first.initials}
        </Avatar>
      </span>
    );
  }
  const Icon = destination.kind === 'private' ? Lock : Hashtag;
  return <Icon className="icon size-[18px] text-ink-muted" aria-hidden="true" />;
}

/** Combobox with a filtered list (WAI-ARIA APG, list autocomplete); the choice becomes a chip. */
function DestinationField({
  destinations,
  value,
  onChange,
}: {
  destinations: ForwardDestination[];
  value: ForwardDestination | null;
  onChange: (destination: ForwardDestination | null) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [active, setActive] = useState(0);

  const text = normalize(query.trim().replace(/^#/, ''));
  const results = destinations.filter((destination) =>
    normalize(destination.label.replace(/^#/, '')).includes(text),
  );
  const listed = expanded && results.length > 0;

  function choose(destination: ForwardDestination | undefined) {
    if (!destination) return;
    onChange(destination);
    setQuery('');
    setExpanded(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setExpanded(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => Math.min(Math.max(current + step, 0), results.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (listed) choose(results[active]);
    } else if (event.key === 'Escape' && listed) {
      // Close the list first; a second Escape closes the dialog.
      event.preventDefault();
      setExpanded(false);
    }
  }

  if (value) {
    return (
      <div className="flex h-12 items-center gap-2 rounded-md px-2 inset-ring inset-ring-outline-soft">
        <span className="flex h-8 min-w-0 items-center gap-2 rounded-sm bg-surface-container-high pr-1 pl-2.5">
          <DestinationIcon destination={value} />
          <span className="truncate text-label text-ink">{value.label.replace(/^#\s?/, '')}</span>
          <IconButton
            size="sm"
            label={`Retirer ${value.label}`}
            className="size-6!"
            onClick={() => {
              onChange(null);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            <svg className="icon size-4!" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </IconButton>
        </span>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        ref={input}
        type="text"
        role="combobox"
        data-autofocus
        aria-label="Transférer à"
        aria-autocomplete="list"
        aria-expanded={listed}
        aria-controls={`${id}-list`}
        aria-activedescendant={listed ? `${id}-${active}` : undefined}
        placeholder="Rechercher un canal ou une personne"
        value={query}
        onFocus={() => setExpanded(true)}
        onBlur={() => setExpanded(false)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setExpanded(true);
        }}
        onKeyDown={onKeyDown}
        className="h-12 w-full rounded-md bg-transparent px-4 text-body-lg text-ink outline-none inset-ring inset-ring-outline-soft transition-shadow duration-150 placeholder:text-ink-muted hover:inset-ring-outline focus:inset-ring-2 focus:inset-ring-focus motion-reduce:transition-none"
      />
      {listed && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label="Conversations"
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-10 mt-1 flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-md bg-surface-overlay p-1.5 shadow-3 transition-[opacity,scale] duration-200 ease-spring starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
        >
          {results.map((destination, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the combobox owns the keyboard
            // biome-ignore lint/a11y/useFocusableInteractive: options are never focused in this pattern
            <div
              key={destination.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              data-active={index === active}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(destination)}
              className={clsx(floatingItem, 'min-h-10 text-body')}
            >
              <DestinationIcon destination={destination} />
              <span className="truncate">{destination.label.replace(/^#\s?/, '')}</span>
            </div>
          ))}
        </div>
      )}
      {expanded && query.trim() && results.length === 0 && (
        <p className="mt-2 px-1 text-label-sm text-ink-muted">
          Aucun canal ni personne ne correspond à « {query.trim()} ».
        </p>
      )}
    </div>
  );
}
