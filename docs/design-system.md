# Design system

**Statut : code existant, repris du design system de Sky (projet précédent) et porté de Svelte vers React.** Les jetons vivent dans [`frontend/src/ui/theme.css`](../frontend/src/ui/theme.css), les composants dans [`frontend/src/ui/components/`](../frontend/src/ui/components/). Catalogue visuel : route `/design` du client (`pnpm dev`).

## Principes

L’interface est douce et ronde, parce que le fond du produit est strict.

- **Rond là où l’on clique.** Les boutons autonomes sont des pilules ou des disques (`rounded-pill`). Ce qui contient a un grand arrondi (`rounded-lg`, `rounded-xl`).
- **La forme dit l’état.** Un bouton se resserre à l’appui, un segment sélectionné redevient pilule, une case cochée devient un disque. Jamais d’état indiqué par la couleur seule.
- **La teinte avant l’ombre.** Les surfaces de teintes voisines s’empilent ; l’ombre est réservée à ce qui flotte.
- **Trois couleurs, trois rôles.** Azur (`primary`) agit, Aurore (`secondary`) sélectionne, Soleil (`tertiary`) crée.
- **Les agents se voient.** Une action ou un contenu d’agent porte la couleur `agent` et un avatar carré ; une suggestion d’agent n’est jamais présentée comme une décision.

## Voix

- Vouvoiement, phrases courtes, au présent, sans point d’exclamation ni emoji.
- Boutons : un verbe à l’infinitif, majuscule initiale seulement (« Ajouter une passkey »).
- Dire ce qui se passe et quoi faire : « « general » est déjà utilisé. »
- Typographie française : guillemets « », espace avant `:` `;` `?`.

## Jetons

Tous les jetons sont dans `@theme`. Les valeurs par défaut de Tailwind (couleurs, rayons, ombres, polices, tailles de texte) sont retirées : une classe qui n’utilise pas un jeton ne produit aucun style. La grille d’espacement de 4 px est celle de Tailwind (`p-6` = 24 px).

| Jeton | Classes | Usage |
|---|---|---|
| `surface`, `surface-raised`, `surface-container`, `surface-container-high` | `bg-surface`… | Page, cartes, zones groupées, contrôles au repos |
| `surface-overlay` | `bg-surface-overlay` | Panneaux flottants (`Menu`, `Select`), un cran plus clair que les cartes en thème sombre ; ligne surlignée en `bg-ink/8` |
| `ink`, `ink-muted` | `text-ink`, `text-ink-muted` | Texte principal et secondaire |
| `outline`, `outline-soft` | `inset-ring-outline`… | Bordure des contrôles (3:1), filets décoratifs |
| `primary`, `secondary`, `tertiary` et leurs `-container` | `bg-primary text-on-primary`… | Sur un aplat `x`, le texte est toujours `on-x` |
| `success`, `warning`, `danger` | `text-danger`, `bg-danger-container`… | Toujours avec une icône ou un mot |
| `agent`, `agent-container` | `bg-agent-container`… | Ce qui vient d’un agent, et uniquement cela |
| `avatar-1` à `avatar-8` | `bg-avatar-3 text-on-avatar-3`… | Avatars des personnes, couleur tirée du nom par `avatarTone` ; ni violet (agents) ni rouge (danger) ; texte à 7:1 au moins dans les deux thèmes |
| `level-1` à `level-4` | `bg-level-3 text-on-level-3`… | Réservés à `ClassificationBadge` |
| `focus`, `scrim` | utilitaire `focus-ring`, `bg-scrim` | Anneau de focus, voile des dialogues |
| Rayons | `rounded-xs` (8) `-sm` (12) `-md` (16) `-lg` (24) `-xl` (32) `-2xl` (48) `-pill` (64) | Un élément intérieur a un rayon plus petit que son conteneur. Pilules : `rounded-pill`, jamais `rounded-full` sur un élément dont la forme s’anime (voir ci-dessous) |
| Ombres | `shadow-1`, `shadow-2`, `shadow-3` | Survol d’une carte cliquable, ce qui flotte, dialogues |
| Polices | `font-display`, `font-sans` (défaut), `font-mono` | Bricolage Grotesque, Figtree, JetBrains Mono (OFL-1.1, via Fontsource, servies par le build) |
| Texte | `text-display`, `text-headline`, `text-title-lg` (avec `font-display`), `text-title`, `text-body-lg`, `text-body`, `text-label`, `text-label-sm`, `text-mono` | Chaque classe porte taille, interligne, graisse et approche |
| Mouvement | `ease-spring`, `ease-standard` | Forme en 280 ms avec rebond, couleur en 150 ms |

