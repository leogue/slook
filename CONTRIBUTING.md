# Contribuer à Slook

Lire le [guide du backend](backend/README.md) et les [règles du projet](AGENTS.md). Les contributions sont soumises à la [même licence que Slook](LICENSE) (`AGPL-3.0-only`). Vérifier que les dépendances et contenus ajoutés sont compatibles avec cette licence.

## Branches et versions

- `main` : base stable et versions publiables, branche par défaut souhaitée sur GitHub.
- `develop` : intégration. Créer les branches courtes `feat/...`, `fix/...`, `docs/...` ou `chore/...` depuis `develop`. Ouvrir les PR vers `develop` explicitement.
- Livraison : PR `develop` → `main` par **merge commit** pour garder l’ascendance, puis tag annoté `vX.Y.Z` sur le commit livré. Pas de release pour la seule initialisation.
- Urgence : `hotfix/...` depuis `main`, PR vers `main`, puis reporter `main` dans `develop` par PR. Ne pas réécrire les branches partagées.

```sh
git switch develop
git pull --ff-only  # une fois le dépôt distant configuré
git switch -c feat/slack-inspection
docker compose run --build --rm backend
```

## Revue

Utiliser [Conventional Commits](https://www.conventionalcommits.org/) : `feat(import): report unknown blocks`. Garder chaque PR ciblée, préciser le besoin, les tests et les conséquences sur les droits ou les migrations. Préférer le squash pour les branches courtes. Ne joindre que des données synthétiques. Ne jamais publier de vulnérabilité ou d’export privé dans une issue.

## Configuration GitHub à appliquer avant ouverture

Activer le signalement privé des vulnérabilités, la détection des secrets et les protections de push. Pour `main` et `develop`, imposer les PR, le contrôle `backend`, la résolution des conversations et interdire suppression et push forcé. Exiger une approbation indépendante dès qu’un second mainteneur est disponible. Ne pas exiger d’historique linéaire si les fusions de livraison conservent leurs deux parents. Ces règles ne sont pas imposées par un simple clone Git.
