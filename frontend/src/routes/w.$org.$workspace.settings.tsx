import { unwrap } from '@slook/client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { type FormEvent, useRef, useState } from 'react';
import { Avatar, Badge, Button, formatDay, formatTime, Select, Switch, TextField } from '#ui';
import { api, type Member, type Schemas } from '../app/api';
import { recent, registerPasskey } from '../app/auth';
import { imageToPixels } from '../app/avatar';
import { useSpace } from '../app/space';
import { applyTheme, type Theme, theme } from '../app/theme';
import { toast, toastError } from '../app/toast';
import { Loaded, Page, Row, Section } from '../features/page';

export const Route = createFileRoute('/w/$org/$workspace/settings')({ component: SettingsPage });

function SettingsPage() {
  const { me } = useSpace();
  return (
    <Page title="Réglages">
      {me && <ProfileSection key={me.id} me={me} />}
      <NotificationSection />
      <Section title="Apparence">
        <Select
          label="Thème"
          className="max-w-xs"
          value={theme.use()}
          onValueChange={(value) => applyTheme(value as Theme)}
          options={[
            { value: 'system', label: 'Comme l’appareil' },
            { value: 'light', label: 'Clair' },
            { value: 'dark', label: 'Sombre' },
          ]}
        />
      </Section>
      <SecuritySection />
    </Page>
  );
}

function ProfileSection({ me }: { me: Member }) {
  const { session, authorOf } = useSpace();
  const person = authorOf(me.id);
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(me.display_name);
  const [status, setStatus] = useState(me.status);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      session.refresh('members');
      toast(done);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Profil" description="Visible par les membres de cet espace.">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar label="" seed={person.name} src={person.avatar} size="xl">
          {person.initials}
        </Avatar>
        <input
          ref={picker}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp"
          aria-label="Photo de profil"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            void (async () => {
              const pixels = await imageToPixels(file).catch(() => null);
              if (!pixels) toast('Cette image ne peut pas être lue. Choisissez-en une autre.');
              else await run(() => session.api.uploadAvatar(pixels), 'Photo mise à jour');
            })();
          }}
        />
        <Button variant="tonal" disabled={busy} onClick={() => picker.current?.click()}>
          Choisir une photo
        </Button>
        {me.has_avatar && (
          <Button
            variant="text"
            disabled={busy}
            onClick={() => void run(() => session.api.deleteAvatar(), 'Photo retirée')}
          >
            Retirer
          </Button>
        )}
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(
            () => session.api.profile({ display_name: name.trim(), status: status.trim() }),
            'Profil mis à jour',
          );
        }}
      >
        <TextField
          label="Nom affiché"
          value={name}
          maxLength={100}
          required
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Statut"
          placeholder="En déplacement jusqu’à jeudi"
          value={status}
          maxLength={100}
          onChange={(event) => setStatus(event.target.value)}
        />
        <Button
          type="submit"
          className="justify-self-start"
          disabled={
            busy || !name.trim() || (name.trim() === me.display_name && status.trim() === me.status)
          }
        >
          Enregistrer
        </Button>
      </form>
    </Section>
  );
}

const pauses = [
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 heure' },
  { value: '240', label: '4 heures' },
  { value: '1440', label: '24 heures' },
];

function NotificationSection() {
  const { session } = useSpace();
  const query = useQuery({
    queryKey: session.key('preferences'),
    queryFn: () => session.api.preferences(),
  });
  return (
    <Section
      title="Notifications"
      description="Les messages directs et les mentions arrivent toujours, sauf en sourdine."
    >
      <Loaded query={query}>{(data) => <NotificationFields data={data} />}</Loaded>
      <BrowserNotifications />
    </Section>
  );
}

function NotificationFields({ data }: { data: Schemas['Preferences'] }) {
  const { session } = useSpace();
  const [hours, setHours] = useState(
    data.quiet_hours ?? {
      from: '19:00',
      to: '08:00',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  );
  const set = (body: Parameters<typeof session.api.setPreferences>[0]) =>
    session.api
      .setPreferences(body)
      .then((next) => session.cache.setQueryData(session.key('preferences'), next), toastError);
  const until = data.snooze_until ? new Date(data.snooze_until) : null;
  const paused = until !== null && until > new Date();
  const toggles = [
    ['replies', 'Réponses à mes messages'],
    ['threads', 'Réponses dans les fils que je suis'],
    ['channel_mentions', 'Mentions de tout le canal'],
    ['show_presence', 'Montrer aux autres quand je suis en ligne'],
  ] as const;

  return (
    <div className="grid justify-items-start gap-4">
      {toggles.map(([key, label]) => (
        <Switch
          key={key}
          checked={data[key]}
          onChange={(event) => void set({ [key]: event.target.checked })}
        >
          {label}
        </Switch>
      ))}
      <Switch
        checked={data.quiet_hours !== null}
        onChange={(event) => void set({ quiet_hours: event.target.checked ? hours : null })}
      >
        Ne pas déranger la nuit
      </Switch>
      {data.quiet_hours && (
        <div className="flex gap-4 pl-16">
          {(['from', 'to'] as const).map((edge) => (
            <TextField
              key={edge}
              type="time"
              label={edge === 'from' ? 'De' : 'À'}
              value={hours[edge]}
              onChange={(event) => setHours({ ...hours, [edge]: event.target.value })}
              onBlur={() => hours.from && hours.to && void set({ quiet_hours: hours })}
            />
          ))}
        </div>
      )}
      {paused ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>
            En pause jusqu’au {formatDay(until).toLowerCase()}, {formatTime(until)}
          </span>
          <Button variant="text" onClick={() => void set({ snooze_minutes: 0 })}>
            Reprendre
          </Button>
        </div>
      ) : (
        <Select
          label="Mettre en pause pendant"
          placeholder="Choisir une durée"
          className="w-64"
          value=""
          options={pauses}
          onValueChange={(value) => void set({ snooze_minutes: Number(value) })}
        />
      )}
    </div>
  );
}

