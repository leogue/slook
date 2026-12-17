import { Hashtag } from 'iconoir-react';
import { type FormEvent, useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  ButtonGroup,
  type ChatAuthor,
  Checkbox,
  Dialog,
  SearchField,
  Segment,
  TextField,
} from '#ui';
import { useSpace } from '../app/space';
import { toastError } from '../app/toast';
import { useGo } from './navigation';

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');

/** Join a public channel, or create one. */
export function AddChannelDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, channels = [], me } = useSpace();
  const go = useGo();
  const [mode, setMode] = useState<'join' | 'create'>('join');
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const available = channels.filter(
    (channel) =>
      !channel.joined &&
      !channel.archived &&
      channel.kind === 'public_channel' &&
      fold(channel.title).includes(fold(query.trim())),
  );
  const creating = mode === 'create' && !me?.guest;

  async function open_(action: () => Promise<string>) {
    setBusy(true);
    try {
      const id = await action();
      await session.cache.invalidateQueries({ queryKey: session.key('channels') });
      setTitle('');
      setQuery('');
      onClose();
      void go.channel(id);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }
  const create = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim()) {
      void open_(async () => (await session.api.createChannel(title.trim(), isPrivate)).id);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} busy={busy} title="Ajouter un canal" closeLabel="Fermer">
      <div className="mt-6 grid gap-5">
        {!me?.guest && (
          <ButtonGroup label="Que voulez-vous faire">
            <Segment pressed={!creating} onClick={() => setMode('join')}>
              Rejoindre
            </Segment>
            <Segment pressed={creating} onClick={() => setMode('create')}>
              Créer
            </Segment>
          </ButtonGroup>
        )}
        {creating ? (
          <form onSubmit={create} className="grid gap-5">
            <TextField
              label="Nom du canal"
              value={title}
              maxLength={100}
              required
              onChange={(event) => setTitle(event.target.value)}
            />
            <Checkbox checked={isPrivate} onChange={(event) => setPrivate(event.target.checked)}>
              <span>
                Canal privé
                <span className="block text-label-sm text-ink-muted">
                  Seules les personnes ajoutées le voient, administrateurs compris.
                </span>
              </span>
            </Checkbox>
            <div className="flex justify-end">
              <Button type="submit" disabled={busy || !title.trim()}>
                Créer le canal
              </Button>
            </div>
          </form>
        ) : (
          <div className="grid gap-3">
            <SearchField
              label="Rechercher un canal public"
              placeholder="Rechercher un canal public"
              size="sm"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <ul className="-mx-2 flex max-h-72 flex-col overflow-y-auto">
              {available.map((channel) => (
                <li key={channel.id} className="flex items-center gap-3 rounded-md px-2 py-2">
                  <Hashtag className="icon text-ink-muted" aria-hidden="true" />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-body-lg">{channel.title}</span>
                    {channel.topic && (
                      <span className="truncate text-label-sm text-ink-muted">{channel.topic}</span>
                    )}
                  </span>
                  <Button
                    size="sm"
                    variant="tonal"
                    disabled={busy}
                    aria-label={`Rejoindre ${channel.title}`}
                    onClick={() =>
                      void open_(async () => {
                        await session.api.join(channel.id);
                        return channel.id;
                      })
                    }
                  >
                    Rejoindre
                  </Button>
                </li>
              ))}
            </ul>
            {available.length === 0 && (
              <p className="py-4 text-center text-ink-muted">
                {query.trim()
                  ? `Aucun canal ne correspond à « ${query.trim()} ».`
                  : 'Vous participez déjà à tous les canaux publics.'}
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Choose people: a direct conversation, or new members of a channel. */
export function PeopleDialog({
  open,
  onClose,
  title,
  description,
  people,
  max,
  submitLabel,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  people: ChatAuthor[];
  max: number;
  submitLabel: string;
  onSubmit: (ids: string[]) => Promise<unknown>;
}) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const shown = people.filter((person) => fold(person.name).includes(fold(query.trim())));

  return (
    <Dialog
      open={open}
      onClose={() => {
        setChosen([]);
        setQuery('');
        onClose();
      }}
      busy={busy}
      title={title}
      description={description}
      closeLabel="Fermer"
    >
      <form
        className="mt-6 grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!chosen.length) return;
          setBusy(true);
          try {
            await onSubmit(chosen);
            setChosen([]);
            setQuery('');
            onClose();
          } catch (error) {
            toastError(error);
          } finally {
            setBusy(false);
          }
        }}
      >
        <SearchField
          data-autofocus
          label="Rechercher une personne"
          placeholder="Rechercher une personne"
          size="sm"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul className="-mx-2 flex max-h-72 flex-col overflow-y-auto">
          {shown.map((person) => (
            <li key={person.id}>
              <Checkbox
                className="state-layer w-full rounded-md px-2 py-2"
                checked={chosen.includes(person.id)}
                disabled={!chosen.includes(person.id) && chosen.length >= max}
                onChange={(event) =>
                  setChosen((current) =>
                    event.target.checked
                      ? [...current, person.id]
                      : current.filter((id) => id !== person.id),
                  )
                }
              >
                <Avatar
                  label=""
                  seed={person.name}
                  src={person.avatar}
                  presence={person.presence}
                  size="sm"
                >
                  {person.initials}
                </Avatar>
                <span className="min-w-0 flex-1 truncate text-body-lg">{person.name}</span>
                {person.role === 'Accès invité' && <Badge tone="muted">Invité</Badge>}
              </Checkbox>
            </li>
          ))}
        </ul>
        {shown.length === 0 && (
          <p className="py-4 text-center text-ink-muted">Personne ne correspond.</p>
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy || chosen.length === 0}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
