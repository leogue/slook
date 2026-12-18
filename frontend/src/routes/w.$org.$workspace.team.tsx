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
import type { Group, Member, Schemas } from '../app/api';
import { recent } from '../app/auth';
import { roleLabel } from '../app/convert';
import { useSpace } from '../app/space';
import { toast, toastError } from '../app/toast';
import { useGroups } from '../features/groups';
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
          <GroupsSection />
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

const HANDLE = /^[a-z][a-z0-9_-]{0,39}$/;
const RESERVED = ['here', 'channel', 'everyone'];

/** Why a group name is refused, before the server says it. */
function handleProblem(handle: string): string | undefined {
  if (!handle) return undefined;
  if (RESERVED.includes(handle)) return `« ${handle} » est réservé.`;
  if (!HANDLE.test(handle))
    return 'De 1 à 40 caractères : une lettre minuscule, puis minuscules, chiffres, « _ » ou « - ».';
  return undefined;
}

/**
 * Groups are mentioned as « @nom » and receive rights in channels. Only the administration
 * changes them; guests never belong to one.
 */
function GroupsSection() {
  const { session, members, people } = useSpace();
  const groups = useGroups();
  const run = useTeamAction();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Group | null>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);
  const [editing, setEditing] = useState<Group | null>(null);
  const [handle, setHandle] = useState('');
  const refresh = () => session.refresh('groups');
  const eligible = people.filter((person) =>
    members.some((member) => member.id === person.id && !member.guest),
  );
  const named = (group: Group) =>
    group.members.map((id) => people.find((person) => person.id === id)?.name ?? 'Ancien membre');
  const problem = handleProblem(handle.trim());

  return (
    <Section
      title={`Groupes (${groups.data?.length ?? 0})`}
      description="Mentionnez un groupe avec « @nom » pour notifier ses membres présents dans le canal. Le propriétaire d’un canal peut aussi lui confier le droit de publier ou de modérer."
    >
      <Button
        size="sm"
        variant="tonal"
        className="justify-self-start"
        onClick={() => {
          setHandle('');
          setCreating(true);
        }}
      >
        Créer un groupe
      </Button>
      <Loaded query={groups}>
        {(items) =>
          items.length === 0 ? (
            <p className="px-4 py-3 text-ink-muted">Aucun groupe pour l’instant.</p>
          ) : (
            <ul>
              {items.map((group) => (
                <Row
                  key={group.id}
                  actions={
                    <MemberMenu
                      name={`@${group.handle}`}
                      items={[
                        { label: 'Choisir les membres…', onSelect: () => setEditing(group) },
                        {
                          label: 'Renommer…',
                          onSelect: () => {
                            setHandle(group.handle);
                            setRenaming(group);
                          },
                        },
                        {
                          label: 'Supprimer…',
                          danger: true,
                          onSelect: () => setDeleting(group),
                        },
                      ]}
                    />
                  }
                >
                  <span className="grid min-w-0">
                    <span className="truncate">@{group.handle}</span>
                    <span className="truncate text-label-sm text-ink-muted">
                      {group.members.length === 0 ? 'Aucun membre' : named(group).join(', ')}
                    </span>
                  </span>
                </Row>
              ))}
            </ul>
          )
        }
      </Loaded>

      <Dialog
        open={creating || renaming !== null}
        onClose={() => {
          setCreating(false);
          setRenaming(null);
        }}
        title={renaming ? `Renommer @${renaming.handle}` : 'Créer un groupe'}
        description={
          renaming
            ? 'Les droits accordés dans les canaux suivent le groupe sous son nouveau nom.'
            : undefined
        }
        closeLabel="Fermer"
      >
        <form
          className="mt-6 grid gap-5"
          onSubmit={async (event: FormEvent) => {
            event.preventDefault();
            const next = handle.trim();
            if (!next || problem) return;
            const target = renaming;
            setCreating(false);
            setRenaming(null);
            await run(
              () =>
                target ? session.api.renameGroup(target.id, next) : session.api.createGroup(next),
              target ? 'Groupe renommé' : `Groupe @${next} créé`,
            );
            refresh();
          }}
        >
          <TextField
            data-autofocus
            label="Nom du groupe"
            help={problem ?? 'Par exemple « produit » ou « equipe-design ».'}
            value={handle}
            maxLength={40}
            onChange={(event) => setHandle(event.target.value.toLowerCase())}
          />
          <div className="flex justify-end">
            <Button type="submit" disabled={!handle.trim() || problem !== undefined}>
              {renaming ? 'Renommer' : 'Créer'}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Supprimer @${deleting?.handle ?? ''}`}
        description="Le groupe et les droits qu’il avait dans les canaux disparaissent. Ses membres gardent leurs participations."
      >
        <div className="mt-8 flex justify-end gap-2">
          <Button variant="text" onClick={() => setDeleting(null)}>
            Annuler
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              const target = deleting;
              setDeleting(null);
              if (!target) return;
              await run(() => session.api.deleteGroup(target.id), 'Groupe supprimé');
              refresh();
            }}
          >
            Supprimer
          </Button>
        </div>
      </Dialog>

      {editing && (
        <GroupMembersDialog
          group={editing}
          people={eligible}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </Section>
  );
}

function GroupMembersDialog({
  group,
  people,
  onClose,
  onSaved,
}: {
  group: Group;
  people: ReturnType<typeof useSpace>['people'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { session } = useSpace();
  const [chosen, setChosen] = useState(group.members);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      title={`Membres de @${group.handle}`}
      description="Les invités ne peuvent pas faire partie d’un groupe. 100 personnes au maximum."
      closeLabel="Fermer"
    >
      <form
        className="mt-6 grid gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          try {
            const added = chosen.filter((id) => !group.members.includes(id));
            const removed = group.members.filter((id) => !chosen.includes(id));
            await recent(async () => {
              for (const id of added) await session.api.groupMember(group.id, id, true);
              for (const id of removed) await session.api.groupMember(group.id, id, false);
            });
            toast('Membres du groupe mis à jour');
            onClose();
          } catch (error) {
            toastError(error);
          } finally {
            setBusy(false);
            onSaved();
          }
        }}
      >
        <ul className="-mx-2 flex max-h-80 flex-col overflow-y-auto">
          {people.map((person) => (
            <li key={person.id}>
              <Checkbox
                className="state-layer w-full rounded-md px-2 py-2"
                checked={chosen.includes(person.id)}
                disabled={!chosen.includes(person.id) && chosen.length >= 100}
                onChange={(event) =>
                  setChosen((current) =>
                    event.target.checked
                      ? [...current, person.id]
                      : current.filter((id) => id !== person.id),
                  )
                }
              >
                <Avatar label="" seed={person.name} src={person.avatar} size="sm">
                  {person.initials}
                </Avatar>
                <span className="min-w-0 flex-1 truncate text-body-lg">{person.name}</span>
              </Checkbox>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
