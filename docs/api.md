# API locale — Axum et PostgreSQL

Démonstration de développement uniquement. Depuis la racine :

```sh
docker compose -f compose.dev.yaml up -d --build gateway
docker compose -f compose.dev.yaml run --rm --no-deps migrate cargo run --locked -p slook-server -- init
```

La première commande crée une base locale dédiée, exécute les migrations puis lance l’API derrière Caddy, sur `https://localhost:8443`. Le certificat local de Caddy n’est pas approuvé automatiquement. Ne pas désactiver la vérification TLS du système. La seconde commande est réservée au premier propriétaire vérifié et **ne fonctionne que sur une base vide**. Elle affiche les UUID d’organisation et d’espace et un secret d’enrôlement valable dix minutes. Le remettre en personne, ne jamais le partager dans une issue, une URL ou un journal. En cas d’expiration, pas de réémission automatique. Ne pas utiliser de données réelles. `docker compose -f compose.dev.yaml down` conserve les données et le certificat.

## Contrat v1

Pas de frontend fourni. Les clients doivent être servis sur la même origine HTTPS. Mutations : en-tête `Origin` exact obligatoire. Corps JSON, limite 64 Kio. Cookies `__Host-slook-flow` et `__Host-slook` Secure, HttpOnly, SameSite=Strict, Path=/ ; le navigateur les gère. Aucune session dans le JSON. Les erreurs ne reflètent pas les données reçues. Clés et sessions : voir [cycle de vie](sessions.md).

| Méthode et route | Entrée et résultat |
|---|---|
| `GET /healthz` | 204, vitalité du processus uniquement |
| `POST /v1/auth/register/start` | `{ "enrollment": "…" }` pour la première clé ; `{}` pour une clé supplémentaire en session récente. Retourne les options de création. |
| `POST /v1/auth/register/finish` | Réponse `PublicKeyCredential.toJSON()` ; 201 et ID interne de clé, **pas** de connexion automatique. |
| `POST /v1/auth/login/start` | `{}` ; options de connexion sans identifiant. |
| `POST /v1/auth/login/finish` | Assertion `PublicKeyCredential.toJSON()` ; 204 et nouvelle session. |
| `GET /v1/me` | Compte courant, jamais un rôle global. |
| `GET /v1/me/passkeys` | Liste des ID internes des clés actives. |
| `DELETE /v1/me/passkeys/{id}` | Session récente ; 409 si dernière clé, 204 sinon. |
| `POST /v1/auth/logout` ou `/v1/auth/logout-all` | 204 et suppression des cookies. La variante globale demande une session récente. |
| `GET /v1/organizations/{org}/workspaces/{workspace}` | Espace courant autorisé ; 404 pour une cible absente ou inaccessible. |

Le client convertit `publicKey` avec `PublicKeyCredential.parseCreationOptionsFromJSON()` ou `parseRequestOptionsFromJSON()`, puis appelle `navigator.credentials.create` ou `get` depuis une interaction utilisateur. Un challenge remplacé, expiré ou consommé est inutilisable. Pour une nouvelle tentative, recommencer à `start`.

## Messagerie texte

Préfixe : `/v1/organizations/{org}/workspaces/{workspace}/channels`. Les identifiants sont des UUID. L’API utilise la session, jamais un champ `author_id` fourni par le client. Les listes renvoient des tableaux JSON.

| Méthode et suffixe | Contrat |
|---|---|
| `GET` / `POST` sur le préfixe | Canaux visibles / création avec `{ "title": "Produit", "private": true }` ; le créateur devient participant. |
| `POST /{channel}/join` | Rejoindre un canal public de son espace. Pas d’auto-adhésion privée. |
| `POST /{channel}/messages` | `{ "text": "Bonjour", "thread_id": null }` ; `Idempotency-Key` UUID obligatoire. Omettre le fil ou fournir son ID pour répondre. Même clé et contenu : même ID ; contenu différent : 409. Maximum 16 Kio UTF-8. |
| `GET /{channel}/messages` | Filtre facultatif `thread_id`, recherche lexicale `q`, pagination `after` exclusive sur `seq`, ordre croissant, maximum 100 messages. |
| `PATCH /{channel}/messages/{message}` | `{ "text": "Correction" }`, auteur uniquement. `If-Match: "1"` pour modifier la version 1. Version périmée : 412, absente : 428. |
| `DELETE /{channel}/messages/{message}` | Même précondition. Remplace le corps par `null` sans supprimer le fil ni ses réponses. |
| `GET /{channel}/changes?after=0` | 100 changements au maximum. Reprendre après le dernier `seq` du flux, distinct du curseur d’historique. `version` est la version de l’événement ; `current_version` et `text` reflètent l’état courant. |

Chaque écriture de message ajoute un changement et une référence dans l’outbox dans la même transaction. Aucun worker de livraison ni historique des anciens textes à ce stade. La recherche est lexicale (`simple`), sans embeddings. Les canaux privés ne sont visibles que des participants, y compris pour un administrateur. Voir [migration 4](../backend/migrations/0004_messaging.sql).

## Exploitation et limites

- Mode `serve` : `SLOOK_APP_URL`, `SLOOK_IDENTITY_URL`, `SLOOK_ORIGIN` (HTTPS canonique sans slash final), `SLOOK_BIND` (par défaut `127.0.0.1:8080`). Le port HTTP interne ne doit pas être publié directement. Mode `migrate` et `init` : uniquement `SLOOK_MIGRATOR_URL` et, pour `init`, `SLOOK_ORG_NAME`. Les trois rôles sont séparés ; les mots de passe factices de Compose ne sont pas ceux des utilisateurs.
- Au plus 1 024 cérémonies par processus, durée 120 s, consommation sous verrou avant décodage de la réponse. Une seule instance, pas de reprise des cérémonies après redémarrage. Le code ne fournit pas encore de quotas par client, de protection distribuée contre la saturation, de politique de sauvegarde ou de récupération de compte.
- Ce déploiement local ne démontre ni TLS hybride de bout en bout, ni sécurité de production. Aucune clé matérielle ou plateforme biométrique physique n’a été validée. Les politiques de récupération, les tests de charge, les délais de requête et la configuration des certificats restent à étudier avant exposition réseau.
