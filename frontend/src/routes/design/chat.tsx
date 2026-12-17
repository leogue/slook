import { createFileRoute, useNavigate } from '@tanstack/react-router';
import {
  AtSign,
  Bell,
  BellOff,
  ChatBubbleEmpty,
  Clock,
  Group,
  HalfMoon,
  Key,
  LogOut,
  Palette,
  Pin,
  Search,
  SunLight,
  UserCircle,
  Xmark,
} from 'iconoir-react';
import {
  type ComponentType,
  type CSSProperties,
  type SVGProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Avatar,
  Button,
  buildTimeline,
  ChannelItem,
  ChannelsIcon,
  type ChatAuthor,
  type ChatMessage,
  Composer,
  DayDivider,
  Dialog,
  EmojiPicker,
  ForwardDialog,
  formatSchedule,
  HeaderButton,
  IconButton,
  MembersDialog,
  Menu,
  type MenuHandle,
  Message,
  MessageGroup,
  ofName,
  PanelResizer,
  PinnedPanel,
  ProfileCard,
  SearchField,
  SidebarSection,
  Toast,
  UnreadDivider,
} from '#ui';

export const Route = createFileRoute('/design/chat')({
  component: ChatMockup,
});

// Synthetic data only: fictional people and messages, nothing from a real export.
const ME = 'me';
const authors: ChatAuthor[] = [
  { id: ME, name: 'Léa Roux', kind: 'person', initials: 'LR', role: 'Propriétaire' },
  { id: 'alice', name: 'Alice Martin', kind: 'person', initials: 'AM', role: 'Administratrice' },
  { id: 'bruno', name: 'Bruno Petit', kind: 'person', initials: 'BP', role: 'Membre' },
  { id: 'chloe', name: 'Chloé Durand', kind: 'person', initials: 'CD', role: 'Membre' },
];
const authorOf = (id: string) => authors.find((author) => author.id === id);

type Channel = {
  id: string;
  kind: 'public' | 'private' | 'direct';
  name: string;
  topic?: string;
  members?: string[];
  unread?: number;
  muted?: boolean;
};

const initialChannels: Channel[] = [
  { id: 'produit', kind: 'public', name: 'produit', topic: 'Feuille de route et arbitrages' },
  { id: 'incidents', kind: 'public', name: 'incidents', unread: 3 },
  { id: 'direction', kind: 'private', name: 'direction' },
  { id: 'veille', kind: 'public', name: 'veille', unread: 12, muted: true },
  { id: 'dm-alice', kind: 'direct', name: 'Alice Martin', members: ['alice'], unread: 1 },
  { id: 'dm-group', kind: 'direct', name: 'Bruno, Chloé', members: ['bruno', 'chloe'] },
];

const COLLAPSED_KEY = 'slook.sidebar.collapsed';

function savedCollapsed(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function saveCollapsed(value: Record<string, boolean>) {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(value));
  } catch {
    // A preference only.
  }
}

const SIDE_MIN = 320;
const SIDE_DEFAULT = 416;
const SIDE_KEY = 'slook.layout.side-width';
/** Sidebar width plus the room always kept for the conversation. */
const KEEP_FOR_MAIN = 288 + 360;

function savedSideWidth(): number {
  try {
    const value = Number(localStorage.getItem(SIDE_KEY));
    return Number.isFinite(value) && value >= SIDE_MIN ? value : SIDE_DEFAULT;
  } catch {
    return SIDE_DEFAULT;
  }
}

function saveSideWidth(width: number) {
  try {
    localStorage.setItem(SIDE_KEY, String(width));
  } catch {
    // A preference only: without storage the default width comes back next time.
  }
}

/** Widest side panel that still leaves room for the conversation. */
function computeSideMax(): number {
  return Math.max(SIDE_MIN, Math.min(720, innerWidth - KEEP_FOR_MAIN));
}

