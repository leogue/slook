import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { MoreHoriz } from 'iconoir-react';
import { type FormEvent, useRef, useState } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  Dialog,
  IconButton,
  Menu,
  type MenuHandle,
  type MenuItem,
  ofName,
  TextField,
} from '#ui';
import type { Member, Schemas } from '../app/api';
import { recent } from '../app/auth';
import { roleLabel } from '../app/convert';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { copy } from '../features/message-row';
import { Loaded, Page, Row, Section } from '../features/page';

export const Route = createFileRoute('/w/$org/$workspace/team')({ component: TeamPage });

/** The server decides every time; this only hides what it would refuse. */
function TeamPage() {
  const { me } = useSpace();
  if (!me) return null;
  return (
    <Page title="Équipe">
      {me.role === 'member' ? (
        <p className="text-ink-muted">Seule l’administration de l’espace gère l’équipe.</p>
      ) : (
        <>
          <InviteSection />
          <MembersSection me={me} />
          <SuspendedSection />
        </>
      )}
    </Page>
  );
}

function useTeamAction() {
  const { session } = useSpace();
  return async (action: () => Promise<unknown>, done: string) => {
    try {
      await recent(action);
      toast(done);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      for (const name of ['members', 'invitations', 'suspended']) session.refresh(name);
    }
  };
}

const states: Record<Schemas['Invitation']['state'], string> = {
  pending: 'Code non utilisé',
  expired: 'Code expiré',
  enrolled: 'Passkey créée, à approuver',
  awaiting_approval: 'À approuver',
};

function InviteSection() {
  const { session } = useSpace();
  const run = useTeamAction();
  const [name, setName] = useState('');
  const [guest, setGuest] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Shown once and kept nowhere else. */
  const [code, setCode] = useState<{ name: string; secret: string } | null>(null);
  const [approving, setApproving] = useState<Schemas['Invitation'] | null>(null);
  const invitations = useQuery({
    queryKey: session.key('invitations'),
    queryFn: () => session.api.invitations(),
  });

  return (
    <Section
      title="Inviter"
      description="La personne crée sa passkey avec un code, puis vous transmet son identifiant de compte. Vous ouvrez alors son accès."
    >
      <form
        className="grid gap-4"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          setBusy(true);
          let secret = '';
          const done = await run(async () => {
            secret = (await session.api.invite(name.trim(), guest)).enrollment;
          }, 'Invitation créée');
          if (done) {
            setCode({ name: name.trim(), secret });
            setName('');
            setGuest(false);
          }
          setBusy(false);
        }}
      >
        <TextField
          label="Nom affiché"
          value={name}
          maxLength={100}
          required
          onChange={(event) => setName(event.target.value)}
        />
        <Checkbox checked={guest} onChange={(event) => setGuest(event.target.checked)}>
          <span>
            Accès invité
            <span className="block text-label-sm text-ink-muted">
              Ne voit que les conversations où on l’ajoute.
            </span>
          </span>
        </Checkbox>
        <Button type="submit" className="justify-self-start" disabled={busy || !name.trim()}>
          Créer l’invitation
        </Button>
      </form>
      <Loaded query={invitations}>
        {(items) => (
          <ul aria-label="Invitations en cours">
            {items.map((invitation) => (
              <Row
                key={invitation.principal_id}
                actions={
                  <>
                    {(invitation.state === 'enrolled' ||
                      invitation.state === 'awaiting_approval') && (
                      <Button size="sm" variant="tonal" onClick={() => setApproving(invitation)}>
                        Approuver
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="text"
                      onClick={() =>
                        void run(
                          () => session.api.cancelInvitation(invitation.principal_id),
                          'Invitation annulée',
                        )
                      }
                    >
                      Annuler
                    </Button>
                  </>
                }
              >
                <span className="grid min-w-0">
                  <span className="truncate">{invitation.display_name}</span>
                  <span className="text-label-sm text-ink-muted">{states[invitation.state]}</span>
                </span>
                {invitation.guest && <Badge tone="muted">Invité</Badge>}
              </Row>
            ))}
          </ul>
        )}
      </Loaded>

      <Dialog
        open={code !== null}
        onClose={() => setCode(null)}
        title={`Code ${ofName(code?.name ?? '')}`}
        description="Il s’affiche une seule fois et donne le droit de créer une passkey. Transmettez-le par un moyen sûr."
      >
        <code
          data-testid="enrollment"
          className="mt-6 block rounded-md bg-surface-container px-4 py-3 font-mono text-body break-all"
        >
          {code?.secret}
        </code>
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" onClick={() => setCode(null)}>
            Fermer
          </Button>
          <Button onClick={() => code && copy(code.secret, 'Code copié')}>Copier le code</Button>
        </div>
      </Dialog>
      {approving && (
        <ApproveDialog
          invitation={approving}
          onClose={() => setApproving(null)}
          onApprove={(account) =>
            run(
              () => session.api.approve(approving.principal_id, account),
              `Accès ouvert pour ${approving.display_name}`,
            )
          }
        />
      )}
    </Section>
  );
}

