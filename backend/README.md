# Backend Rust

Workspace Cargo autonome. Le premier binaire `slook-import` gère uniquement `--help` et `--version`. Voir le [contrat prévu](../docs/migration/contract.md). Pas encore d’API ou de connexion SQL.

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