`rounded-full` de Tailwind vaut 2³¹ px : animé vers un rayon plus petit avec `ease-spring`, qui dépasse sa cible de 8 %, il devient négatif, est ramené à 0 et la pilule devient carrée pendant l’appui. `rounded-pill` reste fini et dessine une pilule jusqu’à 128 px de haut.

Chaque couleur est écrite `light-dark(clair, sombre)` : le thème suit le système, et `data-theme="light"` ou `data-theme="dark"` sur `<html>` le force. Pas de variantes `dark:`.

Utilitaires : `icon` (icône au trait de 20 px en `currentColor`), `focus-ring`, `state-layer` (voile de survol et d’appui, opacité à l’état désactivé), `motion-shape` (transitions coupées sous `prefers-reduced-motion`) et `reveal-on-hover` (actions d’une ligne `group`, visibles au survol, au focus clavier visible — pas au focus laissé par un clic — et toujours sur écran tactile).

## Composants

```tsx
import { Button, TextField } from '#ui';

<TextField label="Nom de l’espace" help="Visible par tous les membres." />
<Button>Créer l’espace</Button>
```

| Composant | Props principales | Règles |
|---|---|---|
| `Button` | `variant` (`filled`, `tonal`, `outlined`, `text`, `danger`), `size`, `href` | Un seul `filled` par vue ; avec `href`, un lien à l’apparence d’un bouton. `buttonClass()` applique le même style à un `Link` du routeur |
| `IconButton` | `label` (obligatoire), `variant`, `size` (`sm` 32 px, `md` 40 px, `lg` 56 px), `pressed` | Sélectionné : carré arrondi, ou disque dans une `Toolbar` ; `sm` pour les barres compactes |
| `HeaderButton` | `label`, `icon`, `count` | Action d’un en-tête de conversation : 32 px de haut, icône 18 px, encre atténuée, rectangle arrondi, même voile au survol ; `count` ajoute un nombre après l’icône. Ouvert (`aria-expanded`), il reste teinté |
| `Fab` | `variant` (`tertiary`, `tonal`, `primary`), `extended` | Un seul par écran ; seul aplat jaune |
| `ButtonGroup` + `Segment` | `label` ; `pressed` | Deux à cinq choix ; la coche est ajoutée par `Segment`. À la sélection, l’aplat éclot du centre avec le rebond, la coche ouvre sa place puis se trace ; rayons égaux à la demi-hauteur pour que tout le rebond soit visible |
| `Chip` | `pressed` | Filtre ou suggestion, jamais une action à conséquence |
| `Card` | `variant` (`raised`, `filled`, `outlined`, `hero`), `onClick` | `onClick` en fait un bouton ; un seul `hero` par page |
| `Dialog` | `open`, `onClose`, `title`, `description`, `busy`, `size` (`md`, `lg`), `closeLabel` | `<dialog>` natif modal ; Échap ne ferme pas pendant une opération (`busy`) ; `closeLabel` ajoute un bouton « × » ; l’élément marqué `data-autofocus` reçoit le focus à l’ouverture, sinon le premier élément focalisable |
| `Menu` | `label`, `items` (`label`, `icon`, `onSelect`, `danger`, `disabled`, `shortcut`, `description`, `checked`, ou `'separator'`), `title`, `onClose`, `ref` → `open(ancre, 'start' \| 'end')`, `close()` | Panneau flottant rendu dans un portail (le `body`, ou le dialogue ouvert d’où il part) : un ancêtre transformé ou qui défile ne peut ni le déplacer ni le couper. `checked` fait de l’entrée un choix exclusif (`menuitemradio`, coche et libellé en couleur) ; `description` ajoute une seconde ligne ; `title` affiche un intitulé visible au-dessus des entrées. Le pointeur déplace le focus, une seule ligne surlignée. Flèches, Origine, Fin, Échap ; `shortcut` : une touche affichée à droite, active tant que le menu est ouvert, annoncée par `aria-keyshortcuts`. Se ferme au clic extérieur ou au défilement de la page et rend le focus |
| `Badge` | `tone` (`primary`, `secondary`, `tertiary`, `warning`, `neutral`, `muted`) | Pastille d’état à côté d’un nom ; un état normal s’écrit en texte simple |
| `Alert` | `tone` (`danger`, `warning`, `success`) | `danger` et `warning` interrompent le lecteur d’écran, `success` est annoncé poliment |
| `Toast` | `message` (`null` le masque), `action` (`label`, `onClick`), `placement` | Confirmation brève en bas de l’écran, annoncée poliment ; la page la retire après environ quatre secondes ; jamais pour une erreur qui demande une action | Copier un lien ou un message ne se confirme qu’après l’accord du presse-papiers ; un refus du navigateur s’annonce au lieu d’une fausse confirmation.
| `Tooltip` | `content`, un seul déclencheur focalisable, `side` (`top`, `bottom`), `align` (`start`, `center`, `end`), `describe` | Explication courte au survol (après 400 ms) ou au focus clavier ; reste quand le pointeur passe dessus, Échap la masque (WCAG 1.4.13). Liée au déclencheur par `aria-describedby`, sauf `describe={false}` quand elle répète son nom (boutons-icônes). Jamais le seul accès à une information nécessaire |
| `PanelResizer` | `value`, `min`, `max`, `onChange`, `defaultValue`, `label` | Poignée sur le bord gauche d’un panneau latéral (modèle APG « window splitter ») : un trait `primary` apparaît après un court survol, au focus et pendant le glissement ; flèches gauche et droite par pas de 16 px, Origine et Fin ; double-clic : largeur par défaut. Dans la maquette : 320 à 720 px, au moins 360 px gardés pour la conversation, largeur mémorisée dans le navigateur |
| `GroupedList` | `title`, `description`, `items`, `children(item)`, `actionLabel`, `actionIcon`, `onAction`, `disabled`, `linked` | Listes courtes gérées une à une (passkeys, sessions) ; chaque élément porte un `id` stable |
| `DataTable` | `label`, `columns` (`label`, `hidden`), `items`, `row(item)` (un `<td>` par colonne), `empty`, `footer` ; en section : `title`, `description`, `actions` | Données à parcourir et comparer (membres, journal) ; filets, sans conteneur ; défile horizontalement sur écran étroit |
| `TextField` | `label`, `help`, `error`, props d’`<input>` | Libellé toujours visible ; l’erreur dit quoi corriger |
| `Select` | `label`, `help`, `options` (`value`, `label`, `description`, `icon`, `disabled`), `value` + `onValueChange` ou `defaultValue`, `placeholder`, `name`, `disabled`, `compact` | Liste déroulante dessinée par Slook, pas celle du système : même panneau flottant que `Menu`, coche sur la valeur choisie. Modèle APG « select-only combobox » : le focus reste sur le champ, flèches, Origine, Fin, pages, Entrée, Espace, Échap, Alt+flèches et saisie des premières lettres. `name` soumet la valeur via un champ caché. `compact` : pilule dans une ligne, libellé réservé aux lecteurs d’écran |
| `SearchField` | `label` (nom accessible), `size` (`md`, `sm` pour une barre du haut), `shortcut` (« ⌘K », affiché et annoncé ; la page lie la touche), props d’`<input>` | Pilule sans libellé visible ; le raccourci s’efface pendant la saisie |
| `Checkbox` | `indeterminate`, props d’`<input>` | Pour un formulaire validé par un bouton |
| `Switch` | props d’`<input>` | Pour un réglage immédiat ; le libellé nomme le réglage |
| `Avatar` | `label`, `kind` (`person`, `agent`), `size` (`xs`, `sm`, `md`, `lg`), `src`, `seed` | Une personne est un disque coloré d’après son nom : même nom, même couleur partout (FNV-1a sur le nom normalisé, parmi 8 teintes). La couleur aide à suivre une conversation mais ne prouve pas l’identité : deux personnes peuvent la partager, le nom reste toujours écrit. Un agent est un carré arrondi à la couleur des agents. `seed` remplace `label` pour le calcul quand l’avatar est décoratif (`label` vide) |
| `Toolbar` + `ToolbarSeparator` | `label`, `variant` (`standard`, `vibrant`) | Sept actions au plus |
| `ClassificationBadge` | `level` (1 à 4), `name` | **Hérité de Sky, sans règle Slook** : aucun niveau de confidentialité n’est spécifié. À retirer, ou à adopter par une décision explicite |

