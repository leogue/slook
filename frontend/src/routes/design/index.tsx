import { createFileRoute, Link } from '@tanstack/react-router';
import {
  Bell,
  Community,
  Crown,
  Edit,
  Filter,
  Lock,
  LogOut,
  MoreHoriz,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash,
  User,
  UserCircle,
} from 'iconoir-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ButtonGroup,
  buttonClass,
  Card,
  Checkbox,
  Chip,
  ClassificationBadge,
  DataTable,
  Dialog,
  Fab,
  GroupedList,
  IconButton,
  Menu,
  type MenuHandle,
  type MenuItem,
  SearchField,
  Segment,
  Select,
  Switch,
  TextField,
  Toolbar,
  ToolbarSeparator,
} from '#ui';

export const Route = createFileRoute('/design/')({
  component: DesignSystem,
});

type Theme = 'system' | 'light' | 'dark';

// Synthetic examples only: never real people, messages or tokens.
const members = [
  { id: 'm1', name: 'Alice Martin', role: 'Administratrice', status: 'Active' },
  { id: 'm2', name: 'Bruno Petit', role: 'Membre', status: 'Active' },
  { id: 'm3', name: 'Agent de synthèse', role: 'Agent', status: 'Suspendu' },
];

const passkeys = [
  { id: 'p1', name: 'MacBook', detail: 'Ajoutée le 2 décembre' },
  { id: 'p2', name: 'Clé de sécurité', detail: 'Ajoutée le 9 décembre' },
];

const colors = [
  ['surface', 'bg-surface text-ink'],
  ['surface-raised', 'bg-surface-raised text-ink'],
  ['surface-container', 'bg-surface-container text-ink'],
  ['surface-container-high', 'bg-surface-container-high text-ink'],
  ['primary', 'bg-primary text-on-primary'],
  ['primary-container', 'bg-primary-container text-on-primary-container'],
  ['secondary', 'bg-secondary text-on-secondary'],
  ['secondary-container', 'bg-secondary-container text-on-secondary-container'],
  ['tertiary-container', 'bg-tertiary-container text-on-tertiary-container'],
  ['agent', 'bg-agent text-on-agent'],
  ['agent-container', 'bg-agent-container text-on-agent-container'],
  ['success-container', 'bg-success-container text-on-success-container'],
  ['warning-container', 'bg-warning-container text-on-warning-container'],
  ['danger', 'bg-danger text-on-danger'],
  ['danger-container', 'bg-danger-container text-on-danger-container'],
  ['surface-inverse', 'bg-surface-inverse text-on-surface-inverse'],
] as const;

