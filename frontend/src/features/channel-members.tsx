import { type ReactNode, useState } from 'react';
import { Button, type ChatAuthor, Dialog, type MenuItem } from '#ui';
import type { Channel, Schemas } from '../app/api';
import { recent } from '../app/auth';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';

type Participant = Schemas['Participant'];
type Pending = { kind: 'transfer' | 'remove'; member: ChatAuthor };

/**
 * What the owner or a manager may do to each participant, as the server allows it:
 * the owner names managers, hands the channel over and removes anyone; a manager removes
 * ordinary participants only. The server checks again every time.
 */
export function useMemberActions(
  channel: Channel,
  participants: Participant[] | undefined,
): { actionsFor: (member: ChatAuthor) => MenuItem[]; dialog: ReactNode } {
  const { session } = useSpace();
  const { api } = session;
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = channel.role === 'owner';
  const manager = channel.role === 'manager';
  const open = !channel.archived && channel.kind !== 'direct' && channel.kind !== 'group_direct';

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await recent(action);
      toast(done);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
      session.refresh('participants', channel.id);
      void session.cache.invalidateQueries({ queryKey: session.key('channels') });
    }
  }
  const configure = (body: Schemas['ChannelSettings'], done: string) =>
    run(() => api.configure(channel, body), done);

  function actionsFor(member: ChatAuthor): MenuItem[] {
    const who = participants?.find((person) => person.id === member.id);
    if (!open || !who || who.self) return [];
    const human = who.kind === 'human';
    const remove: MenuItem = {
      label: 'Retirer du canal…',
      danger: true,
      onSelect: () => setPending({ kind: 'remove', member }),
    };
    if (owner) {
      return [
        ...(human
          ? [
              who.manager
                ? {
                    label: 'Retirer le rôle de gestionnaire',
                    onSelect: () =>
                      void configure(
                        { action: 'demote', principal_id: who.id },
                        `${member.name} n’est plus gestionnaire`,
                      ),
                  }
                : {
                    label: 'Nommer gestionnaire',
                    description: 'Peut modifier le canal, ajouter et retirer des participants.',
                    onSelect: () =>
                      void configure(
                        { action: 'promote', principal_id: who.id },
                        `${member.name} gère maintenant le canal`,
                      ),
                  },
              {
                label: 'Transférer la propriété…',
                onSelect: () => setPending({ kind: 'transfer', member }),
              },
            ]
          : []),
        remove,
      ];
    }
    if (manager && human && !who.creator && !who.manager) return [remove];
    return [];
  }

  const target = pending?.member;
  const dialog = (
    <Dialog
      open={pending !== null}
      onClose={() => setPending(null)}
      busy={busy}
      title={
        pending?.kind === 'transfer'
          ? `Confier le canal à ${target?.name ?? ''}`
          : `Retirer ${target?.name ?? ''}`
      }
      description={
        pending?.kind === 'transfer'
          ? 'Cette personne devient propriétaire. Vous redevenez simple participant et pourrez quitter le canal. Vos agents dans ce canal sont retirés.'
          : channel.kind === 'private_channel'
            ? 'Cette personne perd l’accès au canal et à ses messages.'
            : 'Cette personne ne participe plus et ne reçoit plus les notifications. Le canal reste lisible pour elle, comme tout canal public.'
      }
    >
      <div className="mt-8 flex justify-end gap-2">
        <Button variant="text" onClick={() => setPending(null)}>
          Annuler
        </Button>
        <Button
          variant={pending?.kind === 'transfer' ? 'filled' : 'danger'}
          disabled={busy}
          onClick={() => {
            const chosen = pending;
            setPending(null);
            if (!chosen) return;
            if (chosen.kind === 'transfer') {
              void configure(
                { action: 'transfer', principal_id: chosen.member.id },
                `${chosen.member.name} est maintenant propriétaire`,
              );
            } else {
              void run(
                () => api.removeParticipant(channel.id, chosen.member.id),
                `${chosen.member.name} a été retiré du canal`,
              );
            }
          }}
        >
          {pending?.kind === 'transfer' ? 'Transférer' : 'Retirer'}
        </Button>
      </div>
    </Dialog>
  );
  return { actionsFor, dialog };
}
