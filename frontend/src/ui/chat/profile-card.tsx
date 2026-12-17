import { ChatLines } from 'iconoir-react';
import { Avatar } from '../components/avatar';
import { Badge } from '../components/badge';
import { Button } from '../components/button';
import type { ChatAuthor } from './types';

export type ProfileCardProps = {
  person: ChatAuthor;
  /** The profile of the current user. */
  self?: boolean;
  /** Name of the workspace the role applies to. */
  workspace?: string;
  /** Opens (or creates) the direct conversation with this person. */
  onMessage?: () => void;
};

/**
 * Details of a member, shown in the side panel. Only what the members API returns: names,
 * job, professional address, role, status, presence and whether it is you. No local time.
 */
export function ProfileCard({ person, self = false, workspace, onMessage }: ProfileCardProps) {
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col items-center gap-4 text-center">
        <Avatar
          label=""
          seed={person.name}
          src={person.avatar}
          presence={person.presence}
          kind={person.kind}
          size="xl"
        >
          {person.initials}
        </Avatar>
        <div className="flex flex-col items-center gap-2">
          <p className="font-display text-title-lg">{person.name}</p>
          {person.title && <p className="text-body-lg">{person.title}</p>}
          {person.status && <p className="break-words text-ink-muted">{person.status}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            {self && <Badge tone="primary">Vous</Badge>}
            {person.kind === 'agent' && <Badge tone="neutral">Agent</Badge>}
            {person.presence && (
              <Badge tone="muted">{person.presence === 'active' ? 'En ligne' : 'Absent'}</Badge>
            )}
          </div>
        </div>
      </div>

      {!self && onMessage && (
        <Button variant="tonal" onClick={onMessage} className="self-center">
          <ChatLines className="icon" aria-hidden="true" />
          Envoyer un message
        </Button>
      )}

      <dl className="grid gap-4 rounded-lg bg-surface-container p-5">
        {person.fullName && person.fullName !== person.name && (
          <div className="grid gap-1">
            <dt className="text-label-sm text-ink-muted">Nom complet</dt>
            <dd className="text-body-lg">{person.fullName}</dd>
          </div>
        )}
        {person.email && (
          <div className="grid gap-1">
            <dt className="text-label-sm text-ink-muted">E-mail professionnel</dt>
            <dd className="text-body-lg break-all">
              <a
                href={`mailto:${person.email}`}
                className="focus-ring rounded-xs text-primary underline-offset-2 hover:underline"
              >
                {person.email}
              </a>
            </dd>
          </div>
        )}
        <div className="grid gap-1">
          <dt className="text-label-sm text-ink-muted">Rôle dans l’espace</dt>
          <dd className="text-body-lg">{person.role ?? 'Membre'}</dd>
        </div>
        {workspace && (
          <div className="grid gap-1">
            <dt className="text-label-sm text-ink-muted">Espace</dt>
            <dd className="text-body-lg">{workspace}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
