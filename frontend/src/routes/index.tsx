import { createFileRoute, Link } from '@tanstack/react-router';
import { buttonClass, Card } from '#ui';

export const Route = createFileRoute('/')({
  component: Home,
});

function Home() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl content-center gap-8 p-6">
      <Card variant="hero">
        <h1 className="font-display text-display">Slook</h1>
        <p className="mt-4 max-w-xl text-body-lg">
          Client en cours d’initialisation. Aucune fonctionnalité n’est encore reliée au serveur.
        </p>
      </Card>
      <Link to="/design" className={buttonClass({ variant: 'outlined' })}>
        Voir le design system
      </Link>
    </main>
  );
}
