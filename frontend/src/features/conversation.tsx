import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  AtSign,
  Bell,
  BellOff,
  Eye,
  EyeClosed,
  Group,
  InfoCircle,
  NavArrowLeft,
  Pin,
} from 'iconoir-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  HeaderButton,
  IconButton,
  MembersDialog,
  Menu,
  type MenuHandle,
  Message,
  ofName,
  PinnedPanel,
  ProfileCard,
  Tooltip,
} from '#ui';
import type { ApiMessage, Channel } from '../app/api';
import { recent } from '../app/auth';
import { initialsOf, isDirect, outgoingToChat, toChatMessage } from '../app/convert';
import { describeError } from '../app/errors';
import type { SpaceSession } from '../app/session';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { DropOverlay, useFileDrop } from './attachment';
import { ChannelDetails } from './channel-details';
import { PeopleDialog } from './channel-dialogs';
import { useMemberActions } from './channel-members';
import { useHandles } from './groups';
import { MessageList, SearchResults } from './lists';
import { MessageBox, type MessageBoxHandle, ReadOnlyNotice } from './message-box';
import { MessageDialogs, MessageRow } from './message-row';
import { type ChannelSearch, useGo } from './navigation';
import { SidePanel } from './side-panel';
import { Timeline } from './timeline';

/** Messages of the server, then those on their way, as one list to display. */
function useDisplayed(channel: Channel, messages: ApiMessage[], thread?: string) {
  const { session, authorOf, me } = useSpace();
  const outbox = session.outbox.use();
  const handles = useHandles();
  return useMemo(() => {
    const byId = new Map(messages.map((message) => [message.id, message]));
    const waiting = outbox.filter(
      (entry) =>
        entry.channel === channel.id && entry.thread === thread && !byId.has(entry.id ?? ''),
    );
    return {
      byId,
      views: [
        ...messages.map((message) => toChatMessage(message, authorOf, handles)),
        ...waiting.map((entry) => outgoingToChat(entry, me?.id ?? '')),
      ],
    };
  }, [channel.id, messages, outbox, thread, authorOf, me?.id, handles]);
}

function Waiting({
  view,
  position,
  session,
}: {
  view: Parameters<typeof Message>[0]['message'];
  position: 'single' | 'first' | 'middle' | 'last';
  session: SpaceSession;
}) {
  const { authorOf } = useSpace();
  return (
    <Message
      message={view}
      author={authorOf(view.authorId)}
      own
      position={position}
      onToggleReaction={() => {}}
      onPickReaction={() => {}}
      onRetry={() => session.retry(view.id)}
      onDiscard={() => session.discard(view.id)}
    />
  );
}

