import { PinSlash } from 'iconoir-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../components/avatar';
import { IconButton } from '../components/icon-button';
import { type Placement, placeBelow, useDismiss } from '../internal/floating';
import { formatDay, formatTime } from './format';
import type { ChatAuthor, ChatMessage } from './types';

export type PinnedPanelProps = {
  /** Button the panel opens from; `null` keeps it closed. */
  anchor: HTMLElement | null;
  /** Pinned messages of the conversation, most recent pin first. */
  messages: ChatMessage[];
  authorOf: (id: string) => ChatAuthor | undefined;
  /** Scrolls the conversation to the message. */
  onJump: (id: string) => void;
  onUnpin?: (id: string) => void;
  onClose: () => void;
};

/** Floating list of a conversation's pinned messages; a click jumps to the message. */
export function PinnedPanel({
  anchor,
  messages,
  authorOf,
  onJump,
  onUnpin,
  onClose,
}: PinnedPanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const inside = useMemo(() => [panel], []);
  const open = anchor !== null;

  const close = useCallback(() => {
    setPlacement(null);
    onClose();
    anchor?.focus();
  }, [anchor, onClose]);
  useDismiss(open, inside, close);

  useLayoutEffect(() => {
    if (!anchor || !panel.current) return;
    setPlacement(
      placeBelow(anchor.getBoundingClientRect(), panel.current.getBoundingClientRect(), {
        align: 'end',
      }),
    );
    panel.current.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, [anchor]);

  if (!anchor) return null;

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Messages épinglés"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
      style={{
        left: placement?.left ?? 0,
        top: placement?.top ?? 0,
        maxHeight: placement?.maxHeight,
        transformOrigin: placement?.origin,
        visibility: placement ? 'visible' : 'hidden',
      }}
      className="fixed z-50 flex w-96 flex-col overflow-hidden rounded-lg bg-surface-overlay text-ink shadow-3 transition-[opacity,scale] duration-200 ease-spring starting:scale-95 starting:opacity-0 motion-reduce:transition-none"
    >
      <h2 className="flex items-center gap-2 border-b border-outline-soft px-4 py-3 text-label">
        Messages épinglés
        <span className="rounded-pill bg-surface-container-high px-2 text-label-sm text-ink-muted">
          {messages.length}
        </span>
      </h2>
      {messages.length === 0 ? (
        <p className="px-6 py-8 text-center text-body text-ink-muted">
          Aucun message épinglé. Épinglez un message depuis son menu « ⋯ ».
        </p>
      ) : (
        <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2">
          {messages.map((message) => {
            const author = authorOf(message.authorId);
            return (
              <li key={message.id} className="group relative flex items-start rounded-md">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onJump(message.id);
                  }}
                  className="state-layer focus-ring flex min-w-0 flex-1 flex-col gap-1 rounded-md px-3 py-2.5 pr-12 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {author && (
                      <Avatar
                        label=""
                        seed={author.name}
                        src={author.avatar}
                        kind={author.kind}
                        size="xs"
                      >
                        {author.initials}
                      </Avatar>
                    )}
                    <span className="truncate text-label text-ink">{author?.name}</span>
                    <span className="shrink-0 text-label-sm text-ink-muted">
                      {formatDay(message.sentAt)} · {formatTime(message.sentAt)}
                    </span>
                  </span>
                  <span className="line-clamp-2 text-body break-words whitespace-pre-wrap text-ink">
                    {message.text}
                  </span>
                </button>
                {onUnpin && (
                  <span className="reveal-on-hover absolute top-2 right-2">
                    <IconButton
                      size="sm"
                      label={`Retirer l’épingle : ${author?.name ?? 'membre'}, ${formatTime(message.sentAt)}`}
                      onClick={() => onUnpin(message.id)}
                    >
                      <PinSlash className="icon" aria-hidden="true" />
                    </IconButton>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