function DesignSystem() {
  const [theme, setTheme] = useState<Theme>('system');
  const [dialog, setDialog] = useState(false);
  const [segment, setSegment] = useState<'day' | 'week' | 'month'>('week');
  const [chips, setChips] = useState({ unread: true, mentions: false });
  const [notify, setNotify] = useState(true);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('member');
  const menu = useRef<MenuHandle>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  const menuItems: MenuItem[] = [
    { label: 'Mon compte', icon: UserCircle, onSelect: () => {} },
    { label: 'Réglages', icon: Settings, onSelect: () => {} },
    { label: 'Indisponible', icon: Bell, onSelect: () => {}, disabled: true },
    'separator',
    { label: 'Se déconnecter', icon: LogOut, onSelect: () => {}, danger: true },
  ];

  return (
    <main className="mx-auto grid max-w-5xl gap-12 px-6 py-12">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-headline">Design system</h1>
          <p className="mt-2 max-w-2xl text-body-lg text-ink-muted">
            Jetons et composants du client Slook. Les exemples sont fictifs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/design/chat" className={buttonClass({ variant: 'tonal' })}>
            Maquette de la messagerie
          </Link>
          <ButtonGroup label="Thème">
            {(
              [
                ['system', 'Système'],
                ['light', 'Clair'],
                ['dark', 'Sombre'],
              ] as const
            ).map(([value, label]) => (
              <Segment key={value} pressed={theme === value} onClick={() => setTheme(value)}>
                {label}
              </Segment>
            ))}
          </ButtonGroup>
        </div>
      </header>

      <Section title="Couleurs">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {colors.map(([name, classes]) => (
            <div
              key={name}
              className={`rounded-md p-4 text-label-sm inset-ring inset-ring-outline-soft ${classes}`}
            >
              {name}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Typographie">
        <div className="grid gap-3">
          <p className="font-display text-display">Display</p>
          <p className="font-display text-headline">Headline</p>
          <p className="font-display text-title-lg">Title large</p>
          <p className="text-title">Title</p>
          <p className="text-body-lg">Body large : retrouver une décision sans les mots exacts.</p>
          <p className="text-body">Body : le texte courant de l’interface.</p>
          <p className="text-label">Label</p>
          <p className="text-label-sm">Label small</p>
          <p className="font-mono text-mono">org_id = 7f3a…</p>
        </div>
      </Section>

      <Section title="Boutons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Publier</Button>
          <Button variant="tonal">
            <Plus className="icon" aria-hidden="true" />
            Ajouter
          </Button>
          <Button variant="outlined">Annuler</Button>
          <Button variant="text">En savoir plus</Button>
          <Button variant="danger">Révoquer</Button>
          <Button disabled>Indisponible</Button>
          <Button size="sm" variant="tonal">
            Petit
          </Button>
          <Button size="lg">Grand</Button>
          <Button href="#liens" variant="outlined">
            Lien en bouton
          </Button>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <IconButton label="Rechercher">
            <Search className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton label="Filtrer" variant="outlined">
            <Filter className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton label="Modifier" variant="tonal">
            <Edit className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton label="Ajouter" variant="filled">
            <Plus className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton label="Notifications" pressed>
            <Bell className="icon" aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Plus d’actions"
            onClick={(event) => menu.current?.open(event.currentTarget, 'start')}
          >
            <MoreHoriz className="icon" aria-hidden="true" />
          </IconButton>
          <Menu ref={menu} label="Actions du compte" items={menuItems} />
          <Fab extended>
            <Edit className="icon" aria-hidden="true" />
            Nouveau message
          </Fab>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Toolbar label="Mise en forme">
            <IconButton label="Modifier" pressed>
              <Edit className="icon" aria-hidden="true" />
            </IconButton>
            <IconButton label="Rechercher">
              <Search className="icon" aria-hidden="true" />
            </IconButton>
            <ToolbarSeparator />
            <IconButton label="Supprimer">
              <Trash className="icon" aria-hidden="true" />
            </IconButton>
          </Toolbar>
          <Toolbar label="Mise en forme vive" variant="vibrant">
            <IconButton label="Modifier" pressed>
              <Edit className="icon" aria-hidden="true" />
            </IconButton>
            <IconButton label="Rechercher">
              <Search className="icon" aria-hidden="true" />
            </IconButton>
          </Toolbar>
        </div>
      </Section>

      <Section title="Sélection">
        <div className="flex flex-wrap items-center gap-6">
          <ButtonGroup label="Période">
            {(
              [
                ['day', 'Jour'],
                ['week', 'Semaine'],
                ['month', 'Mois'],
              ] as const
            ).map(([value, label]) => (
              <Segment key={value} pressed={segment === value} onClick={() => setSegment(value)}>
                {label}
              </Segment>
            ))}
          </ButtonGroup>
          <div className="flex gap-2">
            <Chip
              pressed={chips.unread}
              onClick={() => setChips((c) => ({ ...c, unread: !c.unread }))}
            >
              Non lus
            </Chip>
            <Chip
              pressed={chips.mentions}
              onClick={() => setChips((c) => ({ ...c, mentions: !c.mentions }))}
            >
              Mentions
            </Chip>
          </div>
          <Checkbox defaultChecked>Inclure les fils</Checkbox>
          <Checkbox indeterminate>Tous les canaux</Checkbox>
          <Switch checked={notify} onChange={(event) => setNotify(event.target.checked)}>
            Notifications
          </Switch>
        </div>
      </Section>

      <Section title="Champs">
        <div className="grid gap-6 sm:grid-cols-2">
          <TextField label="Nom de l’espace" help="Visible par tous les membres." />
          <TextField
            label="Adresse du canal"
            defaultValue="general"
            error="« general » est déjà utilisé."
          />
          <Select
            label="Rôle"
            help="Détermine ce que la personne peut administrer."
            value={role}
            onValueChange={setRole}
            options={[
              {
                value: 'member',
                label: 'Membre',
                description: 'Participe aux espaces dont il est membre',
                icon: User,
              },
              {
                value: 'admin',
                label: 'Administrateur',
                description: 'Gère les membres et les espaces',
                icon: ShieldCheck,
              },
              {
                value: 'owner',
                label: 'Propriétaire',
                description: 'Réservé au créateur de l’organisation',
                icon: Crown,
                disabled: true,
              },
            ]}
          />
          <Select
            label="Visibilité"
            defaultValue="space"
            options={[
              { value: 'space', label: 'Membres de l’espace', icon: Community },
              { value: 'private', label: 'Personnes invitées', icon: Lock },
            ]}
          />
          <div className="flex items-end gap-3">
            <Select
              compact
              label="Rôle d’Alice Martin"
              defaultValue="admin"
              options={[
                { value: 'member', label: 'Membre' },
                { value: 'admin', label: 'Administratrice' },
              ]}
            />
            <span className="pb-2 text-ink-muted">Variante compacte, dans une ligne</span>
          </div>
          <div className="grid content-end gap-4">
            <SearchField
              label="Rechercher dans les messages"
              placeholder="Rechercher"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        </div>
      </Section>

      <Section title="Retours et identité">
        <div className="grid gap-3">
          <Alert tone="success">La passkey a été ajoutée.</Alert>
          <Alert tone="warning">L’import contient 3 fichiers non pris en charge.</Alert>
          <Alert>La session a expiré. Reconnectez-vous avec votre passkey.</Alert>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Avatar label="Alice Martin" size="sm">
            AM
          </Avatar>
          <Avatar label="Bruno Petit">BP</Avatar>
          <Avatar label="Agent de synthèse" kind="agent" size="lg">
            AS
          </Avatar>
          <Badge tone="primary">Administratrice</Badge>
          <Badge tone="secondary">Invitée</Badge>
          <Badge tone="tertiary">Nouveau</Badge>
          <Badge tone="warning">Import partiel</Badge>
          <Badge>Groupe</Badge>
          <Badge tone="muted">Désactivé</Badge>
          {([1, 2, 3, 4] as const).map((level) => (
            <ClassificationBadge key={level} level={level} name={`C${level}`} />
          ))}
        </div>
      </Section>

      <Section title="Cartes et dialogue">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>Carte surélevée</Card>
          <Card variant="filled">Carte remplie</Card>
          <Card variant="outlined" onClick={() => setDialog(true)}>
            Carte cliquable : ouvre un dialogue
          </Card>
        </div>
        <Dialog
          open={dialog}
          onClose={() => setDialog(false)}
          title="Révoquer la session"
          description="L’appareil devra se reconnecter avec une passkey."
        >
          <div className="mt-8 flex justify-end gap-2">
            <Button variant="text" onClick={() => setDialog(false)}>
              Annuler
            </Button>
            <Button variant="danger" onClick={() => setDialog(false)}>
              Révoquer
            </Button>
          </div>
        </Dialog>
      </Section>

      <GroupedList
        title="Passkeys"
        description="Vos clés pour vous connecter, sans mot de passe."
        items={passkeys}
        actionLabel="Ajouter une passkey"
        actionIcon={<Plus className="icon" aria-hidden="true" />}
        onAction={() => {}}
      >
        {(passkey) => (
          <>
            <div className="min-w-0 flex-1">
              <p className="text-title">{passkey.name}</p>
              <p className="text-ink-muted">{passkey.detail}</p>
            </div>
            <div className="reveal-on-hover">
              <IconButton label={`Supprimer ${passkey.name}`}>
                <Trash className="icon" aria-hidden="true" />
              </IconButton>
            </div>
          </>
        )}
      </GroupedList>

      <DataTable
        title
        label="Membres"
        description="Personnes et agents de l’organisation."
        actions={<Button variant="tonal">Inviter</Button>}
        columns={[
          { label: 'Nom' },
          { label: 'Rôle' },
          { label: 'État' },
          { label: 'Actions', hidden: true },
        ]}
        items={members}
        empty="Aucun membre."
        footer={`${members.length} membres`}
        row={(member) => (
          <>
            <td>{member.name}</td>
            <td className="text-ink-muted">{member.role}</td>
            <td>
              {member.status === 'Active' ? 'Active' : <Badge tone="muted">{member.status}</Badge>}
            </td>
            <td className="text-right">
              <span className="reveal-on-hover">
                <IconButton label={`Modifier ${member.name}`}>
                  <Edit className="icon" aria-hidden="true" />
                </IconButton>
              </span>
            </td>
          </>
        )}
      />
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <h2 className="font-display text-title-lg">{title}</h2>
      <div className="rounded-lg bg-surface-raised p-6">{children}</div>
    </section>
  );
}
