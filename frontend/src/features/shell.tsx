import { unwrap } from '@slook/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import {
  Bell,
  Bookmark,
  ChatBubbleEmpty,
  ChatLines,
  Folder,
  Group,
  HalfMoon,
  LogOut,
  Palette,
  Settings,
  Star,
  SunLight,
  UserCircle,
} from 'iconoir-react';
import {
  type ComponentType,
  type ReactNode,
  type SVGProps,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  Avatar,
  Button,
  ChannelItem,
  ChannelsIcon,
  Dialog,
  IconButton,
  Menu,
  type MenuHandle,
  type MenuItem,
  SearchField,
  SidebarSection,
  Toast,
} from '#ui';
import { api, type Channel } from '../app/api';
import { confirmation, login } from '../app/auth';
import { isDirect, kindOf } from '../app/convert';
import { Cancelled } from '../app/errors';
import { useSpace } from '../app/space';
import { applyTheme, isDark, theme } from '../app/theme';
import { toast, toastError, toasts } from '../app/toast';
import { AddChannelDialog, PeopleDialog } from './channel-dialogs';
import { type Panel, useGo } from './navigation';
import { Onboarding } from './onboarding';

/** Top bar, conversations and the inset panel holding the page. */
export function Shell({ children }: { children: ReactNode }) {
  const { session, channels } = useSpace();
  const { channel } = useParams({ strict: false });
  const navigate = useNavigate();
  const ended = session.ended.use();
  const unread = (channels ?? []).some((c) => c.joined && !c.muted && (c.unread ?? 0) > 0);

  useEffect(() => {
    if (ended === 401) {
      void navigate({ to: '/login', search: { next: location.pathname } });
    } else if (ended !== null) {
      toast('Vous n’avez plus accès à cet espace.');
      void navigate({ to: '/' });
    }
  }, [ended, navigate]);
  useEffect(() => {
    document.title = unread ? '• Slook' : 'Slook';
  }, [unread]);

  return (
    <div className="grid h-dvh grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden bg-surface-container">
      <TopBar />
      <ConnectionNotice />
      <div className="flex min-h-0">
        <Sidebar alone={channel === undefined} />
        {/* The content sits in an inset panel, on top of the app background. */}
        <div className="relative flex min-w-0 flex-1 overflow-hidden border-t border-outline-soft bg-surface md:rounded-tl-md md:border-l">
          {children}
        </div>
      </div>
      <ConfirmIdentity />
      <Onboarding />
      <AppToast />
    </div>
  );
}

export function AppToast() {
  const current = toasts.use();
  return (
    <Toast
      placement="bottom-28"
      message={current?.text ?? null}
      action={
        current?.action && {
          label: current.action.label,
          onClick: () => {
            current.action?.onClick();
            toasts.set(null);
          },
        }
      }
    />
  );
}

/** Only after a moment: a short cut repairs itself before it is worth reading. */
function ConnectionNotice() {
  const state = useSpace().session.connection.use();
  const [shown, setShown] = useState(false);
  const online = state === 'online';
  useEffect(() => {
    if (online) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), 4000);
    return () => clearTimeout(timer);
  }, [online]);
  return (
    <div role="status">
      {shown && !online && (
        <p className="bg-warning-container px-4 py-1.5 text-center text-label-sm text-on-warning-container">
          Connexion interrompue. Nouvelle tentative en cours…
        </p>
      )}
    </div>
  );
}

/** Asked by the server before a sensitive action. A click is required to start WebAuthn. */
export function ConfirmIdentity() {
  const pending = confirmation.use();
  const [busy, setBusy] = useState(false);
  const settle = (action: (c: NonNullable<typeof pending>) => void) => {
    const current = confirmation.get();
    confirmation.set(null);
    if (current) action(current);
  };
  return (
    <Dialog
      open={pending !== null}
      onClose={() => settle((current) => current.reject(new Cancelled()))}
      busy={busy}
      title="Confirmez votre identité"
      description="Cette action est sensible. Utilisez votre passkey pour continuer ; la confirmation vaut cinq minutes."
    >
      <div className="mt-8 flex justify-end gap-2">
        <Button
          variant="text"
          disabled={busy}
          onClick={() => settle((current) => current.reject(new Cancelled()))}
        >
          Annuler
        </Button>
        <Button
          data-autofocus
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await login();
              settle((current) => current.resolve());
            } catch (error) {
              toastError(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          Utiliser ma passkey
        </Button>
      </div>
    </Dialog>
  );
}

function TopBar() {
  const go = useGo();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  theme.use();
  const dark = isDark();

  // ⌘K or Ctrl+K focuses the search from anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        field.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <header className="grid h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 md:grid-cols-[1fr_minmax(0,28rem)_1fr]">
      <SpaceSwitcher />
      <search className="flex min-w-0 justify-center">
        <form
          className="w-full max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) void go.panel({ panel: 'search', q: query.trim().slice(0, 256) });
          }}
        >
          <SearchField
            ref={field}
            size="sm"
            shortcut="⌘K"
            label="Rechercher dans les messages"
            placeholder="Rechercher"
            maxLength={256}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </form>
      </search>
      <IconButton
        size="sm"
        className="justify-self-end md:col-start-3"
        label={dark ? 'Passer en thème clair' : 'Passer en thème sombre'}
        onClick={() => applyTheme(dark ? 'light' : 'dark')}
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

