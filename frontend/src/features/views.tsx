import { useQuery } from '@tanstack/react-query';
import { Bell, Bookmark, ChatLines, NavArrowLeft, Search } from 'iconoir-react';
import type { ComponentType, SVGProps } from 'react';
import { Chip, IconButton } from '#ui';
import { isDirect } from '../app/convert';
import { useSpace } from '../app/space';
import { ListBody, MessageList, ResultRow } from './lists';
import { useGo, type View, type ViewSearch } from './navigation';
import { openSearch } from './search';

const titles: Record<View, { title: string; icon: ComponentType<SVGProps<SVGSVGElement>> }> = {
  inbox: { title: 'Notifications', icon: Bell },
  following: { title: 'Fils suivis', icon: ChatLines },
  saved: { title: 'Enregistrés', icon: Bookmark },
  search: { title: 'Recherche', icon: Search },
};

/** A list in place of the conversation: what it shows is the page, not a side note. */
export function ViewPage({ view, search }: { view: View; search: ViewSearch }) {
  const go = useGo();
  const { title, icon: Icon } = titles[view];
  return (
    <main aria-label={title} className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-outline-soft px-3 sm:px-6">
        <IconButton
          label="Revenir aux conversations"
          className="md:hidden"
          onClick={() => void go.home()}
        >
          <NavArrowLeft className="icon" aria-hidden="true" />
        </IconButton>
        <Icon className="icon size-5 shrink-0 text-ink-muted" aria-hidden="true" />
        <h1 className="min-w-0 flex-1 truncate font-display text-title">
          {view === 'search' && search.q ? `Résultats pour « ${search.q} »` : title}
        </h1>
      </header>
      {view === 'search' ? <SearchResults search={search} /> : <MessageList kind={view} />}
    </main>
  );
}

function SearchResults({ search }: { search: ViewSearch }) {
  const { session, channels, people, me, labelOf } = useSpace();
  const go = useGo();
  const text = search.q?.trim() ?? '';
  const query = useQuery({
    queryKey: session.key('search', text, search.in ?? '', search.from ?? ''),
    queryFn: () => session.api.search(text, search.in, search.from),
    enabled: text !== '',
    staleTime: 0,
  });
  const place = channels?.find((channel) => channel.id === search.in);
  const author = people.find((person) => person.id === search.from);
  const change = (next: Partial<ViewSearch>) => void go.view('search', { ...search, ...next });
  const count = query.data?.length ?? 0;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-outline-soft px-3 py-2.5 sm:px-6">
        {place && (
          <Chip pressed onClick={() => change({ in: undefined })} title="Retirer ce filtre">
            Dans {isDirect(place) ? labelOf(place) : `#${place.title}`}
          </Chip>
        )}
        {author && author.id !== me?.id && (
          <Chip pressed onClick={() => change({ from: undefined })} title="Retirer ce filtre">
            De {author.name}
          </Chip>
        )}
        {me && (
          <Chip
            pressed={search.from === me.id}
            onClick={() => change({ from: search.from === me.id ? undefined : me.id })}
          >
            De moi
          </Chip>
        )}
        <Chip onClick={() => openSearch(search)}>Modifier la recherche</Chip>
        {query.isSuccess && (
          <p role="status" className="ml-auto text-label-sm text-ink-muted">
            {count === 0 ? 'Aucun résultat' : count === 1 ? '1 résultat' : `${count} résultats`}
          </p>
        )}
      </div>
      <ListBody
        pending={text !== '' && query.isPending}
        error={query.error}
        empty={
          text
            ? `Aucun message ne correspond à « ${text} »${place || author ? ' avec ces filtres' : ''}. La recherche porte sur des mots entiers.`
            : 'Saisissez un ou plusieurs mots dans le champ de recherche.'
        }
        count={count}
      >
        {query.data?.map((hit) => (
          <ResultRow
            key={`${hit.id}-${hit.page ?? ''}`}
            channel_id={hit.channel_id}
            message_id={hit.id}
            author_id={hit.author_id}
            text={hit.text}
            words={text}
            note={hit.page ? `(PDF, page ${hit.page})` : undefined}
            at={hit.created_at}
          />
        ))}
      </ListBody>
    </>
  );
}