Les champs acceptent les props HTML natives : contrôlés (`value` + `onChange`) ou non (`defaultValue`), au choix de la page.

Une ligne qui mène à une page contient un lien étendu avec `after:absolute after:inset-0` ; avec `GroupedList`, passer `linked`. Les actions de ligne vont dans un élément `reveal-on-hover`.

## Messagerie

**Statut : maquette, non reliée au serveur.** Les composants de [`frontend/src/ui/chat/`](../frontend/src/ui/chat/) ne font aucun appel réseau : la page les alimente et reçoit leurs actions. Maquette complète : route `/design/chat`, données fictives, envoi, réactions, fils, modification et suppression simulés en mémoire. Les états suivent le [contrat d’API](api.md) : fils, réactions, version modifiée, suppression qui garde le fil, non-lus et sourdine. Rien pour la saisie en cours, les pièces jointes ou les mentions, absentes du serveur.

| Composant | Rôle | Règles |
|---|---|---|
| `buildTimeline(messages, { firstUnreadId })` | Jours, séparateur « Nouveaux » et suites de messages d’un même auteur (moins de 5 minutes d’écart) | Chaque message connaît sa place (`single`, `first`, `middle`, `last`) : seul le premier d’une suite porte avatar, nom et heure |
| `MessageGroup` | Une suite de messages d’un même auteur | Espacement entre suites ; les lignes sont les `Message` |
| `ProfileCard` | Détail d’un membre dans le panneau de droite, ouvert depuis l’avatar ou le nom d’un message | Grand avatar (`xl`), nom, badges « Vous » ou « Agent », rôle dans l’espace, espace ; « Envoyer un message » ouvre ou crée la conversation directe (`POST /directs`), absent sur son propre profil. Seulement ce que `GET /members` renvoie : ni e-mail, ni statut, ni heure locale. Un seul panneau latéral à la fois : profil ou fil |
| `MembersDialog` | Fenêtre « Membres de #canal » ouverte depuis le bouton groupe de l’en-tête | Vous en premier avec le badge « Vous », puis par nom ; rôle à droite ; recherche au-delà de six personnes ; une ligne ouvre le profil dans le panneau de droite. L’API liste les membres d’un espace (`GET /members`) mais pas encore les participants d’un canal |
| `Message` | Une ligne pleine largeur, alignée à gauche comme toutes les autres | Le nom est en `text-body-lg` demi-gras ; avec `onOpenProfile`, le nom (souligné au survol) et l’avatar (curseur seulement) ouvrent le profil. Qui écrit se lit à l’avatar et au nom, jamais au côté ni à la couleur, y compris pour ses propres messages. Les suites n’ont qu’un avatar ; l’heure des lignes suivantes apparaît dans la marge au survol. Survol ou focus clavier visible (`:focus-visible`, pas le focus rendu après un clic) : la ligne se teinte (`bg-ink/4`, `rounded-md`) et la barre d’actions apparaît en haut à droite, en icônes seules, et reste affichée tant que son menu ou son sélecteur d’emoji est ouvert (`active`) (ajouter une réaction, répondre dans le fil, menu : modifier, copier, supprimer). Texte rendu comme du texte, jamais comme du HTML. États : envoi (atténué), échec avec « Réessayer », « (modifié) », supprimé (« Ce message a été supprimé. », le fil reste) |
| `Reactions` | Pastilles emoji et compteur, puis le bouton « Ajouter une réaction » (smiley avec un plus) | Les vôtres sont teintées et pressées ; nom accessible complet (« 👍, 2 personnes dont vous ») ; une pastille ou un compteur qui change rebondit |
| `EmojiPicker` | Sélecteur complet : raccourcis de catégories, recherche, « Fréquemment utilisés », grille par catégories, aperçu, couleur de peau | Données [emojibase-data](https://emojibase.dev/) (MIT, noms et mots-clés français), chargées à la première ouverture ; emoji postérieurs à Unicode 16 écartés, faute d’affichage fiable. Recherche sans accents, nom exact puis début du nom avant les mots-clés. Fréquents et couleur de peau gardés dans le `localStorage` du navigateur, jamais envoyés. Clavier : focus sur la recherche, Flèche bas vers la grille, Entrée choisit le premier résultat, flèches dans la grille, Échap ferme et rend le focus |
| `ThreadSummary` | « 3 réponses » sous le message d’origine, derniers auteurs, heure | Ouvre le fil dans un panneau à droite, en plein écran sous 1024 px |
| `ForwardDialog` | « Transférer ce message » : destinataire, message d’accompagnement facultatif, aperçu, « Copier le lien » | **Proposition, absente de l’API** (voir plus bas). Destinataire choisi dans une liste filtrée (modèle APG combobox), puis affiché en pastille retirable ; « Transférer » reste désactivé sans destinataire. Transférer copie le texte vers une autre audience : si la source est privée (canal privé, message direct), un avertissement nomme la source et la destination avant l’envoi. La page ne propose que les conversations où l’utilisateur peut écrire, jamais la source. Un message supprimé ne se transfère pas |
| `ForwardedQuote` | Copie citée sous le message qui la transfère : auteur, source, heure, texte | Texte rendu comme du texte ; `clamp` coupe après quatre lignes dans l’aperçu |
| `PinnedPanel` | Liste flottante des messages épinglés d’une conversation, ouverte depuis l’en-tête ; le bouton n’apparaît que s’il y a au moins une épingle | **Proposition, absente de l’API.** Auteur, jour, heure, deux lignes de texte ; un clic fait défiler jusqu’au message et le surligne brièvement ; « Retirer l’épingle » au survol ou au focus. Un message supprimé perd son épingle. Vide : dit comment épingler |
| `Composer` | Champ de saisie qui grandit avec le texte, bouton d’envoi | Entrée envoie, Maj+Entrée va à la ligne, rien pendant une composition IME. Bouton d’envoi en pilule `primary`, absent tant que le texte est vide (inerte, hors tabulation) : il s’ouvre en largeur et grandit en fondu dès la première frappe, et se referme de même. Avec `onSchedule`, la pilule se divise : envoyer, filet, chevron « Programmer l’envoi » (demain à 9 h, lundi à 9 h, heure personnalisée dans une fenêtre qui refuse le passé et au-delà de 120 jours). `value` et `onValueChange` rendent le brouillon pilotable, par exemple pour rendre un message programmé annulé |
| `DayDivider`, `UnreadDivider` | Séparateurs | « Nouveaux » toujours écrit, la couleur seule ne suffit pas |
| `ChannelsIcon` | Icône de la section « Canaux » | `#` incliné, comme celui des canaux, dans un carré très arrondi ; dessinée pour 16 px : cadre plus grand, `#` plus petit au trait plus fin (1,75), pour qu’elle respire |
| `ChannelItem` | Conversation dans la barre latérale | Ligne de 36 px ; icône (18 px) ou avatar dans une colonne fixe de 24 px, pour que les noms s’alignent ; retrait gauche fourni par la section (`--row-inset`). Public `#`, privé cadenas, direct avatar. Sélection : teinte neutre (`bg-ink/8`) et texte en gras, la couleur reste aux compteurs. Non-lus : nom en gras et compteur. Sourdine : atténué, compteur neutre, car la sourdine ne change pas ce qui est non lu |
| `SidebarSection` | Groupe de conversations (« Canaux », « Messages directs ») | Les conversations sont indentées sous le titre : leur icône tombe sous le début du texte du titre (retrait de 38 px fourni par `--row-inset`), et le surlignage garde toute la largeur. Le titre (14 px demi-gras, encre atténuée) porte une icône de 16 px, plus petite que celles des conversations (18 px), qui devient un chevron au survol ou au focus clavier ; toute la ligne replie le groupe (`aria-expanded`). Replié, seul l’actif reste et le titre affiche le total des non-lus masqués (sourdine exclue). L’action (« Ajouter un canal », « Nouveau message ») est une vraie dernière ligne, indentée comme les conversations |

En-tête d’une conversation, en `HeaderButton` alignés et espacés de 4 px : membres (icône groupe et nombre), épingles (seulement s’il y en a), un filet, puis cloche des notifications dont l’icône suit le niveau choisi (cloche, arobase, cloche barrée) et recherche.

Le fil et le profil partagent un panneau latéral redimensionnable ; sa zone de saisie a les mêmes marges que celle de la conversation, pour rester alignée.

Mise en page de la maquette : barre du haut fine (48 px) sur toute la largeur — recherche globale au centre avec ⌘K, thème à droite —, barre latérale fixe sur le fond de l’application (`surface-container`) avec le compte en bas, et contenu dans un panneau en retrait (`surface`, coin supérieur gauche `rounded-md` (16 px), filet `outline-soft`).

Pourquoi des lignes plutôt que des bulles : les canaux réunissent de nombreuses personnes et des messages longs ; une colonne unique se parcourt mieux, utilise toute la largeur et reste proche de l’historique Slack importé. Une seule disposition partout, messages directs compris.

### Propositions qui demandent le serveur

La maquette montre ces fonctions, que le [contrat d’API](api.md) ne couvre pas encore. Chacune demande une décision avant implémentation :

- **Transférer** : copie du texte et de sa référence vers une conversation où l’utilisateur peut écrire. Vérifier les droits sur la source et la destination dans la même transaction, garder un lien vers l’original plutôt qu’une copie si la suppression doit se propager, et prévenir quand la source est privée.
- **Épingler** : relation par conversation, visible de ses seuls participants, posée par un participant. L’épingle disparaît avec la suppression du message et suit les mêmes règles de visibilité que l’historique.
- **Notifications « Les mentions uniquement »** : la cloche de l’en-tête propose trois niveaux par conversation. « Mettre en sourdine » correspond à `read-state.muted`, déjà dans l’API ; « Tous les nouveaux messages » est le comportement par défaut. « Les mentions uniquement » suppose des mentions, qui n’existent pas encore, et un service de notification, absent lui aussi.
- **Participants d’un canal** : la fenêtre des membres suppose une lecture des participants d’un canal, réservée à ceux qui peuvent le voir ; l’API ne propose aujourd’hui que l’ajout et le retrait.
- **Programmer l’envoi** : file de messages à publier plus tard, visibles et annulables par leur auteur, publiés avec les droits du moment de l’envoi (un auteur retiré entre-temps ne publie rien). Le fuseau est celui de l’appareil.
- **Marquer comme non lu** : le curseur de lecture « ne recule jamais » pour que les synchronisations et onglets concurrents ne se contredisent pas. Il faut une opération explicite distincte (reculer jusqu’à un message visible donné), jamais déclenchée par une synchronisation en arrière-plan.

Le mouvement reste celui du système : une nouvelle suite de messages monte en fondu, le fil glisse depuis la droite, la barre d’actions grandit légèrement, le tout coupé sous `prefers-reduced-motion`.

## Icônes

Les icônes viennent d’[Iconoir](https://iconoir.com/) (`iconoir-react`, MIT), incluses dans le build. Ajouter la classe `icon` pour le trait et la taille, et `aria-hidden="true"` : le bouton porte le nom accessible. Une icône seule dans un bouton passe par `IconButton` et son `label` obligatoire.

```tsx
import { Plus } from 'iconoir-react';

<Plus className="icon" aria-hidden="true" />
```

## Faire évoluer

Changer un jeton ou un composant dans le même commit que cette fiche. Un composant nouveau ou modifié reçoit un test de comportement accessible dans [`components.test.tsx`](../frontend/src/ui/components.test.tsx) quand il a un état, un clavier ou une annonce.
