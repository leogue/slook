import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  buildTimeline,
  ChannelsIcon,
  type ChatAuthor,
  type ChatMessage,
  Composer,
  EmojiPicker,
  ForwardDialog,
  formatSchedule,
  HeaderButton,
  MembersDialog,
  Message,
  nextMondayMorning,
  ofName,
  PinnedPanel,
  ProfileCard,
  Reactions,
  SidebarSection,
  tomorrowMorning,
} from '#ui';

const now = new Date(2026, 11, 16, 12, 0);
const at = (hours: number, minutes: number, day = 16) => new Date(2026, 11, day, hours, minutes);
const message = (id: string, authorId: string, sentAt: Date, text: string | null = id) =>
  ({ id, authorId, text, sentAt, reactions: [] }) satisfies ChatMessage;
const alice: ChatAuthor = { id: 'alice', name: 'Alice Martin', kind: 'person', initials: 'AM' };

describe('buildTimeline', () => {
  it('groups close messages of one author and gives bubble positions', () => {
    const items = buildTimeline(
      [
        message('a', 'alice', at(9, 0)),
        message('b', 'alice', at(9, 1)),
        message('c', 'alice', at(9, 2)),
        message('d', 'bruno', at(9, 3)),
        message('e', 'bruno', at(9, 30)),
      ],
      { now },
    );
    const groups = items.flatMap((item) => (item.kind === 'group' ? [item] : []));
    expect(groups.map((group) => group.messages.map((entry) => entry.position))).toEqual([
      ['first', 'middle', 'last'],
      ['single'],
      ['single'],
    ]);
  });

  it('breaks groups on day change and before the first unread message', () => {
    const items = buildTimeline(
      [
        message('a', 'alice', at(18, 0, 15)),
        message('b', 'alice', at(9, 0)),
        message('c', 'alice', at(9, 1)),
      ],
      { now, firstUnreadId: 'c' },
    );
    expect(items.map((item) => (item.kind === 'day' ? item.label : item.kind))).toEqual([
      'Hier',
      'group',
      'Aujourd’hui',
      'group',
      'unread',
      'group',
    ]);
  });
});

describe('Composer', () => {
  it('sends on Enter, breaks the line on Shift+Enter, ignores blank text', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(<Composer label="Message dans #produit" onSend={onSend} />);
    const field = screen.getByRole('textbox', { name: 'Message dans #produit' });
    expect(screen.getByRole('button', { name: 'Envoyer' })).toBeDisabled();

    await user.type(field, '   {Enter}');
    expect(onSend).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, 'Bonjour{Shift>}{Enter}{/Shift}à tous{Enter}');
    expect(onSend).toHaveBeenCalledWith('Bonjour\nà tous');
    expect(field).toHaveValue('');
  });

  it('does not send while an input method composes a character', () => {
    const onSend = vi.fn();
    render(<Composer label="Message" onSend={onSend} />);
    const field = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(field, { target: { value: 'にほん' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
  });
});

describe('Reactions', () => {
  it('describes counts and your own reaction, and toggles on click', async () => {
    const onToggle = vi.fn();
    render(
      <Reactions
        reactions={[
          { emoji: '👍', count: 2, mine: true },
          { emoji: '🎉', count: 1, mine: false },
        ]}
        onToggle={onToggle}
      />,
    );
    const mine = screen.getByRole('button', { name: /👍, 2 personnes dont vous/ });
    expect(mine).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: /🎉, 1 personne\. Réagir/ }));
    expect(onToggle).toHaveBeenCalledWith('🎉');
  });
});

