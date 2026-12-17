# Slook

Plateforme de collaboration pour les équipes qui souhaitent quitter Slack sans perdre l’historique, les droits d’accès ni le contexte de leurs décisions.

**État : développement, sans déploiement de production.** Le monorepo contient un [workspace Rust](backend/README.md), un [client web](frontend/README.md), un [client TypeScript généré](clients/typescript/README.md), l’infrastructure de développement et les spécifications.

- `slook-import inspect` analyse un export Slack public (ZIP ou dossier) en lecture seule et produit un rapport JSON agrégé.
- `slook-domain` définit les règles d’accès des utilisateurs et de préparation des messages.
- `slook-storage` vérifie l’accès aux espaces dans PostgreSQL.
- `slook-auth` vérifie en mémoire l’enregistrement et l’authentification par [passkey](docs/passkeys.md), sans délivrer de session.

- `slook-server` expose l’[API HTTP et WebSocket locale](docs/api.md) : passkeys, membres, canaux, directs, fils, réactions, non-lus et recherche. Le développement local utilise RustFS pour les fichiers S3 privés. La [recherche hybride](docs/search.md) propose un encodeur Clipstral facultatif pour le texte et les images. Un ZIP Slack compatible peut être [préparé puis publié](docs/migration/contract.md) en canaux privés dans une organisation vide, avec texte et fils uniquement.

## Démarrage avec Docker Compose

Depuis la racine, avec Docker et Compose v2 ou ultérieur :

```sh
docker compose run --build --rm backend
```

Cette commande exécute les contrôles Rust puis quitte. Pour tester les migrations et l’isolation sur PostgreSQL jetable, lancer séparément `sh backend/test-postgres.sh`. Voir le [guide backend](backend/README.md) et le [modèle de sécurité SQL](docs/postgres.md).

Pour essayer le client web avec l’API locale, suivre le [guide du client](frontend/README.md#lancer-avec-le-serveur).

## Premier parcours visé

1. Un administrateur simule une migration Slack et vérifie les écarts avant publication.
2. Une collaboratrice s’inscrit par passkey, rejoint les canaux autorisés et retrouve une discussion, y compris si elle ne se souvient pas des mots exacts.
3. Elle demande à un agent pourquoi une décision a été prise. Il propose une réponse privée, avec les messages sources. Elle peut la corriger, la valider ou la rejeter.

Le premier livrable est plus petit : un **inspecteur local d’export Slack**, en Rust, sans réseau ni base de données. Le premier pilote ne promet ni migration exhaustive des conversations privées ni chiffrement de bout en bout.

## Lire le projet

- [Guide de lecture et état des choix](docs/README.md)
- [Vision produit et comparaison des approches](docs/vision.md)
- [Domaine Rust : identités, espaces et publications](docs/domain.md) · [Tests métier](backend/crates/slook-domain/tests/domain.rs)
- [Architecture du backend](docs/architecture.md) · [Modèle de données](docs/data-model.md) · [Décisions techniques](docs/decisions.md)
- [Sécurité](docs/security.md) · [Recherche hybride](docs/search.md) · [Agents](docs/agents.md)
- [Plan de réalisation et critères de passage](docs/roadmap.md)

## Contribuer

Lire [CONTRIBUTING.md](CONTRIBUTING.md) et [AGENTS.md](AGENTS.md) avant une modification. Utiliser uniquement des exemples synthétiques dans le dépôt. Garder les exports réels hors du projet : `.gitignore` n’est pas un contrôle d’accès.

## Licence

Slook est distribué sous la [GNU Affero General Public License, version 3 uniquement](LICENSE) (`AGPL-3.0-only`).
