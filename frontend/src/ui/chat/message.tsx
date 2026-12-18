import { clsx } from 'clsx';
import {
  Bookmark,
  BookmarkSolid,
  ChatLines,
  Copy,
  EditPencil,
  Link,
  MoreHoriz,
  Pin,
  PinSlash,
  Trash,
  WarningCircle,
} from 'iconoir-react';
import { Fragment, type ReactNode, useRef, useState } from 'react';
import { Avatar } from '../components/avatar';
import { Menu, type MenuHandle, type MenuItem } from '../components/menu';
import { Tooltip } from '../components/tooltip';
import { EmojiAddIcon } from '../internal/emoji-add-icon';
import { ForwardIcon } from '../internal/forward-icon';
import { UnreadIcon } from '../internal/unread-icon';
import { isSendKey, useAutosize } from './composer';
import { FileCard } from './file-card';
import { formatReplies, formatTime, ofName } from './format';
import { MessageText } from './message-text';
import { Reactions } from './reactions';
import type { BubblePosition, ChatAuthor, ChatFile, ChatForward, ChatMessage } from './types';

export type MessageGroupProps = {
  children: ReactNode;
};

/** A run of messages by one author: the first row carries the avatar and the name. */
export function MessageGroup({ children }: MessageGroupProps) {
  return (
    <li className="pt-2 transition-[opacity,translate] duration-280 ease-spring starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none">
      <ol className="flex flex-col">{children}</ol>
    </li>
  );
}

export type MessageProps = {
  message: ChatMessage;
  author: ChatAuthor;
  /** Written by the current user: may be edited and deleted. Same layout as the others. */
  own?: boolean;
  /** `single` and `first` show avatar, name and time; the next ones only the text. */
  position?: BubblePosition;
  /** Resolves reply authors for the thread summary. */
  authorOf?: (id: string) => ChatAuthor | undefined;
  /**
   * Keeps the row highlighted and its actions visible while something it opened is in use
   * outside of it, such as its emoji picker.
   */
  active?: boolean;
  onToggleReaction: (emoji: string) => void;
  /** Opens the emoji picker from the given button. */
  onPickReaction: (anchor: HTMLElement) => void;
  /** Opens the thread; absent inside a thread. */
  onOpenThread?: () => void;
  onEdit?: (text: string) => void;
  onDelete?: () => void;
  onRetry?: () => void;
  /** Gives up on a message that could not be sent. */
  onDiscard?: () => void;
  /** Opens the forward dialog for this message. */
  onForward?: () => void;
  /** Copies a link to this message. */
  onCopyLink?: () => void;
  /** Copies the text; the page confirms it. Without it, the text is copied silently. */
  onCopyText?: () => void;
  /** Moves the conversation's unread marker to this message. */
  onMarkUnread?: () => void;
  /** Pins or unpins the message in its conversation. */
  onTogglePin?: () => void;
  /** Adds the message to the current user's private list, or removes it. */
  onToggleSave?: () => void;
  /** Deletes someone else's message, for those who moderate the conversation. */
  onModerate?: () => void;
  onDownload?: (fileId: string) => void;
  /** Shows a file with its preview; the default card has none. */
  renderFile?: (file: ChatFile, compact: boolean) => ReactNode;
  /** Shows the earlier versions of the current user's own edited message. */
  onShowEdits?: () => void;
  /** Opens the original of a forwarded message. */
  onOpenForwarded?: () => void;
  /** Names behind a reaction, loaded on hover or focus. */
  peopleOf?: (emoji: string) => string | undefined;
  onPeekReaction?: (emoji: string) => void;
  /** Opens the author's profile; makes the avatar and the name clickable. */
  onOpenProfile?: () => void;
};

/**
 * One full-width row, left aligned like every other message: who wrote it is told by the
 * avatar and the name, not by a side or a color. States: sending, failed, edited, deleted.
 * Actions appear on hover or keyboard focus. Text is rendered as text, never as HTML.
 */
