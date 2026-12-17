# Backend Rust

Workspace Cargo autonome. `slook-domain` contient les règles métier et `slook-storage` est l’adaptateur PostgreSQL. La commande `slook-import inspect` analyse les canaux publics d’un dossier ou ZIP Slack sous macOS ou Linux, sans connexion SQL. `slook-server` expose l’[API HTTP et WebSocket](../docs/api.md) avec authentification par passkey.

## Tester les passkeys (depuis la racine)

```sh
cargo test --manifest-path backend/Cargo.toml --locked -p slook-auth
```

La suite utilise un authentificateur logiciel en mémoire, sans clé personnelle, domaine réel ni base de données. Le [contrat des cérémonies](../docs/passkeys.md) distingue ce qui est vérifié de la future gestion des comptes et sessions.

## Inspecter un dossier (depuis la racine)

Construire le binaire avant de lui présenter les données. Le binaire n’utilise pas le réseau, contrairement au premier téléchargement des dépendances Cargo.

```sh
cargo build --manifest-path backend/Cargo.toml --locked -p slook-import
backend/target/debug/slook-import inspect --source "/chemin/vers/export" --format json
```

Choisir le dossier ou le ZIP contenant directement à sa racine `users.json` (ou `org_users.json`) et `channels.json`. Ne pas modifier le dossier pendant la lecture. Le [contrat d’inspection](../docs/migration/contract.md) détaille les limites et les codes de sortie. Le rapport ne contient que des compteurs et des statuts, mais ces agrégats peuvent eux-mêmes être confidentiels.

## Docker Compose (depuis la racine du dépôt)

```sh
docker compose run --build --rm backend
docker compose run --rm backend cargo run --locked -p slook-import -- --version
```

La première commande lance formatage en mode vérification, Clippy et tests, puis quitte. Seul `backend/` est monté, en lecture seule. La compilation et le registre Cargo utilisent des volumes Docker. Ne pas placer d’export ou de secret dans ce dossier. Reconstruire avec `--build` après modification de `Dockerfile.dev`.

## Test navigateur facultatif

Depuis la racine du dépôt, avec Docker Compose, Google Chrome et les modules Python `playwright` et `jsonschema` installés, construire le client web (`pnpm build` dans `frontend/`), libérer `127.0.0.1:8443` puis lancer `python3 backend/tests/browser.py`. Le test démarre un projet Compose aléatoire, emploie une passkey CTAP2 virtuelle et ne modifie pas les certificats de confiance du système. Le scénario couvre aussi la panne et la reprise de RustFS, le rendu PDFium d’un PDF synthétique, la recherche par page et le retrait. Il se termine par le [client web](tests/webapp.py), piloté par ses boutons et ses champs : invitation, approbation, messages en direct, fils, fichiers, recherche, petit écran et retrait d’accès. Le modèle est simulé, sans téléchargement de poids. Seul le contexte navigateur de test accepte le certificat local. Les données synthétiques et les volumes de ce projet sont supprimés à la sortie normale ou en cas d’échec du scénario.

Le parcours couvre notamment la non-réutilisation du défi, les messages, réactions, changements, recherche, curseurs de lecture et fermeture du WebSocket après déconnexion. Plusieurs personnes connectées en même temps vérifient ensuite publications simultanées, présence, frappe, reprise après coupure et perte d’accès. Chaque échange JSON est comparé au [contrat OpenAPI](openapi.json) ; les opérations non parcourues sont listées à la fin. Il ne valide pas les authentificateurs matériels.

## Tests PostgreSQL isolés

```sh
sh backend/test-postgres.sh
```

Cette suite est distincte de `cargo test --workspace`. Elle lance huit bases PostgreSQL 17 jetables dans un projet Compose dédié, applique les migrations SQLx et vérifie la RLS avec des connexions distinctes. Pas de `DATABASE_URL` à fournir ni de volume de développement monté. Les identifiants de test ne servent qu’à ce scénario. Voir [persistance et RLS](../docs/postgres.md).

## Base de développement facultative

```sh
docker compose up -d --wait db
docker compose exec db psql -U slook_dev -d slook -c 'SELECT vector_dims($$[1,2]$$::vector);'
docker compose --profile db down
```

PostgreSQL 17 et pgvector ne sont pas requis par la CLI. Pas de port publié sur l’hôte. Le mot de passe de démonstration et le rôle de bootstrap privilégié sont strictement réservés à cette base locale sans données réelles. Ce service n’installe ni les rôles `slook_app` et `slook_migrator`, ni les migrations. Ne pas utiliser `slook_dev` comme rôle applicatif. Le script SQL d’initialisation ne tourne que sur un volume vide. `down` conserve les données ; `down --volumes` les détruit, caches inclus.

## Sans Docker

Avec Rust stable (image de développement : 1.99.1), rustfmt et Clippy :

```sh
cd backend
sh ci.sh
cargo run --locked -p slook-import -- --help
```

Pour formater ou modifier les dépendances, utiliser Cargo localement et versionner `Cargo.lock`.