export function Conversation({ channel, search }: { channel: Channel; search: ChannelSearch }) {
  const { session, me, labelOf } = useSpace();
  const go = useGo();
  const label = labelOf(channel);
  const history = useInfiniteQuery({
    queryKey: session.key('history', channel.id),
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => session.loadHistory(channel.id, pageParam),
    getNextPageParam: (page) => page.next ?? undefined,
    // The change log keeps this copy up to date.
    staleTime: Number.POSITIVE_INFINITY,
  });
  const loaded = history.isSuccess;
  useEffect(() => {
    if (loaded) session.follow(channel.id);
  }, [loaded, session, channel.id]);

  const messages = useMemo(
    () => (history.data?.pages ?? []).flatMap((page) => page.items).reverse(),
    [history.data],
  );
  const { views, byId } = useDisplayed(channel, messages);
  const older = () => {
    if (history.hasNextPage && !history.isFetching) void history.fetchNextPage();
  };

  // Where the reader had stopped when opening the conversation; it does not move after.
  const [readAt] = useState(channel.read_seq);
  const firstUnreadId = messages.find(
    (message) => readAt !== null && message.seq > readAt && message.author_id !== me?.id,
  )?.id;
  const [atBottom, setAtBottom] = useState(true);
  useMarkRead(channel, loaded && atBottom && !search.message);

  const target = search.thread ? undefined : search.message;
  useEffect(() => {
    if (!target || !loaded) return;
    if (messages.some((message) => message.id === target)) return;
    let current = true;
    session.api.message(channel.id, target).then(
      (message) => {
        if (!current) return;
        if (message.thread === null) {
          void go.channel(channel.id, { thread: message.thread_id, message: target }, true);
        } else if (history.hasNextPage) {
          if (!history.isFetching) void history.fetchNextPage();
        }
      },
      () => {
        if (!current) return;
        toast('Ce message n’existe plus ou vous n’y avez plus accès.');
        void go.channel(channel.id, {}, true);
      },
    );
    return () => {
      current = false;
    };
  }, [target, loaded, messages, history, session, channel.id, go]);

  const box = useRef<MessageBoxHandle>(null);
  const canAttach = channel.joined && channel.can_post;
  const drop = useFileDrop((files) => box.current?.attach(files));

  return (
    <>
      <main className="relative flex min-w-0 flex-1 flex-col" {...(canAttach ? drop.handlers : {})}>
        {drop.over && <DropOverlay label={`Déposer pour joindre à ${label}`} />}
        <ChannelHeader channel={channel} />
        {history.isPending ? (
          <p role="status" className="grid flex-1 place-content-center text-ink-muted">
            Chargement…
          </p>
        ) : history.isError ? (
          <div role="alert" className="grid flex-1 place-content-center justify-items-center gap-4">
            <p className="text-ink-muted">{describeError(history.error)}</p>
            <Button variant="tonal" onClick={() => void history.refetch()}>
              Réessayer
            </Button>
          </div>
        ) : (
          <Timeline
            messages={views}
            self={me?.id}
            firstUnreadId={firstUnreadId}
            target={target}
            onTargetShown={() =>
              void go.channel(channel.id, { ...search, message: undefined }, true)
            }
            onReachTop={older}
            onBottomChange={setAtBottom}
            top={
              history.isFetchingNextPage && (
                <p role="status" className="py-2 text-center text-label-sm text-ink-muted">
                  Chargement des messages précédents…
                </p>
              )
            }
            empty={
              <div className="grid h-full place-content-center gap-2 text-center">
                <p className="font-display text-title-lg">Aucun message</p>
                <p className="text-ink-muted">Écrivez le premier message de cette conversation.</p>
              </div>
            }
          >
            {({ message: view, position }) => {
              const message = byId.get(view.id);
              return message ? (
                <MessageRow
                  key={view.id}
                  channel={channel}
                  message={message}
                  view={view}
                  position={position}
                />
              ) : (
                <Waiting key={view.id} view={view} position={position} session={session} />
              );
            }}
          </Timeline>
        )}
        {channel.joined && channel.can_post ? (
          <MessageBox
            ref={box}
            channel={channel}
            label={`Message dans ${label}`}
            placeholder={`Écrire à ${label}`}
          />
        ) : (
          <ReadOnlyNotice channel={channel} />
        )}
      </main>
      {search.thread ? (
        <ThreadPanel
          key={search.thread}
          channel={channel}
          thread={search.thread}
          target={search.message}
        />
      ) : (
        <Panel search={search} channel={channel} />
      )}
      <MessageDialogs />
    </>
  );
}