describe('Message', () => {
  const handlers = { onToggleReaction: () => {}, onPickReaction: () => {} };

  it('keeps a deleted message in place with its thread', () => {
    const onOpenThread = vi.fn();
    render(
      <Message
        {...handlers}
        message={{
          ...message('a', 'alice', at(9, 0), null),
          thread: { count: 2, lastAt: at(9, 5), authorIds: [] },
        }}
        author={alice}
        onOpenThread={onOpenThread}
      />,
    );
    expect(screen.getByText('Ce message a été supprimé.')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByRole('button', { name: /2 réponses/ })).toBeInTheDocument();
  });

  it('keeps its actions visible while active, e.g. with its emoji picker open', () => {
    const { rerender } = render(
      <Message {...handlers} message={message('a', 'alice', at(9, 0))} author={alice} />,
    );
    expect(screen.getByRole('toolbar', { name: 'Actions du message' })).toHaveClass('opacity-0');
    rerender(
      <Message {...handlers} active message={message('a', 'alice', at(9, 0))} author={alice} />,
    );
    expect(screen.getByRole('toolbar', { name: 'Actions du message' })).toHaveClass('opacity-100');
  });

  it('renders text as text, never as HTML', () => {
    render(
      <Message
        {...handlers}
        message={message('a', 'alice', at(9, 0), '<b>gras</b>')}
        author={alice}
      />,
    );
    expect(screen.getByText('<b>gras</b>')).toBeInTheDocument();
    expect(document.querySelector('b')).toBeNull();
  });

  it('edits your own message inline: Escape cancels, Enter saves', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(
      <Message
        {...handlers}
        own
        message={message('a', 'me', at(9, 0), 'Brouillon')}
        author={{ ...alice, id: 'me' }}
        onEdit={onEdit}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'Modifier le message' }));
    const field = screen.getByRole('textbox', { name: 'Modifier le message' });
    await user.clear(field);
    await user.type(field, 'Version finale{Enter}');
    expect(onEdit).toHaveBeenCalledWith('Version finale');
  });

  it('opens its menu in the page, outside the transformed toolbar, with working shortcuts', async () => {
    const user = userEvent.setup();
    const onCopyLink = vi.fn();
    render(
      <Message
        {...handlers}
        own
        message={message('a', 'me', at(9, 0), 'Brouillon')}
        author={{ ...alice, id: 'me' }}
        onEdit={() => {}}
        onDelete={() => {}}
        onCopyLink={onCopyLink}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    const menu = screen.getByRole('menu', { name: 'Actions du message' });
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByRole('menuitem', { name: 'Copier le lien' })).toHaveAttribute(
      'aria-keyshortcuts',
      'L',
    );
    expect(screen.getByRole('menuitem', { name: 'Supprimer le message…' })).toBeInTheDocument();
    await user.keyboard('l');
    expect(onCopyLink).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    await user.keyboard('e');
    expect(screen.getByRole('textbox', { name: 'Modifier le message' })).toBeInTheDocument();
  });

  it('lets the page confirm a copied text (C)', async () => {
    const user = userEvent.setup();
    const onCopyText = vi.fn();
    render(
      <Message
        {...handlers}
        message={message('a', 'alice', at(9, 0))}
        author={alice}
        onCopyText={onCopyText}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    await user.keyboard('c');
    expect(onCopyText).toHaveBeenCalledOnce();
  });

  it('offers a retry after a failed post', async () => {
    const onRetry = vi.fn();
    render(
      <Message
        {...handlers}
        own
        message={{ ...message('a', 'me', at(9, 0)), status: 'failed' }}
        author={alice}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Échec de l’envoi.');
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('EmojiPicker', () => {
  function setup() {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(<EmojiPicker anchor={anchor} onPick={onPick} onClose={onClose} />);
    return { onPick, onClose };
  }

  it('searches French names and keywords without accents, Enter picks the first result', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const { onPick, onClose } = setup();
    const search = screen.getByRole('searchbox', { name: 'Rechercher un emoji' });
    expect(search).toHaveFocus();
    await screen.findAllByRole('button', { name: 'pouce vers le haut' });

    await user.type(search, 'fusee');
    expect(screen.getByRole('button', { name: 'fusée' })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledWith('🚀');
    expect(onClose).toHaveBeenCalled();
  });

  it('applies the chosen skin tone and remembers frequent emoji', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const { onPick } = setup();
    await screen.findAllByRole('button', { name: 'pouce vers le haut' });

    await user.click(screen.getByRole('button', { name: /Couleur de peau/ }));
    await user.click(screen.getByRole('button', { name: 'Peau foncée' }));
    await user.type(screen.getByRole('searchbox'), 'signe de la main{Enter}');
    expect(onPick).toHaveBeenCalledWith('👋🏿');
    expect(JSON.parse(localStorage.getItem('slook.emoji.frequent') ?? '{}')).toEqual({ '👋': 1 });
  });

  it('finds nothing gracefully', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findAllByRole('button', { name: 'pouce vers le haut' });
    await user.type(screen.getByRole('searchbox'), 'zzzz');
    expect(screen.getByText(/Aucun emoji ne correspond/)).toBeInTheDocument();
  });
});

describe('ForwardDialog', () => {
  const destinations = [
    { id: 'incidents', kind: 'public' as const, label: '#incidents' },
    { id: 'dm-alice', kind: 'direct' as const, label: 'Alice Martin', members: [alice] },
  ];

  function setup(sourcePrivate: boolean) {
    const onForward = vi.fn();
    const onClose = vi.fn();
    render(
      <ForwardDialog
        open
        onClose={onClose}
        message={message('a', 'alice', at(9, 0), 'Décision : on garde la v1.')}
        author={alice}
        source={{ label: '#direction', private: sourcePrivate }}
        destinations={destinations}
        onForward={onForward}
        onCopyLink={() => {}}
      />,
    );
    return { onForward, onClose };
  }

  it('needs a destination, warns about a private source, then forwards with the note', async () => {
    const user = userEvent.setup();
    const { onForward, onClose } = setup(true);
    const submit = screen.getByRole('button', { name: 'Transférer' });
    expect(submit).toBeDisabled();
    expect(screen.getByText('Décision : on garde la v1.')).toBeInTheDocument();

    const field = screen.getByRole('combobox', { name: 'Transférer à' });
    await user.type(field, 'inci');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Ce message vient de #direction, une conversation privée. Sans accès à celle-ci, les membres de #incidents ne verront que votre message d’accompagnement.',
    );
    await user.type(screen.getByRole('textbox', { name: 'Message d’accompagnement' }), 'Pour info');
    await user.click(submit);
    expect(onForward).toHaveBeenCalledWith('incidents', 'Pour info');
    expect(onClose).toHaveBeenCalled();
  });

  it('does not warn for a public source and lets the choice be removed', async () => {
    const user = userEvent.setup();
    setup(false);
    await user.click(screen.getByRole('combobox', { name: 'Transférer à' }));
    await user.click(screen.getByRole('option', { name: /Alice Martin/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retirer Alice Martin' }));
    expect(screen.getByRole('combobox', { name: 'Transférer à' })).toBeInTheDocument();
  });
});

describe('Message forwarding', () => {
  it('quotes a forwarded message with its author and source', () => {
    render(
      <Message
        onToggleReaction={() => {}}
        onPickReaction={() => {}}
        message={{
          ...message('b', 'me', at(10, 0), ''),
          forwarded: {
            authorId: 'alice',
            source: '#produit',
            text: 'Texte d’origine',
            sentAt: at(9, 0),
          },
        }}
        author={{ ...alice, id: 'me', name: 'Léa Roux' }}
        authorOf={(id) => (id === 'alice' ? alice : undefined)}
      />,
    );
    expect(screen.getByText('Texte d’origine').closest('figure')).toHaveTextContent(
      'Alice Martindans #produit · 09:00Texte d’origine',
    );
  });
});

describe('Pins and unread marker', () => {
  const handlers = { onToggleReaction: () => {}, onPickReaction: () => {} };

  it('offers « Marquer comme non lu » (U) and « Épingler sur le canal » (P)', async () => {
    const user = userEvent.setup();
    const onMarkUnread = vi.fn();
    const onTogglePin = vi.fn();
    render(
      <Message
        {...handlers}
        message={message('a', 'alice', at(9, 0))}
        author={alice}
        onMarkUnread={onMarkUnread}
        onTogglePin={onTogglePin}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    expect(screen.getByRole('menuitem', { name: 'Marquer comme non lu' })).toHaveAttribute(
      'aria-keyshortcuts',
      'U',
    );
    await user.keyboard('p');
    expect(onTogglePin).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    await user.keyboard('u');
    expect(onMarkUnread).toHaveBeenCalledOnce();
  });

  it('shows who pinned a message and offers to unpin it, never on a deleted one', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Message
        {...handlers}
        message={{ ...message('a', 'alice', at(9, 0)), pinnedBy: 'alice' }}
        author={alice}
        authorOf={(id) => (id === 'alice' ? alice : undefined)}
        onTogglePin={() => {}}
      />,
    );
    expect(screen.getByText('Épinglé par Alice Martin')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    expect(screen.getByRole('menuitem', { name: 'Retirer l’épingle' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    rerender(
      <Message
        {...handlers}
        message={{ ...message('a', 'alice', at(9, 0), null), pinnedBy: 'alice' }}
        author={alice}
        onTogglePin={() => {}}
      />,
    );
    expect(screen.queryByText(/Épinglé par/)).toBeNull();
  });

  it('lists pinned messages, jumps to one and unpins another', async () => {
    const user = userEvent.setup();
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onJump = vi.fn();
    const onUnpin = vi.fn();
    const onClose = vi.fn();
    render(
      <PinnedPanel
        anchor={anchor}
        messages={[
          { ...message('a', 'alice', at(9, 0), 'Décision : v1'), pinnedBy: 'alice' },
          { ...message('b', 'alice', at(9, 5), 'Lien du compte rendu'), pinnedBy: 'alice' },
        ]}
        authorOf={(id) => (id === 'alice' ? alice : undefined)}
        onJump={onJump}
        onUnpin={onUnpin}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Messages épinglés' })).toHaveTextContent('2');
    await user.click(
      screen.getByRole('button', { name: 'Retirer l’épingle : Alice Martin, 09:05' }),
    );
    expect(onUnpin).toHaveBeenCalledWith('b');
    await user.click(screen.getByRole('button', { name: /Décision : v1/ }));
    expect(onJump).toHaveBeenCalledWith('a');
    expect(onClose).toHaveBeenCalled();
  });

  it('says how to pin when nothing is pinned', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    render(
      <PinnedPanel
        anchor={anchor}
        messages={[]}
        authorOf={() => undefined}
        onJump={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText(/Aucun message épinglé/)).toBeInTheDocument();
  });
});

describe('Profiles', () => {
  const handlers = { onToggleReaction: () => {}, onPickReaction: () => {} };

  it('opens the author profile from the name and from the avatar', async () => {
    const user = userEvent.setup();
    const onOpenProfile = vi.fn();
    render(
      <Message
        {...handlers}
        message={message('a', 'alice', at(9, 0))}
        author={alice}
        onOpenProfile={onOpenProfile}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Alice Martin' }));
    await user.click(screen.getByRole('button', { name: 'Voir le profil d’Alice Martin' }));
    expect(onOpenProfile).toHaveBeenCalledTimes(2);
  });

  it('elides « de » before a vowel', () => {
    expect(ofName('Alice Martin')).toBe('d’Alice Martin');
    expect(ofName('Élodie')).toBe('d’Élodie');
    expect(ofName('Bruno Petit')).toBe('de Bruno Petit');
  });

  it('offers a direct message to others, not to yourself', async () => {
    const onMessage = vi.fn();
    const { rerender } = render(
      <ProfileCard person={{ ...alice, role: 'Administratrice' }} onMessage={onMessage} />,
    );
    expect(screen.getByText('Administratrice')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer un message' }));
    expect(onMessage).toHaveBeenCalledOnce();

    rerender(<ProfileCard person={alice} self onMessage={onMessage} />);
    expect(screen.getByText('Vous')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer un message' })).toBeNull();
  });
});

describe('Members', () => {
  const people: ChatAuthor[] = [
    { id: 'bruno', name: 'Bruno Petit', kind: 'person', initials: 'BP', role: 'Membre' },
    alice,
    { id: 'me', name: 'Léa Roux', kind: 'person', initials: 'LR', role: 'Propriétaire' },
  ];

  it('lists you first, then by name, and opens a profile', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <MembersDialog
        open
        onClose={onClose}
        title="Membres de #produit"
        members={people}
        selfId="me"
        onSelect={onSelect}
      />,
    );
    const rows = screen.getAllByRole('listitem').map((row) => row.textContent);
    expect(rows).toEqual(['LRLéa RouxVousPropriétaire', 'AMAlice Martin', 'BPBruno PetitMembre']);
    await user.click(screen.getByRole('button', { name: /Bruno Petit/ }));
    expect(onClose).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'bruno' }));
  });

  it('names the header button with its count', () => {
    render(<HeaderButton icon={() => null} count={4} label="Membres : 4" />);
    expect(screen.getByRole('button', { name: 'Membres : 4' })).toHaveTextContent('4');
  });
});

describe('Scheduled send', () => {
  it('words dates like a person would', () => {
    const now = new Date(2026, 11, 16, 15, 0); // a Wednesday
    expect(formatSchedule(tomorrowMorning(now), now)).toBe('demain à 09:00');
    expect(nextMondayMorning(now)).toEqual(new Date(2026, 11, 21, 9, 0));
    expect(formatSchedule(nextMondayMorning(now), now)).toBe('lundi à 09:00');
    expect(formatSchedule(new Date(2027, 0, 8, 14, 30), now)).toBe('le 8 janvier à 14:30');
    const monday = new Date(2026, 11, 21, 8, 0);
    expect(nextMondayMorning(monday)).toEqual(new Date(2026, 11, 28, 9, 0));
  });

  it('schedules from the send menu, only with a draft', async () => {
    const user = userEvent.setup();
    const onSchedule = vi.fn();
    render(<Composer label="Message" onSend={() => {}} onSchedule={onSchedule} />);
    const chevron = screen.getByRole('button', { name: 'Programmer l’envoi' });
    expect(chevron).toBeDisabled();
    // Hidden while empty: out of the tab order and of the accessibility tree.
    expect(chevron.closest('[inert]')).not.toBeNull();

    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Point demain');
    expect(chevron.closest('[inert]')).toBeNull();
    await user.click(chevron);
    await user.click(screen.getByRole('menuitem', { name: /^Demain à 09:00/ }));
    expect(onSchedule).toHaveBeenCalledWith('Point demain', tomorrowMorning());
    expect(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('');
  });

  it('refuses a custom time in the past', async () => {
    const user = userEvent.setup();
    const onSchedule = vi.fn();
    render(<Composer label="Message" onSend={() => {}} onSchedule={onSchedule} />);
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Plus tard');
    await user.click(screen.getByRole('button', { name: 'Programmer l’envoi' }));
    await user.click(screen.getByRole('menuitem', { name: 'Heure personnalisée…' }));
    const date = screen.getByLabelText('Date');
    fireEvent.change(date, { target: { value: '2020-01-01' } });
    await user.click(screen.getByRole('button', { name: 'Programmer' }));
    expect(screen.getByText('Choisissez une date et une heure à venir.')).toBeInTheDocument();
    expect(onSchedule).not.toHaveBeenCalled();
  });
});

describe('SidebarSection', () => {
  const items = [
    { key: 'a', node: <span>produit</span>, keep: true },
    { key: 'b', node: <span>veille</span> },
  ];

  it('folds from its title, keeps the active conversation and counts what it hides', async () => {
    const onToggle = vi.fn();
    const onAdd = vi.fn();
    const { rerender } = render(
      <SidebarSection
        title="Canaux"
        icon={ChannelsIcon}
        collapsed={false}
        onToggle={onToggle}
        hiddenUnread={3}
        add={{ label: 'Ajouter un canal', onClick: onAdd }}
        items={items}
      />,
    );
    const header = screen.getByRole('button', { name: 'Canaux' });
    expect(header).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(header);
    expect(onToggle).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un canal' }));
    expect(onAdd).toHaveBeenCalledOnce();

    rerender(
      <SidebarSection
        title="Canaux"
        icon={ChannelsIcon}
        collapsed
        onToggle={onToggle}
        hiddenUnread={3}
        add={{ label: 'Ajouter un canal', onClick: onAdd }}
        items={items}
      />,
    );
    const folded = screen.getByRole('button', { name: /^Canaux/ });
    expect(folded).toHaveAttribute('aria-expanded', 'false');
    expect(folded).toHaveTextContent('Canaux, non lus masqués : 3');
    expect(screen.getByText('produit').closest('[inert]')).toBeNull();
    expect(screen.getByText('veille').closest('[inert]')).not.toBeNull();
    expect(screen.getByText('Ajouter un canal').closest('[inert]')).not.toBeNull();
  });
});

describe('MessageText', () => {
  const show = (text: string, mentions?: string[]) =>
    render(
      <Message
        message={{ ...message('m', 'alice', at(9, 0), text), mentions }}
        author={alice}
        position="single"
        own={false}
        onToggleReaction={() => {}}
        onPickReaction={() => {}}
      />,
    );

  it('links web addresses only, without the final punctuation', () => {
    const { container } = show('Voir https://example.org/a, pas javascript:alert(1).');
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://example.org/a');
    expect(container).toHaveTextContent('Voir https://example.org/a, pas javascript:alert(1).');
  });

  it('shows markup as text', () => {
    const { container } = show('<b>gras</b> @Alice Martin', ['Alice Martin', 'A.*']);
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText('@Alice Martin')).toHaveClass('bg-primary-container');
  });
});

describe('Composer mentions', () => {
  it('completes a name with the keyboard, then keeps writing after it', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const bob: ChatAuthor = { id: 'bob', name: 'Bob Durand', kind: 'person', initials: 'BD' };
    render(
      <Composer label="Message" placeholder="Écrire" mentionable={[alice, bob]} onSend={onSend} />,
    );
    await user.type(screen.getByRole('textbox'), 'Salut @');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    await user.keyboard('merci{Enter}');
    expect(onSend).toHaveBeenCalledWith('Salut @Bob Durand merci');
  });

  it('does not take an address for a mention', async () => {
    const user = userEvent.setup();
    render(
      <Composer label="Message" placeholder="Écrire" mentionable={[alice]} onSend={() => {}} />,
    );
    await user.type(screen.getByRole('textbox'), 'alice@al');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
