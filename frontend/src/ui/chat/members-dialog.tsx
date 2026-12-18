import { MoreHoriz } from 'iconoir-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Avatar } from '../components/avatar';
import { Badge } from '../components/badge';
import { Dialog } from '../components/dialog';
import { IconButton } from '../components/icon-button';
import { Menu, type MenuHandle, type MenuItem } from '../components/menu';
import { SearchField } from '../components/search-field';
import { normalize } from './emoji-data';
import type { ChatAuthor } from './types';

export type MembersDialogProps = {
  open: boolean;
  onClose: () => void;
  /** « Membres de #produit » or « Participants ». */
  title: string;
  members: ChatAuthor[];
  /** ID of the current user, marked « Vous » and listed first. */
  selfId?: string;
  /** Opens the member's profile; the dialog closes first. */
  onSelect: (member: ChatAuthor) => void;
  /** Extra actions under the list, e.g. « Ajouter des membres ». */
  children?: ReactNode;
  /** What the current user may do to a member; no menu when empty. */
  actionsFor?: (member: ChatAuthor) => MenuItem[];
};

/** People of a conversation, searchable by name; a row opens the person's profile. */
export function MembersDialog({
  open,
  onClose,
  title,
  members,
  selfId,
  onSelect,
  children,
  actionsFor,
}: MembersDialogProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  const text = normalize(query.trim());
  const sorted = [...members].sort((a, b) =>
    a.id === selfId ? -1 : b.id === selfId ? 1 : a.name.localeCompare(b.name, 'fr'),
  );
  const shown = sorted.filter((member) => normalize(member.name).includes(text));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={members.length === 1 ? '1 personne' : `${members.length} personnes`}
      closeLabel="Fermer"
    >
      <div className="mt-6 grid gap-3">
        {members.length > 6 || query ? (
          <SearchField
            data-autofocus
            size="sm"
            label="Rechercher un membre"
            placeholder="Rechercher un membre"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        ) : null}
        {shown.length === 0 ? (
          <p className="py-6 text-center text-body text-ink-muted">
            Personne ne correspond à « {query.trim()} ».
          </p>
        ) : (
          <ul className="-mx-3 flex max-h-96 flex-col gap-0.5 overflow-y-auto">
            {shown.map((member) => (
              <li key={member.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelect(member);
                  }}
                  className="state-layer focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-left"
                >
                  <Avatar
                    label=""
                    seed={member.name}
                    src={member.avatar}
                    presence={member.presence}
                    kind={member.kind}
                    size="sm"
                  >
                    {member.initials}
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate text-body-lg text-ink">
                    {member.name}
                  </span>
                  {member.id === selfId && <Badge tone="primary">Vous</Badge>}
                  {member.kind === 'agent' && <Badge>Agent</Badge>}
                  {member.role && (
                    <span className="shrink-0 text-label-sm text-ink-muted">{member.role}</span>
                  )}
                </button>
                <MemberActions name={member.name} items={actionsFor?.(member) ?? []} />
              </li>
            ))}
          </ul>
        )}
        {children}
      </div>
    </Dialog>
  );
}

function MemberActions({ name, items }: { name: string; items: MenuItem[] }) {
  const menu = useRef<MenuHandle>(null);
  if (items.length === 0) return null;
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