const COLLAPSED_KEY = 'slook.sidebar.collapsed';
function savedCollapsed(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}');
    return value && typeof value === 'object' ? (value as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function Sidebar({ alone }: { alone: boolean }) {
  const { session, channels = [], nameOf, me, people } = useSpace();
  const { channel: activeId } = useParams({ strict: false });
  const go = useGo();
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const [adding, setAdding] = useState(false);
  const [writing, setWriting] = useState(false);
  const inbox = useQuery({
    queryKey: session.key('inbox', 'count'),
    queryFn: () => session.api.inbox(),
  });
  const waiting = inbox.data?.items.length ?? 0;

  const toggle = (key: string) =>
    setCollapsed((current) => {
      const next = { ...current, [key]: !current[key] };
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        // A preference only.
      }
      return next;
    });

  const mine = channels
    // A public channel being read without taking part stays visible while it is open.
    .filter((channel) => (channel.joined && !channel.archived) || channel.id === activeId)
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'fr'));
  const favorites = mine.filter((channel) => channel.favorite);
  const rest = mine.filter((channel) => !channel.favorite);
  const sections = [...new Set(rest.flatMap((channel) => channel.section || []))].sort((a, b) =>
    a.localeCompare(b, 'fr'),
  );

  const section = (
    key: string,
    title: string,
    icon: Icon,
    list: Channel[],
    add?: { label: string; onClick: () => void },
  ) => (
    <SidebarSection
      key={key}
      title={title}
      icon={icon}
      collapsed={collapsed[key] ?? false}
      onToggle={() => toggle(key)}
      hiddenUnread={list
        .filter((channel) => channel.id !== activeId && !channel.muted)
        .reduce((total, channel) => total + (channel.unread ?? 0), 0)}
      add={add}
      items={list.map((channel) => ({
        key: channel.id,
        keep: channel.id === activeId,
        node: (
          <ChannelItem
            kind={kindOf(channel)}
            name={nameOf(channel)}
            members={people.filter(
              (person) => person.id !== me?.id && channel.direct_members?.includes(person.id),
            )}
            unread={channel.unread ?? 0}
            muted={channel.muted ?? false}
            active={channel.id === activeId}
            onSelect={() => void go.channel(channel.id)}
          />
        ),
      }))}
    />
  );
  const shortcut = (panel: Panel, label: string, Icon: Icon, count = 0) => (
    <li>
      <button
        type="button"
        onClick={() => void go.panel({ panel })}
        className="state-layer motion-shape focus-ring flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-body text-ink enabled:active:rounded-xs"
      >
        <Icon className="icon size-[18px] text-ink-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count > 0 && (
          <span className="grid h-5 min-w-5 place-items-center rounded-pill bg-primary px-1.5 text-label-sm text-on-primary tabular-nums">
            <span className="sr-only">, non lues : </span>
            {inbox.data?.next ? `${count}+` : count}
          </span>
        )}
      </button>
    </li>
  );

  return (
    <nav
      aria-label="Conversations"
      className={`${alone ? 'flex w-full' : 'hidden'} shrink-0 flex-col transition-[opacity,translate] duration-280 ease-spring starting:-translate-x-4 starting:opacity-0 motion-reduce:transition-none md:flex md:w-72`}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pt-2 pb-4">
        <ul>
          {shortcut('inbox', 'Notifications', Bell, waiting)}
          {shortcut('following', 'Fils suivis', ChatLines)}
          {shortcut('saved', 'Enregistrés', Bookmark)}
        </ul>
        {favorites.length > 0 && section('favorites', 'Favoris', Star, favorites)}
        {sections.map((name) =>
          section(
            `section:${name}`,
            name,
            Folder,
            rest.filter((channel) => channel.section === name),
          ),
        )}
        {section(
          'channels',
          'Canaux',
          ChannelsIcon,
          rest.filter((channel) => !channel.section && !isDirect(channel)),
          { label: 'Ajouter un canal', onClick: () => setAdding(true) },
        )}
        {section(
          'directs',
          'Messages directs',
          ChatBubbleEmpty,
          rest.filter((channel) => !channel.section && isDirect(channel)),
          { label: 'Nouveau message', onClick: () => setWriting(true) },
        )}
      </div>
      <Account />
      <AddChannelDialog open={adding} onClose={() => setAdding(false)} />
      <PeopleDialog
        open={writing}
        onClose={() => setWriting(false)}
        title="Nouveau message"
        description="Choisissez une à neuf personnes. Le même groupe retrouve la même discussion."
        people={people.filter((person) => person.id !== me?.id)}
        max={9}
        submitLabel="Écrire"
        onSubmit={async (ids) => {
          const { id } = await session.api.openDirect(ids);
          await session.cache.invalidateQueries({ queryKey: session.key('channels') });
          await go.channel(id);
        }}
      />
    </nav>
  );
}

