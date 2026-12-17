import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { Button } from '#ui';
import { useSpace } from '../app/space';
import { Conversation } from '../features/conversation';
import { rememberChannel } from '../features/last-visit';
import { readChannelSearch, useGo } from '../features/navigation';

export const Route = createFileRoute('/w/$org/$workspace/c/$channel')({
  validateSearch: readChannelSearch,
  component: ChannelPage,
});

function ChannelPage() {
  const { workspace, channel: id } = Route.useParams();
  const search = Route.useSearch();
  const { channels } = useSpace();
  const go = useGo();
  const channel = channels?.find((candidate) => candidate.id === id);
  const found = channel !== undefined;
  useEffect(() => {
    if (found) rememberChannel(workspace, id);
  }, [found, workspace, id]);

  if (channel) return <Conversation key={channel.id} channel={channel} search={search} />;
  return (
    <main className="grid flex-1 place-content-center justify-items-center gap-4 p-6 text-center">
      {channels ? (
        <>
          <h1 className="font-display text-title-lg">Conversation introuvable</h1>
          <p className="text-ink-muted">Elle n’existe plus ou vous n’y avez pas accès.</p>
          <Button variant="tonal" onClick={() => void go.home()}>
            Revenir aux conversations
          </Button>
        </>
      ) : (
        <p role="status" className="text-ink-muted">
          Chargement…
        </p>
      )}
    </main>
  );
}
