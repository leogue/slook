import { useNavigate, useParams } from '@tanstack/react-router';
import { useMemo } from 'react';

export const panels = ['inbox', 'saved', 'following', 'search', 'profile', 'details'] as const;
export type Panel = (typeof panels)[number];
/** One side panel at a time: a thread, or one of the others. */
export type ChannelSearch = {
  thread?: string;
  panel?: Panel;
  person?: string;
  q?: string;
  /** Message to show and highlight. */
  message?: string;
};

const text = (value: unknown) =>
  typeof value === 'string' && value && value.length <= 256 ? value : undefined;

export function readChannelSearch(search: Record<string, unknown>): ChannelSearch {
  const panel = panels.find((name) => name === search.panel);
  return {
    thread: panel ? undefined : text(search.thread),
    panel,
    person: panel === 'profile' ? text(search.person) : undefined,
    q: panel === 'search' ? text(search.q) : undefined,
    message: text(search.message),
  };
}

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