/** Reading means: at the bottom, with the page in front. */
function useMarkRead(channel: Channel, reading: boolean) {
  const { session } = useSpace();
  const sent = useRef(0);
  useEffect(() => {
    const mark = () => {
      const { joined, last_seq, read_seq } = channel;
      if (!reading || !joined || document.visibilityState !== 'visible') return;
      if (last_seq <= Math.max(read_seq ?? 0, sent.current)) return;
      sent.current = last_seq;
      // The server's own signal then refreshes the counters on every device.
      session.api.readState(channel.id, { read_seq: last_seq }).then(
        () => {
          session.refresh('channels');
          session.refresh('inbox');
        },
        () => {
          sent.current = 0;
        },
      );
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [channel, reading, session]);
}

type Level = 'all' | 'relevant' | 'muted';
const levels = {
  all: {
    label: 'Tous les nouveaux messages',
    description: 'Chaque message publié dans cette conversation.',
    done: 'tous les nouveaux messages',
    icon: Bell,
  },
  relevant: {
    label: 'Ce qui vous concerne',
    description: 'Mentions, réponses à vos messages et fils suivis.',
    done: 'ce qui vous concerne',
    icon: AtSign,
  },
  muted: {
    label: 'Mettre en sourdine',
    description: 'Aucune notification. La conversation reste dans la liste, atténuée.',
    done: 'en sourdine',
    icon: BellOff,
  },
} as const;

function ChannelHeader({ channel }: { channel: Channel }) {
  const { session, labelOf, people, authorOf, me } = useSpace();
  const { api } = session;
  const go = useGo();
  const bell = useRef<MenuHandle>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pinsAnchor, setPinsAnchor] = useState<HTMLElement | null>(null);
  const direct = isDirect(channel);
  const label = labelOf(channel);

  const participants = useQuery({
    queryKey: session.key('participants', channel.id),
    queryFn: () => api.participants(channel.id),
    enabled: channel.joined,
  });
  const members = (participants.data ?? []).map((person) => ({
    ...authorOf(person.id),
    name: person.display_name,
    initials: initialsOf(person.display_name),
    kind: person.kind === 'agent' ? ('agent' as const) : ('person' as const),
    role: person.creator ? 'Propriétaire' : person.manager ? 'Gestion du canal' : undefined,
  }));
  const pins = useQuery({
    queryKey: session.key('pins', channel.id),
    queryFn: () => api.pins(channel.id),
  });
  // The list gives no date: complete it when the panel opens.
  const pinned = useQuery({
    queryKey: session.key('pins', channel.id, 'messages'),
    queryFn: async () =>
      (
        await Promise.allSettled((pins.data ?? []).map((pin) => api.message(channel.id, pin.id)))
      ).flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
    enabled: pinsAnchor !== null && pins.isSuccess,
    staleTime: 0,
  });

  const level: Level = channel.muted ? 'muted' : channel.alerts === 'all' ? 'all' : 'relevant';
  const choices: Level[] = direct ? ['relevant', 'muted'] : ['all', 'relevant', 'muted'];
  const wording = (key: Level) =>
    direct && key === 'relevant' ? { ...levels.all, done: 'notifications actives' } : levels[key];
  async function setLevel(next: Level) {
    try {
      if ((next === 'muted') !== Boolean(channel.muted)) {
        await api.readState(channel.id, { muted: next === 'muted' });
      }
      if (next !== 'muted' && next !== channel.alerts) {
        await api.channelPreferences(channel.id, { alerts: next });
      }
      session.refresh('channels');
      toast(`${label} : ${wording(next).done}`);
    } catch (error) {
      toastError(error);
    }
  }

  const manages = channel.role === 'owner' || channel.role === 'manager';
  const roles = useMemberActions(channel, participants.data);
  const outside = people.filter((person) => !members.some((member) => member.id === person.id));

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-3 sm:px-6">
      <IconButton
        label="Revenir aux conversations"
        className="md:hidden"
        onClick={() => void go.home()}
      >
        <NavArrowLeft className="icon" aria-hidden="true" />
      </IconButton>
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-title">
          {direct ? label : `# ${channel.title}`}
        </h1>
        {channel.topic && <p className="truncate text-label-sm text-ink-muted">{channel.topic}</p>}
      </div>
      <div className="flex items-center gap-1">
        {channel.joined && participants.isSuccess && (
          <HeaderButton
            icon={Group}
            count={members.length}
            label={`Membres : ${members.length}`}
            aria-haspopup="dialog"
            onClick={() => setMembersOpen(true)}
          />
        )}
        {(pins.data?.length ?? 0) > 0 && (
          <HeaderButton
            icon={Pin}
            count={pins.data?.length}
            label={`Messages épinglés : ${pins.data?.length}`}
            aria-expanded={pinsAnchor !== null}
            onClick={(event) => setPinsAnchor(pinsAnchor ? null : event.currentTarget)}
          />
        )}
        {channel.joined && (
          <>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-outline-soft" />
            <HeaderButton
              icon={wording(level).icon}
              label={`Notifications : ${wording(level).label.toLowerCase()}`}
              aria-haspopup="menu"
              onClick={(event) => bell.current?.open(event.currentTarget, 'end')}
            />
            <Menu
              ref={bell}
              label="Notifications de la conversation"
              title="Vous notifier à propos de…"
              items={choices.map((key) => ({
                label: wording(key).label,
                description: wording(key).description,
                icon: wording(key).icon,
                checked: level === key,
                onSelect: () => void setLevel(key),
              }))}
            />
          </>
        )}
        {!direct && (
          <HeaderButton
            icon={InfoCircle}
            label="Détails du canal"
            onClick={() => void go.panel({ panel: 'details' })}
          />
        )}
      </div>

      <MembersDialog
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={direct ? 'Participants' : `Membres de ${label}`}
        members={members}
        selfId={me?.id}
        onSelect={(member) => void go.panel({ panel: 'profile', person: member.id })}
        actionsFor={roles.actionsFor}
      >
        {manages && !channel.archived && (
          <Button
            variant="tonal"
            className="justify-self-start"
            onClick={() => {
              setMembersOpen(false);
              setAdding(true);
            }}
          >
            Ajouter des membres
          </Button>
        )}
      </MembersDialog>
      {roles.dialog}
      <PeopleDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={`Ajouter à ${label}`}
        description="Les personnes ajoutées lisent aussi les messages déjà publiés."
        people={outside}
        max={20}
        submitLabel="Ajouter"
        onSubmit={async (ids) => {
          for (const id of ids) await recent(() => api.addParticipant(channel.id, id));
          session.refresh('participants', channel.id);
          toast(ids.length === 1 ? 'Personne ajoutée' : `${ids.length} personnes ajoutées`);
        }}
      />
      <PinnedPanel
        anchor={pins.data?.length ? pinsAnchor : null}
        messages={(pinned.data ?? []).map((message) => toChatMessage(message, authorOf))}
        authorOf={authorOf}
        onClose={() => setPinsAnchor(null)}
        onJump={(id) => void go.channel(channel.id, { message: id })}
        onUnpin={
          channel.joined && !channel.archived
            ? (id) =>
                void api
                  .pin(channel.id, id, false)
                  .then(() => session.sync(channel.id))
                  .catch(toastError)
            : undefined
        }
      />
    </header>
  );
}