export const myWorkspaces = {
  queryKey: ['workspaces'],
  queryFn: async () => (await unwrap(api.GET('/v1/me/workspaces'))).items,
};

/** The organization and the workspace in use; the others in one click. */
function SpaceSwitcher() {
  const { session, name } = useSpace();
  const navigate = useNavigate();
  const menu = useRef<MenuHandle>(null);
  const { data: spaces = [] } = useQuery(myWorkspaces);
  const current = spaces.find((space) => space.id === session.space.workspace);
  const many = new Set(spaces.map((space) => space.org_id)).size > 1;
  const items: MenuItem[] = spaces.map((space) => ({
    label: space.name,
    description: many || space.name !== space.org_name ? space.org_name : undefined,
    checked: space.id === session.space.workspace,
    onSelect: () =>
      void navigate({
        to: '/w/$org/$workspace',
        params: { org: space.org_id, workspace: space.id },
      }),
  }));
  const label = name || current?.name || '';
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-label={`Espace : ${label}. Changer d’espace`}
        onClick={(event) => menu.current?.open(event.currentTarget, 'start')}
        className="state-layer motion-shape focus-ring flex h-9 max-w-64 min-w-0 items-center gap-2 justify-self-start rounded-sm pr-2 pl-1 text-left enabled:active:rounded-xs"
      >
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-xs bg-primary text-label text-on-primary"
        >
          {[...label][0]?.toLocaleUpperCase('fr') ?? '·'}
        </span>
        <span className="hidden min-w-0 flex-col sm:flex">
          <span className="truncate text-label text-ink">{label}</span>
          {current && current.org_name !== label && (
            <span className="truncate text-label-sm text-ink-muted">{current.org_name}</span>
          )}
        </span>
        <svg className="icon size-4 shrink-0 text-ink-muted" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
        </svg>
      </button>
      <Menu ref={menu} label="Changer d’espace" title="Vos espaces" items={items} />
    </>
  );
}

function Account() {
  const { session, me, name, authorOf } = useSpace();
  const menu = useRef<MenuHandle>(null);
  const go = useGo();
  const navigate = useNavigate();
  const cache = useQueryClient();
  if (!me) return null;
  const person = authorOf(me.id);

  async function signOut() {
    try {
      await unwrap(api.POST('/v1/auth/logout'));
    } catch (error) {
      toastError(error);
      return;
    }
    session.stop();
    await navigate({ to: '/login' });
    // Nothing read in this session stays in memory.
    cache.clear();
  }

  const items: MenuItem[] = [
    {
      label: 'Mon profil',
      icon: UserCircle,
      onSelect: () => void go.panel({ panel: 'profile', person: me.id }),
    },
    { label: 'Réglages', icon: Settings, onSelect: () => void go.settings() },
    ...(me.role === 'member'
      ? []
      : [{ label: 'Équipe', icon: Group, onSelect: () => void go.team() }]),
    ...(import.meta.env.DEV
      ? [
          {
            label: 'Design system',
            icon: Palette,
            onSelect: () => void navigate({ to: '/design' }),
          },
        ]
      : []),
    'separator',
    { label: 'Se déconnecter', icon: LogOut, danger: true, onSelect: () => void signOut() },
  ];

  return (
    <div className="shrink-0 p-3">
      <button
        type="button"
        aria-haspopup="menu"
        onClick={(event) => menu.current?.open(event.currentTarget, 'start')}
        className="state-layer motion-shape focus-ring flex w-full items-center gap-3 rounded-md p-2 text-left enabled:active:rounded-sm"
      >
        <Avatar label="" seed={person.name} src={person.avatar} size="sm">
          {person.initials}
        </Avatar>
        <span className="grid min-w-0 flex-1">
          <span className="truncate text-label text-ink">{person.name}</span>
          <span className="truncate text-label-sm text-ink-muted">{name}</span>
        </span>
        <svg className="icon text-ink-muted" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
        </svg>
      </button>
      <Menu ref={menu} label="Compte" items={items} />
    </div>
  );
}
