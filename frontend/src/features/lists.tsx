import { type InfiniteData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Avatar, Button, formatDay, formatTime } from '#ui';
import type { Schemas } from '../app/api';
import { describeError } from '../app/errors';
import { useSpace } from '../app/space';
import { useGo } from './navigation';

const reasons: Record<Schemas['Notification']['reason'], string> = {
  direct: 'vous a écrit',
  reply: 'a répondu à votre message',
  mention: 'vous a mentionné',
  thread: 'a répondu dans un fil suivi',
  channel: 'a prévenu tout le canal',
  message: 'a publié un message',
};

/** Inbox, saved messages and followed threads: same rows, same « load more ». */
export function MessageList({ kind }: { kind: 'inbox' | 'saved' | 'following' }) {
  const { session } = useSpace();
  const { api } = session;
  const query = useInfiniteQuery({
    queryKey: session.key(kind),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      if (kind === 'inbox') {
        const page = await api.inbox(pageParam);
        return { next: page.next, rows: page.items.map((n) => ({ ...n, text: undefined })) };
      }
      const page = kind === 'saved' ? await api.saved(pageParam) : await api.following(pageParam);
      const rows = page.items.map((item) => ({
        channel_id: item.channel_id,
        message_id: 'message_id' in item ? item.message_id : item.id,
        author_id: item.author_id,
        text: item.text,
      }));
      return { next: page.next, rows };
    },
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const rows = (query.data as InfiniteData<{ rows: Row[] }> | undefined)?.pages.flatMap(
    (page) => page.rows,
  );
  return (
    <ListBody
      pending={query.isPending}
      error={query.error}
      empty={
        {
          inbox: 'Vous êtes à jour. Les messages directs, mentions et réponses arrivent ici.',
          saved: 'Aucun message enregistré. Enregistrez un message depuis son menu « ⋯ ».',
          following: 'Aucun fil suivi. Suivez un fil depuis son en-tête.',
        }[kind]
      }
      count={rows?.length ?? 0}
    >
      {rows?.map((row) =>
        row.text === undefined ? (
          <NotificationRow key={row.message_id} row={row} />
        ) : (
          <ResultRow key={row.message_id} {...row} text={row.text} />
        ),
      )}
      {query.hasNextPage && (
        <li className="p-3 text-center">
          <Button
            variant="text"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            Afficher la suite
          </Button>
        </li>
      )}
    </ListBody>
  );
}

type Row = {
  channel_id: string;
  message_id: string;
  author_id?: string;
  text?: string;
  reason?: Schemas['Notification']['reason'];
};

/** A notification carries no text: read the message under the reader's current rights. */
function NotificationRow({ row }: { row: Row }) {
  const { session } = useSpace();
  const { data, isError } = useQuery({
    queryKey: session.key('inbox', 'message', row.message_id),
    queryFn: () => session.api.message(row.channel_id, row.message_id),
  });
  return (
    <ResultRow
      channel_id={row.channel_id}
      message_id={row.message_id}
      author_id={data?.author_id}
      note={row.reason && reasons[row.reason]}
      text={data?.text ?? (isError ? 'Ce message n’est plus accessible.' : '…')}
      at={data?.created_at}
    />
  );
}

export function ResultRow({
  channel_id,
  message_id,
  author_id,
  text,
  note,
  at,
}: {
  channel_id: string;
  message_id: string;
  author_id?: string;
  text: string;
  note?: string;
  at?: string;
}) {
  const { authorOf, channels, labelOf } = useSpace();
  const go = useGo();
  const author = author_id ? authorOf(author_id) : undefined;
  const date = at ? new Date(at) : undefined;
  return (
    <li>
      <button
        type="button"
        onClick={() => void go.channel(channel_id, { message: message_id })}
        className="state-layer focus-ring flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left"
      >
        <Avatar label="" seed={author?.name} src={author?.avatar} size="sm" className="mt-0.5">
          {author?.initials}
        </Avatar>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate text-label text-ink">
            {author?.name ?? '…'}
            {note && <span className="font-normal text-ink-muted"> {note}</span>}
          </span>
          <span className="line-clamp-3 text-body break-words whitespace-pre-wrap text-ink">
            {text}
          </span>
          <span className="truncate text-label-sm text-ink-muted">
            {labelOf(channels?.find((channel) => channel.id === channel_id))}
            {date && ` · ${formatDay(date)}, ${formatTime(date)}`}
          </span>
        </span>
      </button>
    </li>
  );
}

export function SearchResults({ q }: { q: string }) {
  const { session } = useSpace();
  const text = q.trim();
  const query = useQuery({
    queryKey: session.key('search', text),
    queryFn: () => session.api.search(text),
    enabled: text !== '',
    staleTime: 0,
  });
  return (
    <ListBody
      pending={text !== '' && query.isPending}
      error={query.error}
      empty={
        text
          ? `Aucun message ne correspond à « ${text} ». La recherche porte sur des mots entiers.`
          : 'Saisissez un ou plusieurs mots dans le champ de recherche.'
      }
      count={query.data?.length ?? 0}
    >
      {query.data?.map((hit) => (
        <ResultRow
          key={`${hit.id}-${hit.page ?? ''}`}
          channel_id={hit.channel_id}
          message_id={hit.id}
          author_id={hit.author_id}
          text={hit.text}
          note={hit.page ? `(PDF, page ${hit.page})` : undefined}
          at={hit.created_at}
        />
      ))}
    </ListBody>
  );
}

function ListBody({
  pending,
  error,
  empty,
  count,
  children,
}: {
  pending: boolean;
  error: unknown;
  empty: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {error ? (
        <p role="alert" className="px-3 py-8 text-center text-ink-muted">
          {describeError(error)}
        </p>
      ) : pending ? (
        <p role="status" className="px-3 py-8 text-center text-ink-muted">
          Chargement…
        </p>
      ) : count === 0 ? (
        <p className="px-3 py-8 text-center text-ink-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">{children}</ul>
      )}
    </div>
  );
}
