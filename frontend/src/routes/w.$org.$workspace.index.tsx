import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useSpace } from '../app/space';
import { Panel } from '../features/conversation';
import { lastChannel } from '../features/last-visit';
import { readChannelSearch, useGo } from '../features/navigation';

export const Route = createFileRoute('/w/$org/$workspace/')({
  validateSearch: readChannelSearch,
  component: SpaceHome,
});

function SpaceHome() {
  const { workspace } = Route.useParams();
  const search = Route.useSearch();
  const { channels } = useSpace();
  const go = useGo();
  const joined = channels?.filter((channel) => channel.joined && !channel.archived);
  const next = joined?.find((channel) => channel.id === lastChannel(workspace)) ?? joined?.[0];

  useEffect(() => {
    // On a small screen, this page is the list of conversations.
    if (next && !search.panel && matchMedia('(min-width: 48rem)').matches) {
      void go.channel(next.id, {}, true);
    }
  }, [next, search.panel, go]);

  return (
    <div className={search.panel ? 'contents' : 'hidden flex-1 md:flex'}>
      <main className="hidden flex-1 place-content-center gap-2 p-6 text-center md:grid">
        {channels && !next && (
          <>
            <h1 className="font-display text-title-lg">Bienvenue dans Slook</h1>
            <p className="text-ink-muted">
              Ajoutez un canal ou écrivez à quelqu’un depuis la barre latérale.
            </p>
          </>
        )}
      </main>
      {search.panel && (
        <div className="fixed inset-0 z-40 flex bg-surface md:static md:contents">
          <Panel search={search} />
        </div>
      )}
    </div>
  );
}