export function Message({
  message,
  author,
  own = false,
  position = 'single',
  authorOf,
  active = false,
  onToggleReaction,
  onPickReaction,
  onOpenThread,
  onEdit,
  onDelete,
  onRetry,
  onDiscard,
  onForward,
  onCopyLink,
  onCopyText,
  onMarkUnread,
  onTogglePin,
  onToggleSave,
  onModerate,
  onDownload,
  renderFile,
  onOpenForwarded,
  onShowEdits,
  peopleOf,
  onPeekReaction,
  onOpenProfile,
}: MessageProps) {
  const [editing, setEditing] = useState(false);
  const [pinned, setPinned] = useState(false);
  const menu = useRef<MenuHandle>(null);
  const deleted = message.text === null;
  const header = position === 'single' || position === 'first';
  const held = pinned || active;
  const isPinned = Boolean(message.pinned || message.pinnedBy);

  const canEdit = own && onEdit !== undefined && !deleted;
  const canDelete = own && onDelete !== undefined && !deleted;
  const more: MenuItem[] = [
    ...(canEdit
      ? ([
          {
            label: 'Modifier le message',
            icon: EditPencil,
            shortcut: 'E',
            onSelect: () => setEditing(true),
          },
          'separator',
        ] as MenuItem[])
      : []),
    ...(onMarkUnread
      ? ([
          {
            label: 'Marquer comme non lu',
            icon: UnreadIcon,
            shortcut: 'U',
            onSelect: onMarkUnread,
          },
          'separator',
        ] as MenuItem[])
      : []),
    ...(onCopyLink
      ? [{ label: 'Copier le lien', icon: Link, shortcut: 'L', onSelect: onCopyLink }]
      : []),
    {
      label: 'Copier le message',
      icon: Copy,
      shortcut: 'C',
      onSelect: onCopyText ?? (() => void navigator.clipboard?.writeText(message.text ?? '')),
      disabled: deleted,
    },
    ...(onTogglePin && !deleted
      ? ([
          'separator',
          isPinned
            ? { label: 'Retirer l’épingle', icon: PinSlash, shortcut: 'P', onSelect: onTogglePin }
            : { label: 'Épingler sur le canal', icon: Pin, shortcut: 'P', onSelect: onTogglePin },
        ] as MenuItem[])
      : []),
    ...(onToggleSave && !deleted
      ? [
          {
            label: message.saved ? 'Retirer des enregistrés' : 'Enregistrer pour plus tard',
            icon: message.saved ? BookmarkSolid : Bookmark,
            shortcut: 'S',
            onSelect: onToggleSave,
          },
        ]
      : []),
    ...(!own && onModerate && !deleted
      ? ([
          'separator',
          { label: 'Supprimer en modération…', icon: Trash, onSelect: onModerate, danger: true },
        ] as MenuItem[])
      : []),
    ...(canDelete
      ? ([
          'separator',
          { label: 'Supprimer le message…', icon: Trash, onSelect: onDelete, danger: true },
        ] as MenuItem[])
      : []),
  ];

  return (
    <li
      id={`message-${message.id}`}
      className={clsx(
        'group/message relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 rounded-md px-3 transition-colors duration-150 ease-standard hover:bg-ink/4 has-[:focus-visible]:bg-ink/4 motion-reduce:transition-none',
        header ? 'pt-2 pb-1' : 'py-0.5',
        (held || editing) && 'bg-ink/4',
      )}
    >
      <div className="flex justify-center">
        {header ? (
          onOpenProfile ? (
            // The avatar only changes the cursor: the name carries the hover feedback.
            <button
              type="button"
              aria-label={`Voir le profil ${ofName(author.name)}`}
              onClick={onOpenProfile}
              className={clsx(
                'focus-ring mt-0.5 flex shrink-0 cursor-pointer',
                author.kind === 'agent' ? 'rounded-sm' : 'rounded-pill',
              )}
            >
              <Avatar label="" seed={author.name} src={author.avatar} kind={author.kind} size="md">
                {author.initials}
              </Avatar>
            </button>
          ) : (
            <Avatar
              label={author.name}
              src={author.avatar}
              kind={author.kind}
              size="md"
              className="mt-0.5"
            >
              {author.initials}
            </Avatar>
          )
        ) : (
          <time
            dateTime={message.sentAt.toISOString()}
            className="pt-1 text-label-sm text-ink-muted opacity-0 transition-opacity duration-150 group-hover/message:opacity-100 group-has-[:focus-visible]/message:opacity-100"
          >
            {formatTime(message.sentAt)}
          </time>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        {isPinned && !deleted && (
          <p className="flex items-center gap-1 text-label-sm text-ink-muted [&_.icon]:size-3.5">
            <Pin className="icon text-primary" aria-hidden="true" />
            {message.pinnedBy
              ? `Épinglé par ${authorOf?.(message.pinnedBy)?.name ?? 'un membre'}`
              : 'Épinglé'}
          </p>
        )}
        {header && (
          <p className="flex items-baseline gap-2">
            {onOpenProfile ? (
              <button
                type="button"
                onClick={onOpenProfile}
                className="focus-ring cursor-pointer rounded-xs text-body-lg font-semibold text-ink decoration-2 underline-offset-2 hover:underline"
              >
                {author.name}
              </button>
            ) : (
              <span className="text-body-lg font-semibold text-ink">{author.name}</span>
            )}
            {author.kind === 'agent' && (
              <span className="rounded-xs bg-agent-container px-1.5 text-label-sm text-on-agent-container">
                Agent
              </span>
            )}
            <time dateTime={message.sentAt.toISOString()} className="text-label-sm text-ink-muted">
              {formatTime(message.sentAt)}
            </time>
          </p>
        )}

        {editing ? (
          <EditBubble
            initial={message.text ?? ''}
            onCancel={() => setEditing(false)}
            onSave={(text) => {
              setEditing(false);
              if (text !== message.text) onEdit?.(text);
            }}
          />
        ) : (
          // A file sent alone has no text of its own: its card says everything.
          (deleted || message.text !== '') && (
            <p
              className={clsx(
                'text-body-lg break-words whitespace-pre-wrap transition-opacity duration-150',
                deleted ? 'text-ink-muted italic' : 'text-ink',
                message.status === 'sending' && 'opacity-60',
              )}
            >
              {deleted ? (
                'Ce message a été supprimé.'
              ) : (
                <MessageText text={message.text ?? ''} mentions={message.mentions} />
              )}
              {message.edited &&
                !deleted &&
                (onShowEdits ? (
                  <button
                    type="button"
                    onClick={onShowEdits}
                    className="focus-ring ml-1.5 rounded-xs text-label-sm text-ink-muted underline-offset-2 hover:underline"
                  >
                    (modifié)
                  </button>
                ) : (
                  <span className="ml-1.5 text-label-sm text-ink-muted">(modifié)</span>
                ))}
            </p>
          )
        )}

        {message.forwarded && !deleted && (
          <ForwardedQuote
            forward={message.forwarded}
            author={authorOf?.(message.forwarded.authorId)}
            onOpen={onOpenForwarded}
          />
        )}

        {!deleted && message.files?.length ? (
          <div className="flex flex-wrap items-start gap-2">
            {message.files.map((file, _, all) => (
              <Fragment key={file.id}>
                {renderFile ? (
                  renderFile(file, all.length > 1)
                ) : (
                  <FileCard
                    name={file.name ?? 'Fichier'}
                    bytes={file.bytes}
                    mediaType={file.mediaType}
                    compact={all.length > 1}
                    onOpen={() => onDownload?.(file.id)}
                  />
                )}
              </Fragment>
            ))}
          </div>
        ) : null}

        {message.status === 'sending' && (
          <p className="text-label-sm text-ink-muted" aria-live="polite">
            Envoi…
          </p>
        )}
        {message.status === 'failed' && (
          <p
            className="flex items-center gap-1 text-label-sm text-danger [&_.icon]:size-4"
            role="alert"
          >
            <WarningCircle className="icon" aria-hidden="true" />
            Échec de l’envoi.
            {onRetry && (
              <button type="button" onClick={onRetry} className="focus-ring rounded-xs underline">
                Réessayer
              </button>
            )}
            {onDiscard && (
              <button type="button" onClick={onDiscard} className="focus-ring rounded-xs underline">
                Abandonner
              </button>
            )}
          </p>
        )}

        <Reactions
          reactions={message.reactions}
          onToggle={onToggleReaction}
          onAdd={deleted ? undefined : onPickReaction}
          peopleOf={peopleOf}
          onPeek={onPeekReaction}
        />

        {message.thread && message.thread.count > 0 && onOpenThread && (
          <div className="-ml-1">
            <ThreadSummary
              count={message.thread.count}
              lastAt={message.thread.lastAt}
              authors={message.thread.authorIds.flatMap((id) => authorOf?.(id) ?? [])}
              onOpen={onOpenThread}
            />
          </div>
        )}
      </div>

      {!editing && !deleted && message.status === undefined && (
        <div
          role="toolbar"
          aria-label="Actions du message"
          className={clsx(
            'absolute -top-4 right-3 z-20 flex items-center gap-0.5 rounded-md bg-surface-overlay p-1 shadow-2 inset-ring inset-ring-outline-soft',
            'transition-[opacity,scale] duration-150 ease-standard motion-reduce:transition-none',
            held
              ? 'scale-100 opacity-100'
              : 'pointer-events-none scale-90 opacity-0 group-hover/message:pointer-events-auto group-hover/message:scale-100 group-hover/message:opacity-100 group-has-[:focus-visible]/message:pointer-events-auto group-has-[:focus-visible]/message:scale-100 group-has-[:focus-visible]/message:opacity-100',
          )}
        >
          <ActionButton label="Ajouter une réaction" onClick={(anchor) => onPickReaction(anchor)}>
            <EmojiAddIcon />
          </ActionButton>
          {onOpenThread && (
            <ActionButton label="Répondre dans le fil" onClick={onOpenThread}>
              <ChatLines className="icon" aria-hidden="true" />
            </ActionButton>
          )}
          {onForward && (
            <ActionButton label="Transférer le message" onClick={onForward}>
              <ForwardIcon />
            </ActionButton>
          )}
          <ActionButton
            tooltipAlign="end"
            label="Plus d’actions"
            onClick={(anchor) => {
              setPinned(true);
              menu.current?.open(anchor, 'end');
            }}
          >
            <MoreHoriz className="icon" aria-hidden="true" />
          </ActionButton>
          <Menu
            ref={menu}
            label="Actions du message"
            items={more}
            onClose={() => setPinned(false)}
          />
        </div>
      )}
    </li>
  );
}

function ActionButton({
  label,
  onClick,
  children,
  tooltipAlign = 'center',
}: {
  label: string;
  onClick: (anchor: HTMLElement) => void;
  children: ReactNode;
  /** The last button aligns its tooltip on its right edge, to stay inside the timeline. */
  tooltipAlign?: 'center' | 'end';
}) {
  return (
    <Tooltip content={label} describe={false} align={tooltipAlign} className="whitespace-nowrap">
      <button
        type="button"
        aria-label={label}
        onClick={(event) => onClick(event.currentTarget)}
        className="state-layer motion-shape focus-ring inline-flex size-8 items-center justify-center rounded-sm text-ink-muted hover:text-ink enabled:active:rounded-xs [&_.icon]:size-[18px]"
      >
        {children}
      </button>
    </Tooltip>
  );
}

function EditBubble({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const field = useAutosize(text);

  return (
    <div className="w-full rounded-md bg-surface-container-high p-2 inset-ring-2 inset-ring-focus">
      <textarea
        ref={field}
        // biome-ignore lint/a11y/noAutofocus: editing starts from an explicit action
        autoFocus
        aria-label="Modifier le message"
        value={text}
        rows={1}
        onFocus={(event) => event.currentTarget.setSelectionRange(text.length, text.length)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
          else if (isSendKey(event)) {
            event.preventDefault();
            if (text.trim()) onSave(text.trim());
          }
        }}
        className="max-h-60 w-full resize-none bg-transparent px-2 py-1.5 text-body-lg text-ink outline-none"
      />
      <p className="px-2 pb-1 text-label-sm text-ink-muted">
        Échap pour annuler · Entrée pour enregistrer
      </p>
    </div>
  );
}

export type ThreadSummaryProps = {
  count: number;
  lastAt: Date;
  authors: ChatAuthor[];
  onOpen: () => void;
};

/** « 3 réponses » with the last repliers, under the root message. */
export function ThreadSummary({ count, lastAt, authors, onOpen }: ThreadSummaryProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="state-layer motion-shape focus-ring flex items-center gap-2 rounded-md py-1 pr-3 pl-1 text-left enabled:active:rounded-sm"
    >
      <span aria-hidden="true" className="flex -space-x-0.5">
        {authors.slice(0, 3).map((author) => (
          <Avatar
            key={author.id}
            label={author.name}
            src={author.avatar}
            kind={author.kind}
            size="xs"
            className="ring-2 ring-surface"
          >
            {author.initials}
          </Avatar>
        ))}
      </span>
      <span className="text-label text-primary">{formatReplies(count)}</span>
      <span className="text-label-sm text-ink-muted">Dernière à {formatTime(lastAt)}</span>
    </button>
  );
}

export type ForwardedQuoteProps = {
  forward: ChatForward;
  author?: ChatAuthor;
  /** Long texts are cut after four lines, e.g. in the forward dialog preview. */
  clamp?: boolean;
  onOpen?: () => void;
};

/** The forwarded message, quoted with its author, source and time. Text stays text. */
export function ForwardedQuote({ forward, author, clamp = false, onOpen }: ForwardedQuoteProps) {
  return (
    <figure className="flex flex-col gap-1.5 rounded-md bg-surface-container px-4 py-3 inset-ring inset-ring-outline-soft">
      <figcaption className="flex min-w-0 items-center gap-2">
        {author && (
          <Avatar label="" seed={author.name} src={author.avatar} kind={author.kind} size="xs">
            {author.initials}
          </Avatar>
        )}
        <span className="truncate text-label text-ink">{author?.name ?? 'Auteur inconnu'}</span>
        <span className="truncate text-label-sm text-ink-muted">
          dans {forward.source} · {formatTime(forward.sentAt)}
        </span>
        {onOpen && (
          <button
            type="button"
            onClick={onOpen}
            className="focus-ring ml-auto shrink-0 cursor-pointer rounded-xs text-label-sm text-primary underline-offset-2 hover:underline"
          >
            Voir l’original
          </button>
        )}
      </figcaption>
      <blockquote
        className={clsx(
          'text-body break-words whitespace-pre-wrap text-ink',
          clamp && 'line-clamp-4',
        )}
      >
        {forward.text}
      </blockquote>
    </figure>
  );
}