function ApproveDialog({
  invitation,
  onClose,
  onApprove,
}: {
  invitation: Schemas['Invitation'];
  onClose: () => void;
  onApprove: (account: string) => Promise<boolean>;
}) {
  const [account, setAccount] = useState('');
  const [asking, setAsking] = useState(true);
  return (
    <Dialog
      open={asking}
      onClose={onClose}
      title={`Approuver ${invitation.display_name}`}
      description="Demandez-lui l’identifiant affiché après sa connexion, par un moyen où vous la reconnaissez. Il prouve que la bonne personne a utilisé le code."
    >
      <form
        className="mt-6 grid gap-6"
        onSubmit={async (event) => {
          event.preventDefault();
          // Leave the screen to the identity check, if the server asks for one.
          setAsking(false);
          if (await onApprove(account.trim())) onClose();
          else setAsking(true);
        }}
      >
        <TextField
          data-autofocus
          label="Identifiant de compte"
          placeholder="00000000-0000-0000-0000-000000000000"
          value={account}
          autoComplete="off"
          spellCheck={false}
          required
          onChange={(event) => setAccount(event.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button variant="text" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!/^[0-9a-f-]{36}$/i.test(account.trim())}>
            Ouvrir l’accès
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function MembersSection({ me }: { me: Member }) {
  const { members, authorOf, session } = useSpace();
  const run = useTeamAction();
  const [revoking, setRevoking] = useState<{ id: string; name: string } | null>(null);
  return (
    <Section title={`Membres (${members.length})`}>
      <ul>
        {members.map((member) => {
          const person = authorOf(member.id);
          const manageable =
            !member.self &&
            member.role !== 'owner' &&
            (me.role === 'owner' || member.role === 'member');
          return (
            <Row
              key={member.id}
              actions={
                manageable && (
                  <MemberMenu
                    name={member.display_name}
                    items={[
                      ...(me.role === 'owner' && !member.guest
                        ? [
                            member.role === 'admin'
                              ? {
                                  label: 'Retirer l’administration',
                                  onSelect: () =>
                                    void run(
                                      () => session.api.access(member.id, 'member'),
                                      'Rôle mis à jour',
                                    ),
                                }
                              : {
                                  label: 'Confier l’administration',
                                  onSelect: () =>
                                    void run(
                                      () => session.api.access(member.id, 'admin'),
                                      'Rôle mis à jour',
                                    ),
                                },
                          ]
                        : []),
                      {
                        label: 'Suspendre l’accès',
                        onSelect: () =>
                          void run(
                            () => session.api.access(member.id, 'suspend'),
                            `Accès suspendu pour ${member.display_name}`,
                          ),
                      },
                      {
                        label: 'Retirer de l’espace…',
                        danger: true,
                        onSelect: () => setRevoking({ id: member.id, name: member.display_name }),
                      },
                    ]}
                  />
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
              <span className="grid min-w-0">
                <span className="truncate">
                  {member.display_name}
                  {member.self && ' (vous)'}
                </span>
                <span className="text-label-sm text-ink-muted">{roleLabel(member)}</span>
              </span>
            </Row>
          );
        })}
      </ul>
      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={`Retirer ${revoking?.name ?? ''}`}
        description="Cette personne perd tout accès immédiatement. Ses messages restent. Pour revenir, elle devra être invitée de nouveau."
      >
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" onClick={() => setRevoking(null)}>
            Annuler
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              const target = revoking;
              setRevoking(null);
              if (target) {
                void run(() => session.api.revoke(target.id), `${target.name} n’a plus accès`);
              }
            }}
          >
            Retirer
          </Button>
        </div>
      </Dialog>
    </Section>
  );
}

function MemberMenu({ name, items }: { name: string; items: MenuItem[] }) {
  const menu = useRef<MenuHandle>(null);
  return (
    <>
      <IconButton
        size="sm"
        label={`Gérer ${name}`}
        aria-haspopup="menu"
        onClick={(event) => menu.current?.open(event.currentTarget, 'end')}
      >
        <MoreHoriz className="icon" aria-hidden="true" />
      </IconButton>
      <Menu ref={menu} label={`Gérer ${name}`} items={items} />
    </>
  );
}

function SuspendedSection() {
  const { session } = useSpace();
  const run = useTeamAction();
  const query = useQuery({
    queryKey: session.key('suspended'),
    queryFn: () => session.api.suspended(),
  });
  if (query.data?.length === 0) return null;
  return (
    <Section title="Accès suspendus">
      <Loaded query={query}>
        {(items) => (
          <ul>
            {items.map((person) => (
              <Row
                key={person.principal_id}
                actions={
                  <Button
                    size="sm"
                    variant="tonal"
                    onClick={() =>
                      void run(
                        () => session.api.access(person.principal_id, 'reactivate'),
                        `Accès rétabli pour ${person.display_name}`,
                      )
                    }
                  >
                    Rétablir
                  </Button>
                }
              >
                {person.display_name}
              </Row>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
