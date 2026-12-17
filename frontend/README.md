# Frontend

Client web de Slook : application monopage React avec [TanStack Router](https://tanstack.com/router) (routes par fichiers) et [TanStack Query](https://tanstack.com/query), construite par Vite et stylée avec Tailwind CSS v4. Le choix est une proposition : voir [ADR-015](../docs/decisions.md#adr-015--client-web-monopage-tanstack-proposé).

**État : initialisation.** Le client contient le design system et une page de démonstration. Aucun appel au serveur, aucune authentification ni donnée réelle.

## Démarrer

Prérequis : Node.js 24 ou ultérieur et pnpm (version fixée par `packageManager` dans `package.json`).

```sh
cd frontend
pnpm install
pnpm dev        # http://localhost:5173, catalogue sur /design
```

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
  ui/                 design system : jetons (theme.css) et composants
    index.ts          importé via l’alias "#ui"
  test/setup.ts       configuration de Vitest
```

Les composants s’importent depuis `#ui` (champ `imports` de `package.json`). Les règles visuelles et l’usage de chaque composant sont décrits dans [le design system](../docs/design-system.md).

## Règles

- Données d’exemple fictives uniquement : jamais de contenu, adresse ou jeton issu d’un export réel.
- Contenu importé ou produit par un agent : du texte à afficher, jamais du HTML injecté.
- Polices et icônes servies par le build : aucune ressource tierce chargée à l’exécution.
