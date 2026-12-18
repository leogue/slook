import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Button, Checkbox, Dialog, Switch, TextField } from '#ui';
import type { Channel, Schemas } from '../app/api';
import { recent } from '../app/auth';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { useGroups } from './groups';
import { useGo } from './navigation';

/** What the channel is, the reader's own arrangement, and its administration by role. */
export function ChannelDetails({ channel }: { channel: Channel }) {
  const { session, me } = useSpace();
  const { api } = session;
  const go = useGo();
  const [title, setTitle] = useState(channel.title);
  const [topic, setTopic] = useState(channel.topic);
  const [description, setDescription] = useState(channel.description);
  const [section, setSection] = useState(channel.section ?? '');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<
    'archive' | 'leave' | 'private' | 'public' | 'delete' | null
  >(null);
  const [typed, setTyped] = useState('');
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

      {owner && !channel.archived && (
        <section className="grid gap-3">
          <h3 className="font-display text-title">Visibilité</h3>
          <p className="text-ink-muted">
            {channel.kind === 'private_channel'
              ? 'Canal privé : seuls ses participants le voient et le lisent.'
              : 'Canal public : chaque membre de l’espace peut le trouver, le lire et le rejoindre.'}
          </p>
          <Button
            variant="outlined"
            className="justify-self-start"
            disabled={busy}
            onClick={() => setConfirming(channel.kind === 'private_channel' ? 'public' : 'private')}
          >
            {channel.kind === 'private_channel' ? 'Rendre public…' : 'Rendre privé…'}
          </Button>
        </section>
      )}

      {owner && !channel.archived && !me?.guest && <Delegations channel={channel} />}

      {channel.joined && (
        <section className="flex flex-wrap gap-2 border-t border-outline-soft pt-6">
          {!owner && (
            <Button variant="outlined" disabled={busy} onClick={() => setConfirming('leave')}>
              Quitter le canal
            </Button>
          )}
          {owner &&
            (channel.archived ? (
              <>
                <Button
                  variant="tonal"
                  disabled={busy}
                  onClick={() => void configure({ action: 'restore' }, 'Canal restauré')}
                >
                  Restaurer le canal
                </Button>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => {
                    setTyped('');
                    setConfirming('delete');
                  }}
                >
                  Supprimer définitivement…
                </Button>
              </>
            ) : (
              <Button variant="outlined" disabled={busy} onClick={() => setConfirming('archive')}>
                Archiver le canal
              </Button>
            ))}
          {owner && !channel.archived && (
            <p className="w-full text-label-sm text-ink-muted">
              Pour quitter ce canal, confiez-le d’abord à un participant depuis la liste des
              membres.
            </p>
          )}
        </section>
      )}

      <Dialog
        open={confirming === 'private' || confirming === 'public' || confirming === 'delete'}
        onClose={() => setConfirming(null)}
        busy={busy}
        title={
          confirming === 'delete'
            ? `Supprimer ${channel.title}`
            : confirming === 'public'
              ? 'Rendre le canal public'
              : 'Rendre le canal privé'
        }
        description={
          confirming === 'delete'
            ? 'Les messages et les fichiers ne seront plus consultables par personne et les participations sont supprimées. Cette action est définitive.'
            : confirming === 'public'
              ? 'Tout l’historique et ses fichiers deviennent lisibles par chaque membre de l’espace, y compris les messages écrits quand le canal était privé.'
              : 'Seuls les participants actuels gardent l’accès. Les copies déjà téléchargées ne sont pas récupérées.'
        }
      >
        <form
          className="mt-6 grid gap-6"
          onSubmit={async (event) => {
            event.preventDefault();
            const chosen = confirming;
            setConfirming(null);
            if (chosen === 'private')
              await configure({ action: 'make_private' }, 'Canal rendu privé');
            if (chosen === 'public')
              await configure(
                { action: 'publish_history', confirm_seq: channel.last_seq },
                'Canal rendu public',
              );
            if (
              chosen === 'delete' &&
              (await run(() => recent(() => api.deleteChannel(channel)), 'Canal supprimé'))
            )
              void go.home();
          }}
        >
          {confirming === 'delete' && (
            <TextField
              data-autofocus
              label={`Saisissez « ${channel.title} » pour confirmer`}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="text" onClick={() => setConfirming(null)}>
              Annuler
            </Button>
            <Button
              type="submit"
              variant={confirming === 'delete' ? 'danger' : 'filled'}
              disabled={busy || (confirming === 'delete' && typed.trim() !== channel.title)}
            >
              {confirming === 'delete'
                ? 'Supprimer'
                : confirming === 'public'
                  ? 'Rendre public'
                  : 'Rendre privé'}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={confirming === 'archive' || confirming === 'leave'}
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

/**
 * Rights the owner lends to groups of the workspace: publish when posting is restricted,
 * delete ordinary participants' messages. Never to invite or change the channel.
 */
function Delegations({ channel }: { channel: Channel }) {
  const { session } = useSpace();
  const groups = useGroups();
  const rights = useQuery({
    queryKey: session.key('group-permissions', channel.id),
    queryFn: () => session.api.groupPermissions(channel.id),
  });
  const [busy, setBusy] = useState(false);
  if (!groups.data?.length) return null;
  async function change(group: string, next: { publish: boolean; moderate: boolean }) {
    setBusy(true);
    try {
      await recent(() => session.api.setGroupPermission(channel.id, group, next));
      await rights.refetch();
      await session.cache.invalidateQueries({ queryKey: session.key('channels') });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-3">
      <h3 className="font-display text-title">Droits des groupes</h3>
      <p className="text-ink-muted">
        Pour les membres d’un groupe qui participent déjà au canal. Ces droits ne permettent ni
        d’inviter ni de modifier le canal.
      </p>
      <ul className="grid gap-1">
        {groups.data.map((group) => {
          const current = rights.data?.find((right) => right.group_id === group.id) ?? {
            publish: false,
            moderate: false,
          };
          return (
            <li
              key={group.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-surface-container px-3 py-2"
            >
              <span className="min-w-0 flex-1 truncate text-label">@{group.handle}</span>
              <Checkbox
                checked={current.publish}
                disabled={busy || !rights.isSuccess}
                onChange={(event) =>
                  void change(group.id, { ...current, publish: event.target.checked })
                }
              >
                Publier
              </Checkbox>
              <Checkbox
                checked={current.moderate}
                disabled={busy || !rights.isSuccess}
                onChange={(event) =>
                  void change(group.id, { ...current, moderate: event.target.checked })
                }
              >
                Modérer
              </Checkbox>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
