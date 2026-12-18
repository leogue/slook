# Frontend

Client web de Slook : application monopage React avec [TanStack Router](https://tanstack.com/router) (routes par fichiers) et [TanStack Query](https://tanstack.com/query), construite par Vite et stylée avec Tailwind CSS v4. Le choix est une proposition : voir [ADR-015](../docs/decisions.md#adr-015--client-web-monopage-tanstack-proposé).

**État : développement.** Connexion par passkey, conversations en direct, équipe et réglages reposent sur l’[API](../docs/api.md). Utiliser des données fictives uniquement.

## Démarrer

Prérequis : Node.js 24 ou ultérieur et pnpm (version fixée par `packageManager` dans `package.json`). Le [client TypeScript](../clients/typescript/README.md) est lié depuis ses sources : installer aussi ses dépendances.

```sh
(cd clients/typescript && pnpm install)
cd frontend
pnpm install
pnpm dev        # catalogue sur http://localhost:5173/design
```

### Lancer avec le serveur

Les passkeys et les cookies exigent la même origine que l’API : ouvrir `https://localhost:8443`, pas le port de Vite. Depuis la racine, avec Docker :

```sh
(cd frontend && pnpm build)
docker compose -f compose.dev.yaml -f compose.web.yaml up -d --build gateway
docker compose -f compose.dev.yaml run --rm --no-deps migrate cargo run --locked -p slook-server -- init
```

La dernière commande ne sert qu’une fois : elle affiche le code d’enrôlement à saisir dans « J’ai un code d’invitation ». Préfixer par `-e SLOOK_OWNER_NAME="Prénom Nom"` après `run` pour nommer le propriétaire. Voir [l’API locale](../docs/api.md) pour ses limites et le certificat.

### Plusieurs comptes en local

Une fois le propriétaire connecté une fois, une entreprise fictive complète (huit personnes, sept canaux dont un privé, fils, réactions, épingles, messages directs et mentions vers vous) :

```sh
sh infra/dev/demo.sh seed               # une seule fois par base locale
sh infra/dev/demo.sh open               # une fenêtre Chrome connectée par personne
sh infra/dev/demo.sh open ines hugo     # seulement ces personnes ; « list » pour les noms
```

Il faut `uv` et Google Chrome. Chaque personne a une passkey logicielle dont la clé est gardée dans `~/.slook-demo.json` (lisible par vous seul), pour la reconnecter à chaque `open`. Ces clés n’ouvrent que les comptes fictifs de la base jetable. Après une réinitialisation de la base, supprimer ce fichier avant `seed`.

Pour inscrire vous-même des personnes avec de vraies passkeys :

```sh
sh infra/dev/people.sh                      # Alice Martin, Bruno Lefèvre, Chloé Garnier
sh infra/dev/people.sh "Nora Petit" "Yanis Roux"
```

Les codes arrivent dans `~/slook-codes.txt`. Le script ouvre l’accès de chaque personne dès sa première connexion (un quart d’heure au plus, sinon passer par « Équipe »). Une session par profil de navigateur : ouvrir un profil Chrome (ou une fenêtre de navigation privée, ou un autre navigateur) par personne. Les passkeys portent le nom saisi à l’inscription : plusieurs comptes peuvent cohabiter dans le même trousseau, l’appareil demande lequel utiliser.

Pour travailler avec le rechargement à chaud, lancer `pnpm dev`, puis la passerelle avec `SLOOK_WEB=web-dev` devant la même commande `docker compose … up`. Sous Linux, ajouter `--host` à `pnpm dev`.

| Commande | Rôle |
|---|---|
| `pnpm check` | Lint et formatage (Biome) puis types (`tsc --noEmit`) |
| `pnpm test` | Tests de composants (Vitest, Testing Library, jsdom) |
| `pnpm build` | Construction dans `dist/` puis vérification des types |
| `pnpm format` | Applique le formatage et le tri des imports |

La CI exécute `pnpm check`, `pnpm test` et `pnpm build` (job `frontend`).

## Organisation

```text
src/
  main.tsx            point d’entrée : QueryClient, routeur
  routes/             une route par fichier (TanStack Router)
  routeTree.gen.ts    généré par le plugin Vite, versionné, ne pas modifier
  app/                sans affichage : API, session en direct, passkeys, conversions, thème
  features/           écrans : conversation, barre latérale, listes, messages, réglages
  ui/                 design system : jetons (theme.css) et composants
    index.ts          importé via l’alias "#ui"
  test/setup.ts       configuration de Vitest
```

Les composants s’importent depuis `#ui` (champ `imports` de `package.json`). Les règles visuelles et l’usage de chaque composant sont décrits dans [le design system](../docs/design-system.md).

## Fonctionnement

- `app/session.ts` ouvre une connexion par espace. Un événement n’apporte jamais de contenu : il indique quoi relire. Les conversations déjà ouvertes rejouent le journal `/changes` ; le reste invalide une requête TanStack Query.
- Un message en cours d’envoi garde la même clé d’idempotence après un échec : « Réessayer » ne publie pas deux fois.
- `app/auth.ts` : `recent(action)` ouvre la confirmation par passkey seulement si le serveur la demande, puis relance l’action.
- Le serveur décide des droits ; l’interface masque seulement ce qu’il refuserait.
- Le brouillon suit la personne d’un appareil à l’autre. Si un autre appareil a écrit entre-temps, le texte affiché reste et ne remplace l’autre qu’à la frappe suivante.
- Le sélecteur en haut à gauche liste les espaces de toutes les organisations du compte. À la première visite, une fenêtre propose de compléter le profil (prénom, nom, e-mail professionnel, poste) à partir du nom saisi avec le code.
- Fichiers : glisser-déposer sur la conversation ou le fil, coller dans le champ, ou le trombone. Jusqu’à 10 fichiers par message, 1 Go chacun, envoyés l’un après l’autre après le message. Chaque fichier en cours montre sa progression sous le message, avec Annuler ; au-delà de 8 Mo il part en parties de 8 Mo, chacune réessayée après une coupure passagère. Un fichier en échec reste affiché avec Réessayer, et quitter la page pendant un envoi demande confirmation. Au-delà de 8 Mo, ni aperçu ni visionneuse : le navigateur télécharge le fichier lui-même, sous son nom. Le nom du fichier est envoyé pour l’affichage ; l’icône et l’aperçu suivent le type lu par le serveur dans les octets, jamais l’extension seule. Une image s’affiche dans le message ; un PDF montre sa première page si le [service de rendu](../compose.pdf.yaml) tourne (`-f compose.pdf.yaml` dans les commandes ci-dessus). Un clic sur une image ou un PDF ouvre la visionneuse plein écran, sans télécharger. Un PDF se lit en faisant défiler toutes ses pages, avec l’indicateur de page et le zoom (50 à 200 %) ; Échap ferme. Chaque page est rendue par ce service quand elle approche de l’écran, une à la fois, jamais par le navigateur. Tout le reste (zip, tableur, texte…) est une carte à télécharger.
- Recherche : le champ du haut ou ⌘K (Ctrl+K) ouvre une palette au-dessus de la page. Les filtres sont des jetons (« # dans:canal », « de:personne ») ; « Dans ce canal » et « De moi » les ajoutent, Retour arrière retire le dernier. Les suggestions proposent les résultats partout ou dans la conversation ouverte, les conversations et les personnes dont le nom correspond, puis les cinq dernières recherches de l’espace. La loupe de l’en-tête d’une conversation ouvre la palette avec son jeton. Les résultats (`/w/…/v/search?q=…&in=…&from=…`) remplacent la conversation, mots surlignés.
- Notifications, Fils suivis et Enregistrés remplacent aussi la conversation, chacun à son adresse (`/w/…/v/inbox`, `following`, `saved`). Le panneau de droite reste pour ce qui accompagne une conversation : fil, détails, profil.
- Dans le navigateur : thème, largeur du panneau, sections repliées, dernier espace et dernier canal ouverts (identifiants), emoji fréquents, cinq dernières recherches par espace. Aucun message.

### Canaux, groupes et mentions

- Liste des membres d’un canal : le propriétaire nomme ou retire des gestionnaires, transfère la propriété et retire un participant ; un gestionnaire retire un participant ordinaire. Le menu « … » de chaque ligne n’affiche que ce que le serveur accepterait.
- Détails du canal, pour le propriétaire : rendre privé ou public (tout l’historique devient lisible par l’espace, la fenêtre de confirmation le dit), droits « Publier » et « Modérer » confiés à des groupes, suppression définitive d’un canal archivé après saisie de son nom.
- Page « Équipe », pour l’administration : créer, renommer et supprimer des groupes, choisir leurs membres (jamais d’invités).
- Mentions : « @nom-du-groupe » notifie les membres du groupe déjà présents dans le canal ; « @canal » notifie tous les participants, pour le propriétaire du canal seulement. Le serveur accepte une mention de groupe seule : si le message cite aussi des personnes, un message prévient que seuls les membres du groupe seront notifiés.
- « (modifié) » sur l’un de vos messages ouvre ses versions précédentes, visibles par vous seul.

### Pas encore dans l’interface

Création d’organisation en libre-service et annuaire d’entreprise (proposés, [ADR-016](../docs/decisions.md#adr-016--création-dorganisation-en-libre-service-et-annuaire-dentreprise-proposé)), import Slack, missions d’agents, création et partage d’espaces, export, recherche par image. L’API les propose déjà. Toujours un seul fichier par message : le serveur n’en accepte pas davantage.

## Règles

- Données d’exemple fictives uniquement : jamais de contenu, adresse ou jeton issu d’un export réel.
- Contenu importé ou produit par un agent : du texte à afficher, jamais du HTML injecté.
- Polices et icônes servies par le build : aucune ressource tierce chargée à l’exécution.