/** computeSideMax, following the window size. */
function useSideMax(): number {
  const [max, setMax] = useState(computeSideMax);
  useEffect(() => {
    const onResize = () => setMax(computeSideMax());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return max;
}

type NotifyLevel = 'all' | 'mentions' | 'muted';

const NOTIFY: Record<
  NotifyLevel,
  { label: string; description: string; done: string; icon: typeof Bell }
> = {
  all: {
    label: 'Tous les nouveaux messages',
    description: 'Chaque message publié dans cette conversation.',
    done: 'tous les nouveaux messages',
    icon: Bell,
  },
  mentions: {
    label: 'Les mentions uniquement',
    description: 'Seulement quand quelqu’un vous mentionne.',
    done: 'mentions uniquement',
    icon: AtSign,
  },
  muted: {
    label: 'Mettre en sourdine',
    description: 'Aucune notification. La conversation reste dans la liste, atténuée.',
    done: 'en sourdine',
    icon: BellOff,
  },
};

function labelOf(channel: Channel | undefined): string {
  if (!channel) return '';
  return channel.kind === 'direct' ? channel.name : `#${channel.name}`;
}

function at(daysAgo: number, hours: number, minutes: number): Date {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

let sequence = 0;
const nextId = () => `local-${++sequence}`;

const initialStreams: Record<string, ChatMessage[]> = {
  produit: [
    {
      id: 'p1',
      authorId: 'alice',
      text: 'Le comparatif des trois hébergeurs est prêt. Je le présente jeudi.',
      sentAt: at(1, 16, 2),
      reactions: [{ emoji: '👍', count: 2, mine: true }],
    },
    {
      id: 'p2',
      authorId: 'alice',
      text: 'Point d’attention : seul le deuxième propose une région en France.',
      sentAt: at(1, 16, 3),
      reactions: [],
    },
    {
      id: 'p3',
      authorId: ME,
      text: 'Merci, c’est un critère éliminatoire pour nous.',
      sentAt: at(1, 16, 20),
      reactions: [{ emoji: '✅', count: 1, mine: false }],
    },
    {
      id: 'p4',
      authorId: 'bruno',
      text: 'On garde la migration de la recherche pour la v2 ?',
      sentAt: at(0, 9, 12),
      reactions: [{ emoji: '🤔', count: 1, mine: false }],
      thread: { count: 3, lastAt: at(0, 9, 41), authorIds: ['chloe', ME, 'alice'] },
    },
    {
      id: 'p5',
      authorId: 'chloe',
      text: null,
      sentAt: at(0, 9, 30),
      reactions: [],
      thread: { count: 1, lastAt: at(0, 9, 33), authorIds: ['bruno'] },
    },
    {
      id: 'p6',
      authorId: 'chloe',
      text: 'Nouvelle maquette de la page d’accueil :\n– barre latérale repliable\n– recherche toujours visible\n– fils dans un panneau à droite',
      sentAt: at(0, 10, 4),
      edited: true,
      pinnedBy: 'alice',
      reactions: [
        { emoji: '🎉', count: 3, mine: false },
        { emoji: '❤️', count: 1, mine: true },
      ],
    },
    {
      id: 'p7',
      authorId: 'alice',
      text: 'Très clair. On la montre en démo vendredi ?',
      sentAt: at(0, 10, 15),
      reactions: [],
    },
    {
      id: 'p8',
      authorId: ME,
      text: 'Oui, je réserve le créneau.',
      sentAt: at(0, 10, 18),
      reactions: [],
    },
    {
      id: 'p9',
      authorId: ME,
      text: 'Et je partage le lien de la maquette juste après.',
      sentAt: at(0, 10, 18),
      status: 'failed',
      reactions: [],
    },
  ],
  'thread:p4': [
    {
      id: 't1',
      authorId: 'chloe',
      text: 'Oui, la v1 se limite à la recherche lexicale.',
      sentAt: at(0, 9, 20),
      reactions: [{ emoji: '👍', count: 2, mine: false }],
    },
    {
      id: 't2',
      authorId: ME,
      text: 'D’accord. Il faudra le dire clairement aux pilotes.',
      sentAt: at(0, 9, 35),
      reactions: [],
    },
    {
      id: 't3',
      authorId: 'alice',
      text: 'Je l’ajoute aux notes de version.',
      sentAt: at(0, 9, 41),
      reactions: [{ emoji: '🙏', count: 1, mine: true }],
    },
  ],
  'thread:p5': [
    {
      id: 't4',
      authorId: 'bruno',
      text: 'Le fil reste lisible même quand le message d’origine est supprimé.',
      sentAt: at(0, 9, 33),
      reactions: [],
    },
  ],
  incidents: [
    {
      id: 'i1',
      authorId: 'bruno',
      text: 'Latence élevée sur la recherche depuis 8 h. Je regarde.',
      sentAt: at(0, 8, 5),
      reactions: [{ emoji: '👀', count: 2, mine: false }],
    },
  ],
  'dm-alice': [
    {
      id: 'd1',
      authorId: 'alice',
      text: 'Tu as cinq minutes avant la réunion ?',
      sentAt: at(0, 10, 40),
      reactions: [],
    },
  ],
};

function toggle(message: ChatMessage, emoji: string): ChatMessage {
  const existing = message.reactions.find((reaction) => reaction.emoji === emoji);
  const reactions = existing
    ? message.reactions.map((reaction) =>
        reaction.emoji === emoji
          ? { ...reaction, mine: !reaction.mine, count: reaction.count + (reaction.mine ? -1 : 1) }
          : reaction,
      )
    : [...message.reactions, { emoji, count: 1, mine: true }];
  return { ...message, reactions: reactions.filter((reaction) => reaction.count > 0) };
}

function ChatMockup() {
  const [streams, setStreams] = useState(initialStreams);
  const [channelId, setChannelId] = useState('produit');
  const [channels, setChannels] = useState(initialChannels);
  const [threadId, setThreadIdState] = useState<string | null>(null);
  const [profileId, setProfileIdState] = useState<string | null>(null);
  // One side panel at a time: opening a thread closes a profile, and the other way round.
  const setThreadId = (id: string | null) => {
    setThreadIdState(id);
    if (id) setProfileIdState(null);
  };
  const setProfileId = (id: string | null) => {
    setProfileIdState(id);
    if (id) setThreadIdState(null);
  };
  const [picker, setPicker] = useState<{ anchor: HTMLElement; messageId: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; channelId: string } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const [read, setRead] = useState<Record<string, boolean>>({});
  // Where « Nouveaux » sits per conversation; it stays while the conversation is open.
  const [unreadFrom, setUnreadFrom] = useState<Record<string, string>>({ produit: 'p6' });
  // Unread counts set by « Marquer comme non lu », shown in the sidebar.
  const [marked, setMarked] = useState<Record<string, number>>({});
  const [pinnedAnchor, setPinnedAnchor] = useState<HTMLElement | null>(null);
  // Per-conversation notification level; « muted » maps to read-state.muted on the server.
  const [notify, setNotify] = useState<Record<string, NotifyLevel>>(() =>
    Object.fromEntries(
      initialChannels
        .filter((candidate) => candidate.muted)
        .map((candidate) => [candidate.id, 'muted']),
    ),
  );
  const bellMenu = useRef<MenuHandle>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  // One draft per conversation, so a cancelled scheduled message can come back to its field.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [scheduled, setScheduled] = useState<
    { id: string; channelId: string; text: string; at: Date }[]
  >([]);
  const [sideWidth, setSideWidth] = useState(savedSideWidth);
  const sideMax = useSideMax();

  const channel = channels.find((candidate) => candidate.id === channelId) ?? channels[0];

  const update = useCallback((id: string, change: (message: ChatMessage) => ChatMessage) => {
    setStreams((current) =>
      Object.fromEntries(
        Object.entries(current).map(([key, list]) => [
          key,
          list.map((message) => (message.id === id ? change(message) : message)),
        ]),
      ),
    );
  }, []);

  // The server would confirm the post; here a short delay stands in for it.
  const deliver = useCallback(
    (id: string) => {
      update(id, (message) => ({ ...message, status: 'sending' }));
      setTimeout(() => update(id, (message) => ({ ...message, status: undefined })), 700);
    },
    [update],
  );

  function send(stream: string, text: string) {
    const message: ChatMessage = {
      id: nextId(),
      authorId: ME,
      text,
      sentAt: new Date(),
      status: 'sending',
      reactions: [],
    };
    setStreams((current) => ({ ...current, [stream]: [...(current[stream] ?? []), message] }));
    setTimeout(() => update(message.id, (sent) => ({ ...sent, status: undefined })), 700);
    if (stream.startsWith('thread:')) {
      const rootId = stream.slice('thread:'.length);
      update(rootId, (root) => ({
        ...root,
        thread: {
          count: (root.thread?.count ?? 0) + 1,
          lastAt: message.sentAt,
          authorIds: [ME, ...(root.thread?.authorIds ?? []).filter((id) => id !== ME)],
        },
      }));
    }
  }

  // Opens the one-to-one conversation, created on first use like POST /directs.
  function openDirect(personId: string) {
    const person = authorOf(personId);
    if (!person) return;
    const existing = channels.find(
      (candidate) =>
        candidate.kind === 'direct' &&
        candidate.members?.length === 1 &&
        candidate.members[0] === personId,
    );
    const id = existing?.id ?? `dm-${personId}`;
    if (!existing) {
      setChannels((current) => [
        ...current,
        { id, kind: 'direct', name: person.name, members: [personId] },
      ]);
    }
    setUnreadFrom(({ [channelId]: _left, ...rest }) => rest);
    setChannelId(id);
    setProfileId(null);
    setThreadId(null);
  }

  // Confirms only once the clipboard accepted the text; says so when the browser refuses.
  function copy(text: string, done: string) {
    const failed = () =>
      setToast({
        text: 'La copie a échoué. Vérifiez que le navigateur autorise le presse-papiers.',
        channelId: '',
      });
    if (!navigator.clipboard) {
      failed();
      return;
    }
    navigator.clipboard.writeText(text).then(() => setToast({ text: done, channelId: '' }), failed);
  }

  function markUnread(message: ChatMessage) {
    const list = streams[channelId] ?? [];
    const from = list.findIndex((candidate) => candidate.id === message.id);
    const count = list
      .slice(from)
      .filter((candidate) => candidate.authorId !== ME && candidate.text !== null).length;
    setUnreadFrom((current) => ({ ...current, [channelId]: message.id }));
    setMarked((current) => ({ ...current, [channelId]: count }));
  }

  function jumpTo(id: string) {
    const element = document.getElementById(`message-${id}`);
    if (!element) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    element.animate(
      [
        { backgroundColor: 'color-mix(in oklab, var(--color-primary) 20%, transparent)' },
        { backgroundColor: 'transparent' },
      ],
      { duration: 1800, easing: 'ease-out' },
    );
  }

  const messageProps = (message: ChatMessage, inThread: boolean) => ({
    active: picker?.messageId === message.id,
    onToggleReaction: (emoji: string) => update(message.id, (m) => toggle(m, emoji)),
    onPickReaction: (anchor: HTMLElement) => setPicker({ anchor, messageId: message.id }),
    onOpenThread: inThread ? undefined : () => setThreadId(message.id),
    onOpenProfile: () => setProfileId(message.authorId),
    onEdit: (text: string) => update(message.id, (m) => ({ ...m, text, edited: true })),
    onDelete: () => setDeleting(message.id),
    onRetry: () => deliver(message.id),
    onForward: message.text === null ? undefined : () => setForwarding(message.id),
    onMarkUnread: inThread ? undefined : () => markUnread(message),
    onTogglePin: inThread
      ? undefined
      : () => update(message.id, (m) => ({ ...m, pinnedBy: m.pinnedBy ? undefined : ME })),
    onCopyLink: () => copy(`${location.href.split('#')[0]}#${message.id}`, 'Lien copié'),
    onCopyText: () => copy(message.text ?? '', 'Message copié'),
  });

  const profile = profileId ? authorOf(profileId) : undefined;
  const sideStyle = { '--side-width': `${Math.min(sideWidth, sideMax)}px` } as CSSProperties;
  const level = notify[channelId] ?? 'all';
  const setLevel = (next: NotifyLevel) => {
    setNotify((current) => ({ ...current, [channelId]: next }));
    setToast({ text: `${labelOf(channel)} : ${NOTIFY[next].done}`, channelId: '' });
  };
  const BellIcon = NOTIFY[level].icon;
  const members =
    channel?.kind === 'direct'
      ? [ME, ...(channel.members ?? [])].flatMap((id) => authorOf(id) ?? [])
      : authors;

  const pinned = (streams[channelId] ?? [])
    .filter((message) => message.pinnedBy && message.text !== null)
    .reverse();

  const forwarded = forwarding
    ? Object.values(streams)
        .flat()
        .find((message) => message.id === forwarding)
    : undefined;

  const threadRoot = threadId
    ? (streams[channelId] ?? []).find((message) => message.id === threadId)
    : undefined;

  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] overflow-hidden bg-surface-container">
      <TopBar />

      <div className="flex min-h-0">
        <Sidebar
          channels={channels}
          activeId={channelId}
          mutedOf={(candidate) => (notify[candidate.id] ?? 'all') === 'muted'}
          unreadOf={(candidate) =>
            marked[candidate.id] ?? (read[candidate.id] ? 0 : (candidate.unread ?? 0))
          }
          onSelect={(id) => {
            if (id !== channelId) {
              setUnreadFrom(({ [channelId]: _left, ...rest }) => rest);
            }
            setChannelId(id);
            setThreadId(null);
            setProfileId(null);
            setRead((current) => ({ ...current, [id]: true }));
            setMarked(({ [id]: _seen, ...rest }) => rest);
          }}
        />

        {/* The content sits in an inset panel, on top of the app background. */}
        <div className="relative flex min-w-0 flex-1 overflow-hidden rounded-tl-md border-t border-l border-outline-soft bg-surface">
          <main className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-6">
              <div className="min-w-0 flex-1">
                <h1 className="truncate font-display text-title">
                  {channel?.kind === 'direct' ? channel.name : `# ${channel?.name}`}
                </h1>
                {channel?.topic && (
                  <p className="truncate text-label-sm text-ink-muted">{channel.topic}</p>
                )}
              </div>
              <div className="flex items-center gap-1">
                <HeaderButton
                  icon={Group}
                  count={members.length}
                  label={`Membres : ${members.length}`}
                  aria-haspopup="dialog"
                  onClick={() => setMembersOpen(true)}
                />
                {pinned.length > 0 && (
                  <HeaderButton
                    icon={Pin}
                    count={pinned.length}
                    label={`Messages épinglés : ${pinned.length}`}
                    aria-expanded={pinnedAnchor !== null}
                    onClick={(event) => setPinnedAnchor(pinnedAnchor ? null : event.currentTarget)}
                  />
                )}
                <span aria-hidden="true" className="mx-1 h-5 w-px bg-outline-soft" />
                <HeaderButton
                  icon={BellIcon}
                  label={`Notifications : ${NOTIFY[level].label.toLowerCase()}`}
                  aria-haspopup="menu"
                  onClick={(event) => bellMenu.current?.open(event.currentTarget, 'end')}
                />
                <Menu
                  ref={bellMenu}
                  label="Notifications du canal"
                  title="Vous notifier à propos de…"
                  items={(Object.keys(NOTIFY) as NotifyLevel[]).map((key) => ({
                    label: NOTIFY[key].label,
                    description: NOTIFY[key].description,
                    icon: NOTIFY[key].icon,
                    checked: level === key,
                    onSelect: () => setLevel(key),
                  }))}
                />
                <HeaderButton icon={Search} label="Rechercher dans la conversation" />
              </div>
            </header>

            <Timeline
              key={channelId}
              messages={streams[channelId] ?? []}
              firstUnreadId={unreadFrom[channelId]}
              renderProps={(message) => messageProps(message, false)}
            />

            <div className="shrink-0 px-6 pb-6">
              {scheduled
                .filter((item) => item.channelId === channelId)
                .map((item) => (
                  <div
                    key={item.id}
                    className="mb-2 flex items-center gap-3 rounded-md bg-surface-container px-4 py-2 text-label-sm transition-[opacity,translate] duration-280 ease-spring starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none [&_.icon]:size-4"
                  >
                    <Clock className="icon shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-ink-muted">
                      <span className="text-ink">Programmé {formatSchedule(item.at)}</span> ·{' '}
                      {item.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setScheduled((current) => current.filter((other) => other.id !== item.id));
                        setDrafts((current) => ({ ...current, [channelId]: item.text }));
                      }}
                      className="state-layer focus-ring shrink-0 rounded-sm px-2 py-1 text-label-sm text-primary"
                    >
                      Annuler
                    </button>
                  </div>
                ))}
              <Composer
                value={drafts[channelId] ?? ''}
                onValueChange={(text) =>
                  setDrafts((current) => ({ ...current, [channelId]: text }))
                }
                onSchedule={(text, at) => {
                  // The notice above the field confirms it: no toast on top of it.
                  setScheduled((current) => [...current, { id: nextId(), channelId, text, at }]);
                }}
                label={`Message dans ${channel?.kind === 'direct' ? channel.name : `#${channel?.name}`}`}
                placeholder={`Écrire à ${channel?.kind === 'direct' ? channel.name : `#${channel?.name}`}`}
                onSend={(text) => send(channelId, text)}
              />
            </div>
          </main>

          {threadRoot && threadId && (
            <aside
              aria-label="Fil de discussion"
              style={sideStyle}
              className="absolute inset-0 z-30 flex flex-col bg-surface transition-[opacity,translate] duration-280 ease-spring starting:translate-x-8 starting:opacity-0 motion-reduce:transition-none lg:relative lg:w-(--side-width) lg:shrink-0 lg:border-l lg:border-outline-soft"
            >
              <PanelResizer
                label="Redimensionner le panneau"
                className="hidden lg:block"
                value={Math.min(sideWidth, sideMax)}
                min={SIDE_MIN}
                max={sideMax}
                defaultValue={SIDE_DEFAULT}
                onChange={(width) => {
                  setSideWidth(width);
                  saveSideWidth(width);
                }}
              />
              <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-6">
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-title">Fil</h2>
                  <p className="truncate text-label-sm text-ink-muted">
                    {channel?.kind === 'direct' ? channel.name : `#${channel?.name}`}
                  </p>
                </div>
                <IconButton label="Fermer le fil" onClick={() => setThreadId(null)}>
                  <Xmark className="icon" aria-hidden="true" />
                </IconButton>
              </header>
              <Timeline
                key={threadId}
                messages={[threadRoot, ...(streams[`thread:${threadId}`] ?? [])]}
                renderProps={(message) => messageProps(message, true)}
                separatorAfterFirst={threadRoot.thread?.count ?? 0}
              />
              <div className="shrink-0 px-6 pb-6">
                <Composer
                  label="Répondre dans le fil"
                  placeholder="Répondre…"
                  onSend={(text) => send(`thread:${threadId}`, text)}
                />
              </div>
            </aside>
          )}

          {profile && (
            <aside
              key={profile.id}
              style={sideStyle}
              aria-label={`Profil ${ofName(profile.name)}`}
              className="absolute inset-0 z-30 flex flex-col bg-surface transition-[opacity,translate] duration-280 ease-spring starting:translate-x-8 starting:opacity-0 motion-reduce:transition-none lg:relative lg:w-(--side-width) lg:shrink-0 lg:border-l lg:border-outline-soft"
            >
              <PanelResizer
                label="Redimensionner le panneau"
                className="hidden lg:block"
                value={Math.min(sideWidth, sideMax)}
                min={SIDE_MIN}
                max={sideMax}
                defaultValue={SIDE_DEFAULT}
                onChange={(width) => {
                  setSideWidth(width);
                  saveSideWidth(width);
                }}
              />
              <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-6">
                <h2 className="min-w-0 flex-1 font-display text-title">Profil</h2>
                <IconButton label="Fermer le profil" onClick={() => setProfileId(null)}>
                  <Xmark className="icon" aria-hidden="true" />
                </IconButton>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <ProfileCard
                  person={profile}
                  self={profile.id === ME}
                  workspace="Slook Local"
                  onMessage={() => openDirect(profile.id)}
                />
              </div>
            </aside>
          )}
        </div>
      </div>

      <MembersDialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={channel?.kind === 'direct' ? 'Participants' : `Membres de ${labelOf(channel)}`}
        members={members}
        selfId={ME}
        onSelect={(member) => setProfileId(member.id)}
      />

      <PinnedPanel
        anchor={pinned.length > 0 ? pinnedAnchor : null}
        messages={pinned}
        authorOf={authorOf}
        onClose={() => setPinnedAnchor(null)}
        onJump={jumpTo}
        onUnpin={(id) => update(id, (message) => ({ ...message, pinnedBy: undefined }))}
      />

      <EmojiPicker
        anchor={picker?.anchor ?? null}
        onClose={() => setPicker(null)}
        onPick={(emoji) => {
          if (picker) update(picker.messageId, (message) => toggle(message, emoji));
        }}
      />

      <ForwardDialog
        open={forwarded !== undefined}
        onClose={() => setForwarding(null)}
        message={forwarded ?? null}
        author={forwarded ? authorOf(forwarded.authorId) : undefined}
        source={{ label: labelOf(channel), private: channel?.kind !== 'public' }}
        destinations={channels
          .filter((candidate) => candidate.id !== channelId)
          .map((candidate) => ({
            id: candidate.id,
            kind: candidate.kind,
            label: labelOf(candidate),
            members: (candidate.members ?? []).flatMap((id) => authorOf(id) ?? []),
          }))}
        onCopyLink={() => {
          if (forwarded) void navigator.clipboard?.writeText(`${location.href}#${forwarded.id}`);
        }}
        onForward={(destinationId, note) => {
          if (!forwarded?.text) return;
          const copy: ChatMessage = {
            id: nextId(),
            authorId: ME,
            text: note,
            sentAt: new Date(),
            reactions: [],
            forwarded: {
              authorId: forwarded.authorId,
              source: labelOf(channel),
              text: forwarded.text,
              sentAt: forwarded.sentAt,
            },
          };
          setStreams((current) => ({
            ...current,
            [destinationId]: [...(current[destinationId] ?? []), copy],
          }));
          const destination = channels.find((candidate) => candidate.id === destinationId);
          setToast({
            text: `Message transféré dans ${labelOf(destination)}`,
            channelId: destinationId,
          });
        }}
      />

      <Toast
        placement="bottom-28"
        message={toast?.text ?? null}
        action={
          toast?.channelId
            ? {
                label: 'Voir',
                onClick: () => {
                  setChannelId(toast.channelId);
                  setThreadId(null);
                  setToast(null);
                },
              }
            : undefined
        }
      />

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Supprimer le message"
        description="Le texte disparaît pour tout le monde. Le fil et ses réponses restent visibles."
      >
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" onClick={() => setDeleting(null)}>
            Annuler
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (deleting)
                update(deleting, (message) => ({
                  ...message,
                  text: null,
                  reactions: [],
                  pinnedBy: undefined,
                }));
              setDeleting(null);
            }}
          >
            Supprimer
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

type MessageHandlers = Omit<
  Parameters<typeof Message>[0],
  'message' | 'author' | 'own' | 'position' | 'authorOf'
>;

function Timeline({
  messages,
  firstUnreadId,
  renderProps,
  separatorAfterFirst,
}: {
  messages: ChatMessage[];
  firstUnreadId?: string;
  renderProps: (message: ChatMessage) => MessageHandlers;
  /** In a thread: a « N réponses » rule under the root message. */
  separatorAfterFirst?: number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const items = useMemo(() => {
    if (separatorAfterFirst === undefined) return buildTimeline(messages, { firstUnreadId });
    const [root, ...replies] = messages;
    const rootItems = root ? buildTimeline([root]) : [];
    const rootDay = rootItems.find((item) => item.kind === 'day');
    return {
      root: rootItems,
      // Replies of the same day as the root do not repeat its day label.
      replies: buildTimeline(replies).filter(
        (item, index) =>
          !(
            index === 0 &&
            item.kind === 'day' &&
            rootDay?.kind === 'day' &&
            item.label === rootDay.label
          ),
      ),
    };
  }, [messages, firstUnreadId, separatorAfterFirst]);

  const last = messages.at(-1);
  // Follow the conversation when the current user posts, and on first display.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll only when the last message changes
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && (last?.authorId === ME || element.dataset.ready !== 'true')) {
      element.scrollTop = element.scrollHeight;
      element.dataset.ready = 'true';
    }
  }, [last?.id]);

  const render = (list: ReturnType<typeof buildTimeline>) =>
    list.map((item) => {
      if (item.kind === 'day') return <DayDivider key={item.key} label={item.label} />;
      if (item.kind === 'unread') return <UnreadDivider key={item.key} />;
      const author = authorOf(item.authorId);
      const first = item.messages[0]?.message;
      if (!author || !first) return null;
      const own = author.id === ME;
      return (
        <MessageGroup key={item.key}>
          {item.messages.map(({ message, position }) => (
            <Message
              key={message.id}
              message={message}
              author={author}
              own={own}
              position={position}
              authorOf={authorOf}
              {...renderProps(message)}
            />
          ))}
        </MessageGroup>
      );
    });

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6">
      {messages.length === 0 ? (
        <div className="grid h-full place-content-center gap-2 text-center">
          <p className="font-display text-title-lg">Aucun message</p>
          <p className="text-ink-muted">Écrivez le premier message de cette conversation.</p>
        </div>
      ) : Array.isArray(items) ? (
        <ol aria-label="Messages" className="flex flex-col">
          {render(items)}
        </ol>
      ) : (
        <ol aria-label="Messages" className="flex flex-col">
          {render(items.root)}
          {(separatorAfterFirst ?? 0) > 0 && (
            <li className="flex items-center gap-3 py-3">
              <span className="text-label-sm text-ink-muted">
                {separatorAfterFirst === 1 ? '1 réponse' : `${separatorAfterFirst} réponses`}
              </span>
              <span className="h-px flex-1 bg-outline-soft" />
            </li>
          )}
          {render(items.replies)}
        </ol>
      )}
    </div>
  );
}