/** The browser's own permission; the text of a message never appears there. */
function BrowserNotifications() {
  const supported = typeof Notification !== 'undefined';
  const [state, setState] = useState(supported ? Notification.permission : 'denied');
  if (!supported) return null;
  return state === 'default' ? (
    <Button
      variant="tonal"
      className="justify-self-start"
      onClick={() => void Notification.requestPermission().then(setState)}
    >
      Autoriser les notifications du navigateur
    </Button>
  ) : (
    <p className="text-ink-muted">
      {state === 'granted'
        ? 'Les notifications du navigateur sont autorisées quand Slook est ouvert en arrière-plan.'
        : 'Les notifications du navigateur sont bloquées. Modifiez l’autorisation du site pour les recevoir.'}
    </p>
  );
}

const day = (value: string) => `${formatDay(new Date(value))}, ${formatTime(new Date(value))}`;
const events: Record<Schemas['SecurityEvent']['kind'], string> = {
  key_added: 'Passkey ajoutée',
  key_revoked: 'Passkey supprimée',
  login: 'Connexion',
  logout: 'Déconnexion',
  logout_all: 'Déconnexion de tous les appareils',
  session_revoked: 'Session fermée',
};

function SecuritySection() {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const passkeys = useQuery({
    queryKey: ['me', 'passkeys'],
    queryFn: async () => (await unwrap(api.GET('/v1/me/passkeys'))).items,
    staleTime: 0,
  });
  const sessions = useQuery({
    queryKey: ['me', 'sessions'],
    queryFn: async () => (await unwrap(api.GET('/v1/me/sessions'))).items,
    staleTime: 0,
  });
  const history = useQuery({
    queryKey: ['me', 'events'],
    queryFn: async () => (await unwrap(api.GET('/v1/me/security-events'))).items,
    staleTime: 0,
  });

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await recent(action);
      toast(done);
    } catch (error) {
      toastError(error);
    } finally {
      void cache.invalidateQueries({ queryKey: ['me'] });
    }
  }

  return (
    <>
      <Section
        title="Passkeys"
        description="Ajoutez-en une seconde : sans passkey, un administrateur devra vous inviter de nouveau."
      >
        <Loaded query={passkeys}>
          {(items) => (
            <ul>
              {items.map((passkey, index) => (
                <Row
                  key={passkey.id}
                  actions={
                    items.length > 1 && (
                      <Button
                        size="sm"
                        variant="text"
                        onClick={() =>
                          void run(
                            () =>
                              unwrap(
                                api.DELETE('/v1/me/passkeys/{id}', {
                                  params: { path: { id: passkey.id } },
                                }),
                              ),
                            'Passkey supprimée',
                          )
                        }
                      >
                        Supprimer
                      </Button>
                    )
                  }
                >
                  Passkey {index + 1}
                  {sessions.data?.some((s) => s.current && s.passkey_id === passkey.id) && (
                    <Badge tone="primary">Utilisée ici</Badge>
                  )}
                </Row>
              ))}
            </ul>
          )}
        </Loaded>
        <Button
          variant="tonal"
          className="justify-self-start"
          onClick={() => void run(() => registerPasskey(), 'Passkey ajoutée')}
        >
          Ajouter une passkey
        </Button>
      </Section>
      <Section title="Sessions ouvertes">
        <Loaded query={sessions}>
          {(items) => (
            <ul>
              {items.map((open) => (
                <Row
                  key={open.id}
                  actions={
                    !open.current && (
                      <Button
                        size="sm"
                        variant="text"
                        onClick={() =>
                          void run(
                            () =>
                              unwrap(
                                api.DELETE('/v1/me/sessions/{id}', {
                                  params: { path: { id: open.id } },
                                }),
                              ),
                            'Session fermée',
                          )
                        }
                      >
                        Fermer
                      </Button>
                    )
                  }
                >
                  <span className="grid">
                    Ouverte : {day(open.issued_at)}
                    <span className="text-label-sm text-ink-muted">
                      Dernière activité : {day(open.last_used_at)}
                    </span>
                  </span>
                  {open.current && <Badge tone="primary">Cet appareil</Badge>}
                </Row>
              ))}
            </ul>
          )}
        </Loaded>
        <Button
          variant="outlined"
          className="justify-self-start"
          onClick={async () => {
            try {
              await recent(() => unwrap(api.POST('/v1/auth/logout-all')));
              await navigate({ to: '/login' });
              cache.clear();
            } catch (error) {
              toastError(error);
            }
          }}
        >
          Se déconnecter de tous les appareils
        </Button>
      </Section>
      <Section title="Activité récente du compte">
        <Loaded query={history}>
          {(items) => (
            <ul>
              {items.slice(0, 10).map((event) => (
                <Row key={`${event.occurred_at}${event.kind}`}>
                  <span className="flex-1">{events[event.kind]}</span>
                  <span className="text-label-sm text-ink-muted">{day(event.occurred_at)}</span>
                </Row>
              ))}
            </ul>
          )}
        </Loaded>
      </Section>
    </>
  );
}
