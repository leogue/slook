import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { Alert, Button, TextField } from '#ui';
import { login, passkeysSupported, registerPasskey } from '../app/auth';
import { Cancelled, describeError, isCode } from '../app/errors';
import { safeNext } from '../app/query';
import { rememberName } from '../features/onboarding';

export const Route = createFileRoute('/login')({
  validateSearch: (search): { next?: string } => ({ next: safeNext(search.next) }),
  component: LoginPage,
});

function LoginPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const cache = useQueryClient();
  const [enrolling, setEnrolling] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [registered, setRegistered] = useState(false);
  const supported = passkeysSupported();

  async function attempt(action: () => Promise<void>, refused: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      if (cause instanceof Cancelled) setError('Aucune passkey utilisée. Réessayez.');
      else setError(isCode(cause, 'unauthenticated') ? refused : describeError(cause));
    } finally {
      setBusy(false);
    }
  }
  const signIn = () =>
    attempt(async () => {
      await login();
      // Another person may have used this tab before.
      cache.clear();
      if (next) router.history.push(next);
      else await navigate({ to: '/' });
    }, 'Cette passkey n’est pas reconnue par Slook.');
  const enroll = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      await registerPasskey(code.trim(), `${name.trim()} · Slook`);
      rememberName(name.trim());
      setCode('');
      setEnrolling(false);
      setRegistered(true);
    }, 'Ce code est expiré ou déjà utilisé. Demandez-en un autre.');
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center gap-8 p-6">
      <header className="grid gap-3">
        <h1 className="font-display text-headline">
          {enrolling ? 'Créer votre passkey' : 'Connexion à Slook'}
        </h1>
        <p className="text-body-lg text-ink-muted">
          {enrolling
            ? 'Saisissez le code d’invitation reçu. Il ne sert qu’une fois.'
            : 'Votre passkey remplace le mot de passe. Aucun identifiant à saisir.'}
        </p>
      </header>
      {!supported && (
        <Alert tone="warning">
          Ce navigateur ne prend pas en charge les passkeys. Mettez-le à jour ou utilisez-en un
          autre.
        </Alert>
      )}
      {registered && (
        <Alert tone="success">Votre passkey est créée. Utilisez-la pour vous connecter.</Alert>
      )}
      {error && <Alert>{error}</Alert>}
      {enrolling ? (
        <form onSubmit={enroll} className="grid gap-6">
          <TextField
            label="Prénom et nom"
            help="Affiché par votre appareil pour reconnaître cette passkey, puis proposé pour votre profil."
            value={name}
            autoComplete="name"
            maxLength={55}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <TextField
            label="Code d’invitation"
            value={code}
            autoComplete="off"
            spellCheck={false}
            required
            onChange={(event) => setCode(event.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="lg"
              disabled={busy || !supported || !code.trim() || !name.trim()}
            >
              Créer ma passkey
            </Button>
            <Button variant="text" disabled={busy} onClick={() => setEnrolling(false)}>
              Retour
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid justify-items-start gap-4">
          <Button size="lg" disabled={busy || !supported} onClick={() => void signIn()}>
            Se connecter avec une passkey
          </Button>
          <Button
            variant="text"
            disabled={busy}
            onClick={() => {
              setError(undefined);
              setRegistered(false);
              setEnrolling(true);
            }}
          >
            J’ai un code d’invitation
          </Button>
        </div>
      )}
    </main>
  );
}