function Sidebar({
  channels,
  activeId,
  mutedOf,
  unreadOf,
  onSelect,
}: {
  channels: Channel[];
  activeId: string;
  mutedOf: (channel: Channel) => boolean;
  unreadOf: (channel: Channel) => number;
  onSelect: (id: string) => void;
}) {
  const account = useRef<MenuHandle>(null);
  const navigate = useNavigate();
  const me = authorOf(ME);

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(savedCollapsed);
  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = { ...current, [key]: !current[key] };
      saveCollapsed(next);
      return next;
    });

  const section = (
    key: string,
    title: string,
    icon: ComponentType<SVGProps<SVGSVGElement>>,
    list: Channel[],
    add: string,
  ) => {
    const isCollapsed = collapsed[key] ?? false;
    const hiddenUnread = list
      .filter((channel) => channel.id !== activeId && !mutedOf(channel))
      .reduce((total, channel) => total + unreadOf(channel), 0);
    return (
      <SidebarSection
        title={title}
        icon={icon}
        collapsed={isCollapsed}
        onToggle={() => toggle(key)}
        hiddenUnread={hiddenUnread}
        add={{ label: add, onClick: () => {} }}
        items={list.map((channel) => ({
          key: channel.id,
          keep: channel.id === activeId,
          node: (
            <ChannelItem
              kind={channel.kind}
              name={channel.name}
              members={(channel.members ?? []).flatMap((id) => authorOf(id) ?? [])}
              unread={unreadOf(channel)}
              muted={mutedOf(channel)}
              active={channel.id === activeId}
              onSelect={() => onSelect(channel.id)}
            />
          ),
        }))}
      />
    );
  };

  return (
    <nav
      aria-label="Conversations"
      className="hidden w-72 shrink-0 flex-col transition-[opacity,translate] duration-280 ease-spring starting:-translate-x-4 starting:opacity-0 motion-reduce:transition-none md:flex"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pt-2 pb-4">
        {section(
          'channels',
          'Canaux',
          ChannelsIcon,
          channels.filter((channel) => channel.kind !== 'direct'),
          'Ajouter un canal',
        )}
        {section(
          'directs',
          'Messages directs',
          ChatBubbleEmpty,
          channels.filter((channel) => channel.kind === 'direct'),
          'Nouveau message',
        )}
      </div>
      {me && (
        <div className="shrink-0 p-3">
          <button
            type="button"
            onClick={(event) => account.current?.open(event.currentTarget, 'start')}
            className="state-layer motion-shape focus-ring flex w-full items-center gap-3 rounded-md p-2 text-left enabled:active:rounded-sm"
          >
            <Avatar label="" seed={me.name} size="sm">
              {me.initials}
            </Avatar>
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-label text-ink">{me.name}</span>
              <span className="truncate text-label-sm text-ink-muted">Slook Local</span>
            </span>
            <svg className="icon text-ink-muted" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
            </svg>
          </button>
          <Menu
            ref={account}
            label="Compte"
            items={[
              { label: 'Mon compte', icon: UserCircle, onSelect: () => {} },
              { label: 'Passkeys', icon: Key, onSelect: () => {} },
              {
                label: 'Design system',
                icon: Palette,
                onSelect: () => navigate({ to: '/design' }),
              },
              'separator',
              { label: 'Se déconnecter', icon: LogOut, onSelect: () => {}, danger: true },
            ]}
          />
        </div>
      )}
    </nav>
  );
}

function TopBar() {
  const search = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(
    () =>
      document.documentElement.dataset.theme === 'dark' ||
      (document.documentElement.dataset.theme !== 'light' &&
        matchMedia('(prefers-color-scheme: dark)').matches),
  );

  // ⌘K or Ctrl+K focuses the global search from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function toggleTheme() {
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    setDark(!dark);
  }

  return (
    <header className="grid h-12 grid-cols-[1fr_minmax(0,28rem)_1fr] items-center gap-2 px-3">
      <div className="col-start-2 flex min-w-0 justify-center">
        <SearchField
          ref={search}
          size="sm"
          shortcut="⌘K"
          label="Rechercher dans Slook"
          placeholder="Rechercher"
          className="w-full max-w-md"
        />
      </div>
      <IconButton
        size="sm"
        className="justify-self-end"
        label={dark ? 'Passer en thème clair' : 'Passer en thème sombre'}
        onClick={toggleTheme}
      >
        {dark ? (
          <SunLight className="icon" aria-hidden="true" />
        ) : (
          <HalfMoon className="icon" aria-hidden="true" />
        )}
      </IconButton>
    </header>
  );
}