function ThreadPanel({
  channel,
  thread,
  target,
}: {
  channel: Channel;
  thread: string;
  target?: string;
}) {
  const { session, labelOf, me } = useSpace();
  const go = useGo();
  const query = useQuery({
    queryKey: session.key('thread', channel.id, thread),
    queryFn: () => session.loadThread(channel.id, thread),
    staleTime: 0,
  });
  const { views, byId } = useDisplayed(channel, query.data ?? [], thread);
  const state = useQuery({
    queryKey: session.key('following', 'state', channel.id, thread),
    queryFn: () => session.api.thread(channel.id, thread),
    enabled: channel.joined,
  });
  const following = state.data?.following ?? false;
  const box = useRef<MessageBoxHandle>(null);
  const canAttach = channel.joined && channel.can_post;
  const drop = useFileDrop((files) => box.current?.attach(files));

  return (
    <SidePanel
      title="Fil"
      subtitle={labelOf(channel)}
      label="Fil de discussion"
      closeLabel="Fermer le fil"
      onClose={() => void go.panel({})}
      actions={
        channel.joined &&
        state.isSuccess && (
          <Tooltip
            side="bottom"
            align="end"
            content={
              following
                ? 'Vous êtes notifié de chaque nouvelle réponse. Ce fil figure dans « Fils suivis », en haut de la barre latérale.'
                : 'Être notifié de chaque nouvelle réponse. Le fil s’ajoute à « Fils suivis », en haut de la barre latérale.'
            }
          >
            <Button
              size="sm"
              variant="text"
              aria-pressed={following}
              onClick={() =>
                void session.api
                  .follow(channel.id, thread, !following)
                  .then(() => session.refresh('following'))
                  .catch(toastError)
              }
            >
              {following ? (
                <EyeClosed className="icon" aria-hidden="true" />
              ) : (
                <Eye className="icon" aria-hidden="true" />
              )}
              {following ? 'Ne plus suivre' : 'Suivre ce fil'}
            </Button>
          </Tooltip>
        )
      }
    >
      <div className="relative flex min-h-0 flex-1 flex-col" {...(canAttach ? drop.handlers : {})}>
        {drop.over && <DropOverlay label="Déposer pour joindre au fil" />}
        {query.isPending ? (
          <p role="status" className="grid flex-1 place-content-center text-ink-muted">
            Chargement…
          </p>
        ) : query.isError ? (
          <p role="alert" className="grid flex-1 place-content-center p-6 text-ink-muted">
            {describeError(query.error)}
          </p>
        ) : (
          <Timeline
            messages={views}
            self={me?.id}
            target={target}
            onTargetShown={() => void go.channel(channel.id, { thread }, true)}
            separatorAfterFirst={Math.max(0, views.length - 1)}
          >
            {({ message: view, position }) => {
              const message = byId.get(view.id);
              return message ? (
                <MessageRow
                  key={view.id}
                  channel={channel}
                  message={message}
                  view={view}
                  position={position}
                  inThread
                />
              ) : (
                <Waiting key={view.id} view={view} position={position} session={session} />
              );
            }}
          </Timeline>
        )}
        {channel.joined && channel.can_post && (
          <MessageBox
            ref={box}
            channel={channel}
            thread={thread}
            label="Répondre dans le fil"
            placeholder="Répondre…"
          />
        )}
      </div>
    </SidePanel>
  );
}

