import { unwrap } from '@slook/client';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { Button } from '#ui';
import { api } from '../app/api';
import { describeError, isCode } from '../app/errors';
import { lastSpace } from '../features/last-visit';
import { copy } from '../features/message-row';
import { AppToast, myWorkspaces } from '../features/shell';

export const Route = createFileRoute('/')({ component: Home });

/** Opens the last workspace used here, or the only one. */
function Home() {
  const spaces = useQuery({ ...myWorkspaces, staleTime: 0 });
  if (isCode(spaces.error, 'unauthenticated')) return <Navigate to="/login" />;
  if (spaces.isError) {
    return (
      <Centered title="Slook ne répond pas">
        <p className="text-ink-muted">{describeError(spaces.error)}</p>
        <Button variant="tonal" onClick={() => void spaces.refetch()}>
          Réessayer
        </Button>
      </Centered>
    );
  }
  if (!spaces.data)
    return (
      <p role="status" className="sr-only">
        Chargement…
      </p>
    );
  const space =
    spaces.data.find((candidate) => `${candidate.org_id}/${candidate.id}` === lastSpace()) ??
    spaces.data[0];
  if (space) {
    return (
      <Navigate
        to="/w/$org/$workspace"
        params={{ org: space.org_id, workspace: space.id }}
        replace
      />
    );
  }
  return <WaitingForApproval onRetry={() => void spaces.refetch()} />;
}

/** A passkey alone opens nothing: an administrator checks who holds it. */
function WaitingForApproval({ onRetry }: { onRetry: () => void }) {
  const me = useQuery({ queryKey: ['me'], queryFn: () => unwrap(api.GET('/v1/me')) });
  return (
    <Centered title="En attente d’approbation">
      <p className="text-ink-muted">
        Votre passkey fonctionne. Transmettez cet identifiant à la personne qui vous a invité, par
        un moyen où elle vous reconnaît. Elle pourra alors ouvrir votre accès.
      </p>
      <code className="rounded-md bg-surface-container px-4 py-3 font-mono text-body break-all">
        {me.data?.account_id ?? '…'}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => copy(me.data?.account_id ?? '', 'Identifiant copié')}>
          Copier l’identifiant
        </Button>
        <Button variant="text" onClick={onRetry}>
          Vérifier mon accès
        </Button>
      </div>
      <AppToast />
    </Centered>
  );
}

function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center justify-items-start gap-6 p-6">
      <h1 className="font-display text-headline">{title}</h1>
      {children}
    </main>
  );
}
