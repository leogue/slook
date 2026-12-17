import type { UseQueryResult } from '@tanstack/react-query';
import { NavArrowLeft } from 'iconoir-react';
import { type ReactNode, useState } from 'react';
import { Button, IconButton } from '#ui';
import { login } from '../app/auth';
import { describeError, isCode } from '../app/errors';
import { toastError } from '../app/toast';
import { useGo } from './navigation';

/** Page inside the workspace, next to the conversations. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  const go = useGo();
  return (
    <main className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid max-w-2xl gap-10 px-6 pt-4 pb-16">
        <header className="flex items-center gap-2">
          <IconButton label="Revenir aux conversations" onClick={() => void go.home()}>
            <NavArrowLeft className="icon" aria-hidden="true" />
          </IconButton>
          <h1 className="font-display text-headline">{title}</h1>
        </header>
        {children}
      </div>
    </main>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h2 className="font-display text-title-lg">{title}</h2>
        {description && <p className="text-ink-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** A line of a list, its actions on the right. */
export function Row({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-outline-soft py-3 last:border-b-0">
      <div className="flex min-w-0 flex-1 items-center gap-3">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
    </li>
  );
}

/**
 * Content of a query. Some lists are only given after a recent passkey check: offer it in
 * place, the browser requires a click before asking for the passkey.
 */
export function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  if (query.data !== undefined) return children(query.data);
  if (isCode(query.error, 'recent_authentication_required')) {
    return (
      <Button
        variant="tonal"
        className="justify-self-start"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await login();
            await query.refetch();
          } catch (error) {
            toastError(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        Afficher avec ma passkey
      </Button>
    );
  }
  return (
    <p role={query.isError ? 'alert' : 'status'} className="text-ink-muted">
      {query.isError ? describeError(query.error) : 'Chargement…'}
    </p>
  );
}
