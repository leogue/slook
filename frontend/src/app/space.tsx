import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ChatAuthor } from '#ui';
import type { Channel, Member, Space } from './api';
import { pixelsToUrl } from './avatar';
import { initialsOf, isDirect, roleLabel } from './convert';
import { SpaceSession } from './session';

type SpaceValue = {
  session: SpaceSession;
  name: string;
  me: Member | undefined;
  members: Member[];
  people: ChatAuthor[];
  /** Always answers: someone who left keeps their messages under a neutral name. */
  authorOf: (id: string) => ChatAuthor;
  channels: Channel[] | undefined;
  nameOf: (channel: Channel) => string;
  /** « #produit » or « Alice Martin ». */
  labelOf: (channel: Channel | undefined) => string;
};
const Context = createContext<SpaceValue | null>(null);

export function useSpace(): SpaceValue {
  const value = useContext(Context);
  if (!value) throw new Error('Outside of a workspace');
  return value;
}

const none: never[] = [];

/** Give it a `key` made of the two identifiers: a workspace never reuses another's state. */
export function SpaceProvider({ space, children }: { space: Space; children: ReactNode }) {
  const cache = useQueryClient();
  const [session] = useState(() => new SpaceSession(space, cache));
  useEffect(() => {
    session.start();
    return () => session.stop();
  }, [session]);

  const workspace = useQuery({
    queryKey: session.key('workspace'),
    queryFn: () => session.api.workspace(),
  });
  const { data: members = none } = useQuery({
    queryKey: session.key('members'),
    queryFn: () => session.api.members(),
  });
  const { data: channels } = useQuery({
    queryKey: session.key('channels'),
    queryFn: () => session.api.channels(),
  });
  const pictures = useQueries({
    queries: members
      .filter((member) => member.has_avatar)
      .map((member) => ({
        queryKey: session.key('members', 'avatar', member.id),
        queryFn: async () => ({
          id: member.id,
          url: await pixelsToUrl(await session.api.avatar(member.id)),
        }),
      })),
    combine: (results) => results.flatMap((result) => result.data ?? []),
  });
  const presence = session.presence.use();

  const people = useMemo(
    () =>
      members.map(
        (member): ChatAuthor => ({
          id: member.id,
          name: member.display_name,
          kind: 'person',
          initials: initialsOf(member.display_name),
          role: roleLabel(member),
          status: member.status || undefined,
          fullName: [member.given_name, member.family_name].filter(Boolean).join(' ') || undefined,
          email: member.email || undefined,
          title: member.title || undefined,
          avatar: pictures.find((picture) => picture.id === member.id)?.url,
          presence: presence[member.id],
        }),
      ),
    [members, pictures, presence],
  );
  const byId = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const authorOf = useCallback(
    (id: string): ChatAuthor =>
      byId.get(id) ?? { id, name: 'Ancien membre', kind: 'person', initials: '?' },
    [byId],
  );
  const me = members.find((member) => member.self);

  const value = useMemo(() => {
    const nameOf = (channel: Channel) =>
      isDirect(channel)
        ? (channel.direct_members ?? [])
            .filter((id) => id !== me?.id)
            .map((id) => authorOf(id).name)
            .join(', ') || 'Discussion directe'
        : channel.title;
    return {
      session,
      name: workspace.data?.name ?? '',
      me,
      members,
      people,
      authorOf,
      channels,
      nameOf,
      labelOf: (channel: Channel | undefined) =>
        channel ? (isDirect(channel) ? nameOf(channel) : `#${channel.title}`) : '',
    };
  }, [session, workspace.data, me, members, people, authorOf, channels]);

  return <Context value={value}>{children}</Context>;
}
