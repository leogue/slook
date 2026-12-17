import { clsx } from 'clsx';
import { BellOff, Hashtag, Lock } from 'iconoir-react';
import { Avatar } from '../components/avatar';
import type { ChatAuthor } from './types';

export type ChannelItemProps = {
  kind: 'public' | 'private' | 'direct';
  name: string;
  /** For a direct conversation: the other participants. */
  members?: ChatAuthor[];
  unread?: number;
  muted?: boolean;
  active?: boolean;
  onSelect: () => void;
};

/**
 * One conversation in the sidebar. Unread: bold name and a count. Muted: dimmed, with a
 * muted count, since muting does not change what is unread.
 */
export function ChannelItem({
  kind,
  name,
  members = [],
  unread = 0,
  muted = false,
  active = false,
  onSelect,
}: ChannelItemProps) {
  const hasUnread = unread > 0;
  const Icon = kind === 'private' ? Lock : Hashtag;
  const first = members[0];

  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onSelect}
      className={clsx(
        // The inset comes from the section (--row-inset): the highlight keeps the full width.
        'state-layer motion-shape focus-ring flex h-9 w-full items-center gap-2.5 rounded-sm pr-2.5 pl-[var(--row-inset,0.625rem)] text-left text-body enabled:active:rounded-xs',
        // Selection is a neutral tint and bold text: color stays for unread counts.
        active ? 'bg-ink/8 font-semibold text-ink' : muted ? 'text-ink-muted' : 'text-ink',
      )}
    >
      {/* A fixed 24px slot: icons and avatars line the names up. */}
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center">
        {kind === 'direct' && first ? (
          <Avatar
            label=""
            seed={members.length > 1 ? name : first.name}
            src={members.length > 1 ? undefined : first.avatar}
            presence={members.length > 1 ? undefined : first.presence}
            kind={first.kind}
            size="xs"
          >
            {members.length > 1 ? members.length : first.initials}
          </Avatar>
        ) : (
          <Icon className={clsx('icon size-[18px]', !active && 'text-ink-muted')} />
        )}
      </span>
      <span className={clsx('min-w-0 flex-1 truncate', hasUnread && !muted && 'font-semibold')}>
        {name}
        {kind === 'direct' && members.length === 1 && first?.presence && (
          <span className="sr-only">{first.presence === 'active' ? ', en ligne' : ', absent'}</span>
        )}
      </span>
      {muted && <BellOff className="icon size-4" aria-label="En sourdine" />}
      {hasUnread && (
        <span
          className={clsx(
            'grid h-5 min-w-5 place-items-center rounded-pill px-1.5 text-label-sm tabular-nums',
            muted ? 'bg-surface-container-high text-ink-muted' : 'bg-primary text-on-primary',
          )}
        >
          <span className="sr-only">, non lus : </span>
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  );
}
