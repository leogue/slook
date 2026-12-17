# Client TypeScript

Types générés depuis [le contrat OpenAPI](../../backend/openapi.json), appels typés avec [openapi-fetch](https://openapi-ts.dev/openapi-fetch/) et reprise du flux temps réel. Aucun composant d’interface, aucun stockage. Destiné au client web servi sur la même origine que l’API.

```ts
import { createClient, LiveConnection, unwrap } from '@slook/client';

const api = createClient();
const path = { org, workspace };
const channels = await unwrap(
  api.GET('/v1/organizations/{org}/workspaces/{workspace}/channels', { params: { path } }),
);

const live = new LiveConnection({
  url: `wss://${location.host}/v1/organizations/${org}/workspaces/${workspace}/live`,
  cursor: savedCursor,
  sync: (after) =>
    unwrap(api.GET('/v1/organizations/{org}/workspaces/{workspace}/sync', { params: { path, query: { after } } })),
  onSync: (state) => {
    // Comparer les positions, recharger les écarts, puis enregistrer state.cursor.
  },
  onEvent: (event) => {
    // Invalider la ressource désignée par event.type.
  },
  onEnd: (status) => {
    // 401 : reconnexion par passkey. 404 : espace perdu.
  },
});
live.start();
```

- `unwrap` lève `SlookError` avec `status` et `code`. Sur `recent_authentication_required`, proposer une connexion par passkey puis relancer l’action.
- `pages` suit les curseurs `next` d’une collection.
- Les fichiers s’envoient sous forme de `Blob` ; le client fixe le type de contenu attendu. Pour un téléchargement, passer `parseAs: 'blob'`.
- `LiveConnection` rattrape avant de livrer les événements, double son délai jusqu’à 30 secondes avec une part aléatoire et s’arrête si la session ou l’accès disparaît.

## Modifier le contrat

Modifier `backend/openapi.json` avec la route concernée, puis :

```sh
cd clients/typescript
pnpm install
pnpm generate   # réécrit src/schema.ts, versionné
pnpm check      # types à jour et compilation
pnpm test
```

Pour l’utiliser depuis `frontend/`, ajouter la dépendance locale `"@slook/client": "link:../clients/typescript"`.