/** Panels that do not depend on a thread; `channel` is absent on the workspace's home. */
export function Panel({ search, channel }: { search: ChannelSearch; channel?: Channel }) {
  const { session, authorOf, me, name } = useSpace();
  const go = useGo();
  const close = () => void go.panel({});
  switch (search.panel) {
    case 'inbox':
      return (
        <SidePanel title="Notifications" closeLabel="Fermer les notifications" onClose={close}>
          <MessageList kind="inbox" />
        </SidePanel>
      );
    case 'saved':
      return (
        <SidePanel title="Enregistrés" closeLabel="Fermer les enregistrés" onClose={close}>
          <MessageList kind="saved" />
        </SidePanel>
      );
    case 'following':
      return (
        <SidePanel title="Fils suivis" closeLabel="Fermer les fils suivis" onClose={close}>
          <MessageList kind="following" />
        </SidePanel>
      );
    case 'search':
      return (
        <SidePanel
          title="Recherche"
          subtitle={search.q}
          closeLabel="Fermer la recherche"
          onClose={close}
        >
          <SearchResults q={search.q ?? ''} />
        </SidePanel>
      );
    case 'details':
      return channel && !isDirect(channel) ? (
        <SidePanel
          title="Détails du canal"
          subtitle={`#${channel.title}`}
          closeLabel="Fermer les détails"
          onClose={close}
        >
          <ChannelDetails key={channel.settings_version} channel={channel} />
        </SidePanel>
      ) : null;
    case 'profile': {
      const person = authorOf(search.person ?? me?.id ?? '');
      return (
        <SidePanel
          key={person.id}
          title="Profil"
          label={`Profil ${ofName(person.name)}`}
          closeLabel="Fermer le profil"
          onClose={close}
        >
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ProfileCard
              person={person}
              self={person.id === me?.id}
              workspace={name}
              onMessage={
                // Someone who left cannot be written to.
                person.role
                  ? () =>
                      void session.api
                        .openDirect([person.id])
                        .then(async ({ id }) => {
                          await session.cache.invalidateQueries({
                            queryKey: session.key('channels'),
                          });
                          await go.channel(id);
                        })
                        .catch(toastError)
                  : undefined
              }
            />
          </div>
        </SidePanel>
      );
    }
    default:
      return null;
  }
}
