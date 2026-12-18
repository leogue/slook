import { useNavigate, useParams } from '@tanstack/react-router';
import { useMemo } from 'react';

/** Beside a conversation: what goes with it. */
export const panels = ['profile', 'details'] as const;
export type Panel = (typeof panels)[number];
/** One side panel at a time: a thread, or one of the others. */
export type ChannelSearch = {
  thread?: string;
  panel?: Panel;
  person?: string;
  /** Message to show and highlight. */
  message?: string;
};

/** Lists that take the place of the conversation. */
export const views = ['inbox', 'following', 'saved', 'search'] as const;
export type View = (typeof views)[number];
/** A search: words, and optionally one conversation (`in`) and one author (`from`). */
export type ViewSearch = { q?: string; in?: string; from?: string };

const text = (value: unknown) =>
  typeof value === 'string' && value && value.length <= 256 ? value : undefined;

export function readChannelSearch(search: Record<string, unknown>): ChannelSearch {
  const panel = panels.find((name) => name === search.panel);
  return {
    thread: panel ? undefined : text(search.thread),
    panel,
    person: panel === 'profile' ? text(search.person) : undefined,
    message: text(search.message),
  };
}

const id = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined;

export function readViewSearch(search: Record<string, unknown>): ViewSearch {
  return { q: text(search.q), in: id(search.in), from: id(search.from) };
}
export const isView = (value: unknown): value is View => views.some((name) => name === value);

export function useGo() {
  const navigate = useNavigate();
  const { org = '', workspace = '', channel } = useParams({ strict: false });
  return useMemo(() => {
    const params = { org, workspace };
    /** `replace`: a step the Back button must not stop at. */
    const toChannel = (id: string, search: ChannelSearch = {}, replace = false) =>
      navigate({
        replace,
        to: '/w/$org/$workspace/c/$channel',
        params: { ...params, channel: id },
        search,
      });
    return {
      home: () => navigate({ to: '/w/$org/$workspace', params }),
      settings: () => navigate({ to: '/w/$org/$workspace/settings', params }),
      team: () => navigate({ to: '/w/$org/$workspace/team', params }),
      /** Notifications, threads, saved messages or a search, in place of the conversation. */
      view: (view: View, search: ViewSearch = {}) =>
        navigate({ to: '/w/$org/$workspace/v/$view', params: { ...params, view }, search }),
      channel: toChannel,
      /** Opens or closes the side panel next to the current conversation. */
      panel: (search: ChannelSearch) => {
        if (channel) return toChannel(channel, search);
        return navigate({ to: '/w/$org/$workspace', params, search });
      },
    };
  }, [navigate, org, workspace, channel]);
}

export function linkTo(org: string, workspace: string, channel: string, message?: string) {
  const path = `/w/${org}/${workspace}/c/${channel}`;
  return `${location.origin}${path}${message ? `?message=${message}` : ''}`;
}
