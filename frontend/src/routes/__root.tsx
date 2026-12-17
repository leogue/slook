import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Link, Outlet } from '@tanstack/react-router';
import { buttonClass } from '#ui';

export type RouterContext = { queryClient: QueryClient };

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center gap-6 p-6">
      <h1 className="font-display text-headline">Page introuvable</h1>
      <p className="text-body-lg text-ink-muted">
        Cette adresse ne correspond à aucune page de Slook.
      </p>
      <Link to="/" className={buttonClass({ variant: 'tonal' })}>
        Revenir à l’accueil
      </Link>
    </main>
  );
}
