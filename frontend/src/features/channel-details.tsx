import { type FormEvent, useState } from 'react';
import { Button, Dialog, Switch, TextField } from '#ui';
import type { Channel, Schemas } from '../app/api';
import { recent } from '../app/auth';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { useGo } from './navigation';

/** What the channel is, the reader's own arrangement, and its administration by role. */
export function ChannelDetails({ channel }: { channel: Channel }) {
  const { session } = useSpace();
  const { api } = session;
  const go = useGo();
  const [title, setTitle] = useState(channel.title);
  const [topic, setTopic] = useState(channel.topic);
  const [description, setDescription] = useState(channel.description);
  const [section, setSection] = useState(channel.section ?? '');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<'archive' | 'leave' | null>(null);
  const owner = channel.role === 'owner';
  const edits = (owner || channel.role === 'manager') && !channel.archived;

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      await session.cache.invalidateQueries({ queryKey: session.key('channels') });
      toast(done);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const configure = (body: Schemas['ChannelSettings'], done: string) =>
    run(() => recent(() => api.configure(channel, body)), done);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-6 py-6">
      {edits ? (
        <form
          className="grid gap-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void configure(
              {
                action: 'edit',
                title: title.trim(),
                topic: topic.trim(),
                description: description.trim(),
              },
              'Canal mis à jour',
            );
          }}
        >
          <TextField
            label="Nom"
            value={title}
            maxLength={100}
            required
            onChange={(event) => setTitle(event.target.value)}
          />
          <TextField
            label="Sujet"
            help="Affiché sous le nom du canal."
            value={topic}
            maxLength={250}
            onChange={(event) => setTopic(event.target.value)}
          />
          <label className="grid gap-2">
            <span className="text-label">Description</span>
            <textarea
              value={description}
              maxLength={2000}
              rows={4}
              onChange={(event) => setDescription(event.target.value)}
              className="w-full resize-y rounded-md bg-transparent px-4 py-3 text-body outline-none inset-ring inset-ring-outline-soft hover:inset-ring-outline focus-visible:inset-ring-2 focus-visible:inset-ring-focus"
            />
          </label>
          <Button
            type="submit"
            variant="tonal"
            className="justify-self-start"
            disabled={
              busy ||
              !title.trim() ||
              (title.trim() === channel.title &&
                topic.trim() === channel.topic &&
                description.trim() === channel.description)
            }
          >
            Enregistrer
          </Button>
        </form>
      ) : (
        <dl className="grid gap-4">
          {(
            [
              ['Sujet', channel.topic],
              ['Description', channel.description],
            ] as const
          ).map(([term, text]) => (
            <div key={term} className="grid gap-1">
              <dt className="text-label-sm text-ink-muted">{term}</dt>
              <dd className="break-words whitespace-pre-wrap">{text || 'Non renseigné'}</dd>
            </div>
          ))}
        </dl>
      )}

      {channel.joined && (
        <section className="grid gap-4">
          <h3 className="font-display text-title">Pour vous</h3>
          <Switch
            checked={channel.favorite ?? false}
            disabled={busy}
            onChange={(event) => {
              const favorite = event.target.checked;
              void run(
                () => api.channelPreferences(channel.id, { favorite }),
                favorite ? 'Ajouté aux favoris' : 'Retiré des favoris',
              );
            }}
          >
            Canal favori
          </Switch>
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => api.channelPreferences(channel.id, { section: section.trim() }),
                section.trim() ? `Rangé dans « ${section.trim()} »` : 'Retiré de sa section',
              );
            }}
          >
            <TextField
              className="flex-1"
              label="Section de votre barre latérale"
              value={section}
              maxLength={60}
              placeholder="Aucune"
              onChange={(event) => setSection(event.target.value)}
            />
            <Button
              type="submit"
              variant="text"
              className="mb-1"
              disabled={busy || section.trim() === (channel.section ?? '')}
            >
              Ranger
            </Button>
          </form>
        </section>
      )}

      {owner && !channel.archived && (
        <section className="grid gap-4">
          <h3 className="font-display text-title">Publication</h3>
          <Switch
            checked={channel.posting === 'managers'}
            disabled={busy}
            onChange={(event) => {
              const posting = event.target.checked ? 'managers' : 'participants';
              void configure({ action: 'posting', posting }, 'Publication mise à jour');
            }}
          >
            Réserver la publication aux gestionnaires
          </Switch>
        </section>
      )}

      {channel.joined && (
        <section className="flex flex-wrap gap-2 border-t border-outline-soft pt-6">
          {!owner && (
            <Button variant="outlined" disabled={busy} onClick={() => setConfirming('leave')}>
              Quitter le canal
            </Button>
          )}
          {owner &&
            (channel.archived ? (
              <Button
                variant="tonal"
                disabled={busy}
                onClick={() => void configure({ action: 'restore' }, 'Canal restauré')}
              >
                Restaurer le canal
              </Button>
            ) : (
              <Button variant="outlined" disabled={busy} onClick={() => setConfirming('archive')}>
                Archiver le canal
              </Button>
            ))}
        </section>
      )}

      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        busy={busy}
        title={confirming === 'archive' ? 'Archiver le canal' : 'Quitter le canal'}
        description={
          confirming === 'archive'
            ? 'Plus personne ne pourra y écrire. Les messages restent lisibles et vous pourrez le restaurer.'
            : channel.kind === 'private_channel'
              ? 'Vous perdrez l’accès à ses messages. Un gestionnaire devra vous ajouter de nouveau.'
              : 'Vous ne recevrez plus ses notifications. Vous pourrez le rejoindre plus tard.'
        }
      >
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" onClick={() => setConfirming(null)}>
            Annuler
          </Button>
          <Button
            variant={confirming === 'archive' ? 'filled' : 'danger'}
            disabled={busy}
            onClick={async () => {
              const leaving = confirming === 'leave';
              setConfirming(null);
              if (!leaving) await configure({ action: 'archive' }, 'Canal archivé');
              else if (await run(() => api.leave(channel.id), `Vous avez quitté ${channel.title}`))
                void go.home();
            }}
          >
            {confirming === 'archive' ? 'Archiver' : 'Quitter'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
