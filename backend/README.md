# Backend Rust

Workspace Cargo autonome. `slook-import inspect` analyse les canaux publics d’un dossier Slack décompressé sous macOS ou Linux. Pas encore d’API ou de connexion SQL.

## Inspecter un dossier (depuis la racine)

Construire le binaire avant de lui présenter les données. Le binaire n’utilise pas le réseau, contrairement au premier téléchargement des dépendances Cargo.

```sh
cargo build --manifest-path backend/Cargo.toml --locked -p slook-import
backend/target/debug/slook-import inspect --source "/chemin/vers/export" --format json
```

Choisir directement le dossier contenant `users.json` (ou `org_users.json`) et `channels.json`, pas le ZIP. Ne pas modifier le dossier pendant la lecture. Le [contrat d’inspection](../docs/migration/contract.md) détaille les limites et les codes de sortie. Le rapport ne contient que des compteurs et des statuts, mais ces agrégats peuvent eux-mêmes être confidentiels.

## Docker Compose (depuis la racine du dépôt)

```sh
docker compose run --build --rm backend
docker compose run --rm backend cargo run --locked -p slook-import -- --version
```

La première commande lance formatage en mode vérification, Clippy et tests, puis quitte. Seul `backend/` est monté, en lecture seule. La compilation et le registre Cargo utilisent des volumes Docker. Ne pas placer d’export ou de secret dans ce dossier. Reconstruire avec `--build` après modification de `Dockerfile.dev`.

## Base facultative

```sh
docker compose up -d --wait db
docker compose exec db psql -U slook_dev -d slook -c 'SELECT vector_dims($$[1,2]$$::vector);'
docker compose --profile db down
```

PostgreSQL 17 et pgvector ne sont pas requis par la CLI. Pas de port publié sur l’hôte. Le mot de passe de démonstration et le rôle de bootstrap privilégié sont strictement réservés à cette base locale sans données réelles. Prévoir un autre rôle restreint avant la connexion du serveur. Le script SQL d’initialisation ne tourne que sur un volume vide. `down` conserve les données ; `down --volumes` les détruit, caches inclus.

## Sans Docker

Avec Rust stable (image de développement : 1.99.1), rustfmt et Clippy :

```sh
cd backend
sh ci.sh
cargo run --locked -p slook-import -- --help
```

Pour formater ou modifier les dépendances, utiliser Cargo localement et versionner `Cargo.lock`.
