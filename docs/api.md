# API locale — Axum et PostgreSQL

Démonstration de développement uniquement. Depuis la racine :

```sh
docker compose -f compose.dev.yaml up -d --build gateway
docker compose -f compose.dev.yaml run --rm --no-deps migrate cargo run --locked -p slook-server -- init
```

`init` lit `SLOOK_ORG_NAME` et, en option, `SLOOK_OWNER_NAME` (nom affiché du propriétaire, « Propriétaire » sinon). `init` et `provision` exigent une sortie vers un terminal privé. Hors terminal, ils refusent de créer le compte avant toute écriture. L’option `--allow-secret-stdout` est réservée aux automatisations qui capturent le secret en mémoire sans journaliser la sortie, comme le test Chrome. Ne pas l’utiliser dans une commande dont la sortie est archivée.

La première commande crée une base locale dédiée, exécute les migrations puis lance l’API derrière Caddy, sur `https://localhost:8443`. Le certificat local de Caddy n’est pas approuvé automatiquement. Ne pas désactiver la vérification TLS du système. La seconde commande est réservée au premier propriétaire vérifié et **ne fonctionne que sur une base vide**. Elle affiche les UUID d’organisation et d’espace et un secret d’enrôlement valable dix minutes. Le remettre en personne, ne jamais le partager dans une issue, une URL ou un journal. En cas d’expiration, pas de réémission automatique. Ne pas utiliser de données réelles. Ajouter `-f compose.web.yaml` pour servir aussi le [client web](../frontend/README.md) sur la même adresse. `docker compose -f compose.dev.yaml down` conserve les données et le certificat.

## Contrat v1

[`backend/openapi.json`](../backend/openapi.json) décrit toutes les routes, entrées, réponses et erreurs (OpenAPI 3.1), ainsi que les messages WebSocket (`LiveEvent`, `LiveCommand`). Un test Rust échoue si une route du serveur manque au contrat, ou l’inverse. Le test Chrome compare les échanges réels aux schémas. Les types et appels TypeScript en sont [générés](../clients/typescript/README.md). Cette page explique les règles métier.

Les clients doivent être servis sur la même origine HTTPS. Mutations : en-tête `Origin` exact obligatoire. Corps JSON, limite 64 Kio. Cookies `__Host-slook-flow` et `__Host-slook` Secure, HttpOnly, SameSite=Strict, Path=/ ; le navigateur les gère. Aucun jeton de session dans le JSON. Clés et sessions : voir [cycle de vie](sessions.md).

### Erreurs

Toute erreur renvoie `application/problem+json`, sans reprendre les données reçues ni un diagnostic interne :

```json
{ "title": "Precondition Failed", "status": 412, "code": "version_mismatch" }
```

| Statut | `code` | Réaction du client |
|---|---|---|
| 400, 415, 422 | `invalid_request`, `unsupported_media_type`, `invalid_content` | Corriger la requête. |
| 401 | `unauthenticated` | Se connecter par passkey. |
| 403 | `recent_authentication_required` | Session valide mais connexion de plus de cinq minutes : refaire la connexion, puis relancer l’action. |
| 403 | `origin_denied` | Origine absente ou différente, pour une mutation ou un WebSocket. |
| 404 | `not_found` | Absent ou inaccessible, sans distinction. |
| 409 | `conflict` | État incompatible ou clé d’idempotence déjà utilisée pour un autre contenu. |
| 410 | `cursor_expired` | Repartir sans curseur. |
| 412, 428 | `version_mismatch`, `precondition_required` | Relire, puis renvoyer avec la version courante. |
| 429, 503 | `too_many_requests`, `unavailable` | Réessayer plus tard, avec la même clé d’idempotence. |

### Collections

Toute liste renvoie `{ "items": […], "next": … }`. `next` est `null` à la fin ; sinon, le renvoyer tel quel dans `after` (ordre croissant) ou `before` (ordre décroissant) selon la route, avec les mêmes filtres. Les curseurs sont exclusifs. Une page pleine peut être suivie d’une page vide. Les listes sans paramètre de curseur tiennent en une réponse et renvoient toujours `next: null`. L’export conserve son format JSONL.

### Identité

| Méthode et route | Entrée et résultat |
|---|---|
| `GET /healthz` | 204, vitalité du processus uniquement |
| `POST /v1/auth/register/start` | `{ "enrollment": "…" }` pour la première clé ; `{}` pour une clé supplémentaire en session récente. Retourne les options de création. |
| `POST /v1/auth/register/finish` | Réponse `PublicKeyCredential.toJSON()` ; 201 et ID interne de clé, **pas** de connexion automatique. |
| `POST /v1/auth/login/start` | `{}` ; options de connexion sans identifiant. |
| `POST /v1/auth/login/finish` | Assertion `PublicKeyCredential.toJSON()` ; 204 et nouvelle session. |
| `GET /v1/me` | Compte courant, jamais un rôle global. |
| `GET /v1/me/workspaces` | Espaces que le compte peut ouvrir, toutes organisations confondues : `org_id`, `id`, `name`. Liste vide tant qu’aucun accès n’est approuvé. Chaque organisation vérifie elle-même l’appartenance active ; la table qui oriente la recherche n’accorde aucun droit. |
| `GET /v1/me/passkeys` | Clés actives : `id` interne seulement. |
| `GET /v1/me/sessions` | Session récente ; jusqu’à 100 sessions actives du compte pour ce RP, session courante en premier. Identifiant de gestion aléatoire, `current`, clé interne et dates seulement. |
| `DELETE /v1/me/sessions/{id}` | Session récente ; révoque une autre session active du même compte, sans retirer sa clé. Pour la session courante utiliser `logout`. |
| `GET /v1/me/security-events` | Session récente ; 50 derniers événements de sécurité du compte, type et horodatage uniquement. |
| `DELETE /v1/me/passkeys/{id}` | Session récente ; 409 si dernière clé, 204 sinon. |
| `POST /v1/auth/logout` ou `/v1/auth/logout-all` | 204 et suppression des cookies. La variante globale demande une session récente. |
| `GET /v1/organizations/{org}/workspaces/{workspace}` | Espace courant autorisé ; 404 pour une cible absente ou inaccessible. |

Le client convertit `publicKey` avec `PublicKeyCredential.parseCreationOptionsFromJSON()` ou `parseRequestOptionsFromJSON()`, puis appelle `navigator.credentials.create` ou `get` depuis une interaction utilisateur. Un challenge remplacé, expiré ou consommé est inutilisable. Pour une nouvelle tentative, recommencer à `start`.

## Messagerie texte

Préfixe : `/v1/organizations/{org}/workspaces/{workspace}/channels`. Les identifiants sont des UUID. L’API utilise la session, jamais un champ `author_id` fourni par le client. Listes au format des [collections](#collections).

| Méthode et suffixe | Contrat |
|---|---|
| `GET` / `POST` sur le préfixe | Canaux visibles / création avec `{ "title": "Produit", "private": true }` ; le créateur devient participant. |
| `POST /{channel}/join` | Rejoindre un canal public de son espace. Pas d’auto-adhésion privée. |
| `POST /{channel}/messages` | `{ "text": "Bonjour", "thread_id": null }` ; `Idempotency-Key` UUID obligatoire. Omettre le fil ou fournir son ID pour répondre. Même clé et contenu : même ID ; contenu différent : 409. Maximum 16 Kio UTF-8. |
| `GET /{channel}/messages` | Filtre facultatif `thread_id`, recherche lexicale `q`, 100 messages par page. `after` sur `seq` : ordre croissant (défaut, depuis 0). `before` : du plus récent au plus ancien ; partir de `last_seq` + 1 pour ouvrir un canal sur ses derniers messages. Les deux ensemble : 422. `roots=true` ne garde que le premier message de chaque fil. Chaque message porte `reacted` (ses propres réactions) et `thread` (nombre de réponses, dernière date, trois auteurs au plus), `null` pour une réponse. |
| `PATCH /{channel}/messages/{message}` | `{ "text": "Correction" }`, auteur uniquement. `If-Match: "1"` pour modifier la version 1. Version périmée : 412, absente : 428. |
| `DELETE /{channel}/messages/{message}` | Même précondition. Remplace le corps par `null` sans supprimer le fil ni ses réponses. |
| `GET /{channel}/changes?after=0` | 100 changements au maximum. Reprendre après le dernier `seq` du flux, distinct du curseur d’historique. `version` est la version de l’événement ; `current_version` et `text` reflètent l’état courant, comme `created_at`, `reacted` et `thread`. Une réponse ne produit pas de changement sur le premier message de son fil : relire son résumé avec `thread_id` et `roots=true`. |

Chaque écriture de message ajoute un changement et une référence dans l’outbox dans la même transaction. Aucun worker de livraison ni historique des anciens textes à ce stade. Le filtre `q` de l’historique est lexical (`simple`). Les canaux privés ne sont visibles que des participants, y compris pour un administrateur. Voir [migration 4](../backend/migrations/0004_messaging.sql).

## Administration des canaux

Sous `/v1/organizations/{org}/workspaces/{workspace}`, `GET /channels/{channel}` donne la même fiche que `GET /channels` : `title`, `topic`, `description`, `kind`, `archived`, `settings_version`, `posting`, `role`, `can_post`, préférences et curseurs. `role` vaut `owner`, `manager`, `participant` ou `null` pour un non-participant ou un direct. Le rôle d’organisation ne confère pas de droits de gestion du canal.

`PATCH /channels/{channel}` demande une authentification récente et `If-Match: "1"` pour `settings_version` 1. Envoyer **une action par requête**. En cas de succès, conserver la nouvelle `settings_version` renvoyée. `428` si la version manque, `412` si elle est périmée, `409` pour une transition impossible, `404` pour une ressource absente ou inaccessible. Les paramètres n’avancent pas le curseur des messages : relire la fiche après modification et à la reconnexion.

| Exemple JSON | Effet et autorisation |
| --- | --- |
| `{"action":"edit","title":"Produit","topic":"Livraison","description":"Équipe produit"}` | Propriétaire ou gestionnaire. Un à trois champs, respectivement 100, 250 et 2 000 caractères. Une chaîne vide efface le sujet ou la description. |
| `{"action":"promote","principal_id":"…"}` / `demote` | Le propriétaire nomme ou retire un gestionnaire parmi les participants humains actifs. Plusieurs gestionnaires sont possibles. |
| `{"action":"transfer","principal_id":"…"}` | Le propriétaire cède le canal à un participant humain actif. Il redevient simple participant et peut alors partir. Les agents de l’ancien propriétaire sont retirés. |
| `{"action":"posting","posting":"managers"}` | Le propriétaire réserve les messages, réponses, corrections et nouveaux fichiers aux gestionnaires, aux groupes autorisés à publier et à lui-même. `participants` rétablit le mode normal. Réactions et suppression de ses propres messages restent possibles. |
| `{"action":"archive"}` / `restore` | Propriétaire. L’archive reste consultable par les lecteurs autorisés. Restaurer avant de modifier ses paramètres. |
| `{"action":"make_private"}` | Propriétaire. Seuls les participants actuels conservent l’accès. Cela ne récupère pas les copies déjà téléchargées. |
| `{"action":"publish_history","confirm_seq":42}` | Propriétaire. **Tout l’historique et ses fichiers deviennent lisibles par chaque membre de l’espace.** Présenter cette conséquence avant confirmation ; `confirm_seq` doit correspondre au `last_seq` consulté. Ne jamais réessayer automatiquement après un `412`. |

- `DELETE /channels/{channel}?confirm_seq=42` : propriétaire, authentification récente et `If-Match` des paramètres. **Archiver au préalable** et confirmer le `last_seq`. `204` retire définitivement le canal de la consultation, efface les corps des messages et supprime les participations. Les identifiants techniques restent en base ; la purge physique S3 est différée. Ce n’est pas un effacement des sauvegardes.
- `DELETE /channels/{channel}/messages/{message}/moderation` : authentification récente, `If-Match` de la **version du message**. Le propriétaire peut supprimer un message d’autrui ; un gestionnaire ne peut pas modérer un autre gestionnaire ou le propriétaire. Pas de modification du texte d’autrui. Pour son propre message, utiliser la suppression normale. Renvoie `version` et produit un événement `deleted`.
- `PATCH /channels/{channel}/preferences` : `{"favorite":true,"section":"Projets"}`. Un ou deux champs, section de 60 caractères maximum, `""` pour en sortir. Préférences privées attachées à la participation, sans authentification récente, y compris pour un direct. Le retrait de la participation les efface.
- Les directs ne peuvent pas être administrés comme des canaux. Un propriétaire doit transférer son rôle avant de quitter volontairement son canal. Aucun administrateur extérieur ne peut prendre possession d’un canal privé par ces routes.

## Outils de messagerie

Les chemins suivants sont relatifs à `/v1/organizations/{org}/workspaces/{workspace}`. Les directs utilisent les mêmes routes que les canaux, avec leur identifiant de conversation.

### Lien permanent, citation et transfert

`GET /channels/{channel}/messages/{message}` est l’adresse API stable du message. Elle renvoie son état courant, ou `404` après suppression ou perte des droits. Ce n’est ni une URL publique ni une autorisation de lecture. Le lien d’interface reste à raccorder côté client.

Pour citer ou transférer, publier dans la **destination** avec `POST /channels/{channel}/messages` et une nouvelle `Idempotency-Key`. Exemple :

```json
{
  "text": "À examiner lors de la prochaine réunion",
  "reference": {"kind": "forward", "message_id": "01940000-0000-7000-8000-000000000001", "version": 2},
  "mentions": ["01940000-0000-7000-8000-000000000002"]
}
```

- `quote` reste dans la conversation d’origine. `forward` peut viser une autre conversation du même espace. `thread_id` reste facultatif et désigne toujours le fil de destination. Le commentaire `text` est obligatoire et visible dans la destination.
- Aucun corps de message, fichier ou droit d’accès n’est copié. `reference` est `null` si le lecteur ne peut pas consulter la source ou si elle a changé de version. Sinon, le client reçoit `kind`, `channel_id`, `message_id` et `version`. Relire l’original avant affichage et vérifier la version ; ne pas conserver d’aperçu dans la destination. Un changement de la source ne crée pas d’événement dans la destination.
- `mentions` : au plus 20 identifiants locaux distincts de participants humains actifs. `mention_channel: true` cible les participants du canal, uniquement pour son propriétaire actuel et jusqu’à 100 participants. Directs exclus de cette diffusion. De simples chaînes `@nom`, `@channel` ou `@here` n’envoient rien. Les mentions sont fixées à la création, pas réémises lors d’un rejeu ou d’une correction.

### Lecture, fils et classement

`M` désigne `/channels/{channel}/messages/{message}`. Les écritures ci-dessous demandent une participation active. Les `PUT` et `DELETE` sans corps sont idempotents et renvoient `204`.

| Route | Contrat |
| --- | --- |
| `GET M/reactions/{emoji}?after={principal}` | Jusqu’à 100 auteurs de cette réaction, `principal_id` et `self`, curseur exclusif facultatif. |
| `GET M/edits?before={version}` | 25 versions remplacées au maximum, ordre décroissant. Auteur participant uniquement, depuis la migration 21. Supprimer le message efface ces versions. |
| `PUT` / `DELETE M/pin` | Épingler ou désépingler pour la conversation (100 maximum). Changement `pin` dans `/changes`. |
| `PUT` / `DELETE M/save` | Enregistrement personnel, sans événement partagé. |
| `GET /channels/{channel}/pins` / `GET /saved` | Épingles de la conversation ou messages enregistrés dans l’espace, 50 résultats, `?before={id}` exclusif décroissant. |
| `GET /channels/{channel}/threads/{thread}` | Racine, indicateur de suppression, nombre de réponses visibles et non lues, dernière date de réponse et suivi explicite. Pour le contenu : `GET /channels/{channel}/messages?thread_id=…`. |
| `PUT` / `DELETE /channels/{channel}/threads/{thread}/follow` | Suivre ou ne plus suivre les nouvelles réponses (256 suivis actifs par fil). Se désabonner coupe aussi les notifications automatiques de réponse à sa racine, pas les directs ni les mentions. |
| `GET /following` | Fils explicitement suivis avec dernier message visible, 50 résultats, `?before={message_id}` exclusif décroissant. |

L’historique, les changements et le message individuel incluent `pinned`, `saved`, `reference`, `mentions` et `mention_channel`. Les états privés ne sont pas diffusés par WebSocket. La perte de participation supprime brouillons, suivis et enregistrements associés, même si le canal reste publiquement lisible dans l’espace.

### Brouillons privés

`/channels/{channel}/draft` réserve un brouillon par participant et par conversation, plus un par fil avec `?thread_id={thread}`. `GET` retourne `text`, `revision` et `updated_at` ou `404`. Créer avec `PUT {"text":"…"}` (1 à 16 384 octets UTF-8), puis mettre à jour avec `PUT {"text":"…","revision":"…"}`. Chaque succès renvoie une nouvelle `revision` opaque. Pour effacer après envoi, `DELETE` avec `If-Match: "{revision}"`. Un onglet en retard reçoit `412` : relire avant de proposer une résolution, sans écrasement automatique. Un brouillon n’est jamais envoyé implicitement.

## Recherche dans l’espace

`POST /v1/organizations/{org}/workspaces/{workspace}/search` reçoit `{"q":"incident réseau"}` et les filtres facultatifs `channel_id`, `author_id`, `thread_id`. Retour : au plus 50 messages courants accessibles avec leur texte et leurs identifiants. Le corps évite d’inscrire la question dans l’URL. Ne pas journaliser les corps.

Pour la [recherche multimodale locale](search.md), envoyer `{"q":"graphique de ventes","clipstral":true}`. L’API encode la question et fusionne les résultats lexicaux, textuels et visuels. Si l’encodeur est absent, occupé ou hors délai, la recherche reste lexicale. Autre possibilité, exclusive de `clipstral:true` : `semantic: {model, vector}` avec une génération de 384 dimensions ou `clipstral-<révision>` et un vecteur unitaire de 1 024 dimensions. Aucun modèle n’est installé par défaut.

Sous `/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/index`, seul l’auteur participant récemment authentifié peut demander :

- `PUT {"version":1}` pour indexer le texte ; `PUT {"version":1,"file_id":"…"}` pour une image PNG/JPEG ou un [PDF](search.md#pdf-par-page) S3 du même message. Réponse `204`, `412` si la version fournie est périmée avant le calcul, `503` si l’encodeur est indisponible. Les directs et les auteurs historiques sont exclus.
- Pour un PDF, le `PUT` attend l’indexation de toutes les pages. `415` si le rendu est désactivé, `422` pour un document rejeté par PDFium ou hors limites, `429` si un autre calcul occupe le créneau, `504` si le délai global de 120 s est dépassé. Un échec ne publie pas de résultat partiel.
- `DELETE` retire toutes les projections Clipstral du message et le texte extrait du PDF, même si les services de calcul sont arrêtés. Le fichier d’origine et la recherche lexicale du message restent intacts.

Quand un résultat de `POST …/search` ou `GET …/file/{file}/similar` provient d’une page PDF, `file_id` et `page` (numérotation à partir de 1) complètent les identifiants de message et de canal. `text` reste le corps du message. Le téléchargement de l’original reste soumis aux droits actuels.

### Chercher à partir d’une image

`GET /v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}/similar` prend comme référence une image déjà indexée. Jusqu’à 25 autres messages visibles de cet espace sont classés par proximité cosinus avec leur meilleure projection de même génération. `matched_on` indique `text` ou `image` ; `file_id` désigne le fichier correspondant si une image a été retenue. Un résultat est un voisin, pas une preuve de correspondance.

La référence et les résultats sont filtrés dans un même instantané PostgreSQL. Ni lecture S3 ni nouvel appel au modèle. Référence inaccessible, supprimée ou non indexée : `404`. Aucun voisin accessible : `items` vide.

## Lecture et sourdine

`GET /channels` inclut `last_seq` et, pour les participants, `read_seq`, `unread` et `muted` (sinon `null`). `unread` compte les messages encore visibles des autres, réponses comprises, après le curseur personnel ; les éditions et réactions ne créent pas de non-lus. À l’adhésion, le curseur démarre à zéro. Un retrait supprime ces préférences.

`PATCH /channels/{channel}/read-state` accepte `{"read_seq":12,"muted":true}` ou un seul des deux champs. Le serveur renvoie `read_seq` après mise à jour. Le curseur ne recule jamais et ne peut pas dépasser `last_seq`. Une synchronisation en arrière-plan ne doit pas marquer les messages comme lus. La sourdine est une préférence privée, sans effet sur la synchronisation ni sur le décompte ; aucun service de notification externe n’est encore connecté.

## Export JSONL d’une conversation

`POST /v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/export` exige une participation active et une authentification de moins de cinq minutes à chaque page. Envoyer `{}` pour démarrer. Le fichier `channel.jsonl` contient une ligne `channel` (`format_version: 1`), jusqu’à 25 lignes `message`, puis une ligne `page_end`. Tant que `next_after` n’est pas nul, renvoyer `{"after": <next_after>, "snapshot": <snapshot>}`. Si le curseur du canal change, `412` impose de recommencer. Une page sans `page_end` est incomplète.

Les messages incluent les identifiants locaux, le fil, la date, la séquence, la version, le texte courant, les compteurs de réactions et le texte de la pièce jointe avec son empreinte. Les suppressions ont un texte nul. Ni session, ni profil global, ni ancienne révision ne sont exportés. Protéger ces fichiers confidentiels : une révocation ne peut pas effacer une copie déjà téléchargée. Il ne s’agit pas d’une sauvegarde complète ni d’un format de réimportation validé.

## Fichiers binaires privés (S3)

Le [Compose de développement](../compose.dev.yaml) démarre [RustFS](https://docs.rustfs.com/en/installation/container/docker) sur son réseau interne sans port publié. L’API crée `slook-dev` au démarrage. Le volume `local-objects` persiste après `down`. Ne pas utiliser ces identifiants de démonstration ni ces volumes pour des données réelles.

Sous `/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file` :

- `PUT` avec `Content-Type: application/octet-stream` et les octets bruts (1 octet à 8 Mio), plus `?name=` facultatif : le nom d’affichage, de 1 à 200 caractères, sans caractère de contrôle, barre oblique, barre oblique inverse ni caractère de direction (`U+202A` à `U+202E`, `U+2066` à `U+2069`), ni `.` ou `..`. Un nom refusé renvoie `422`. Jusqu’à 10 fichiers par message ([ADR-017](decisions.md#adr-017--plusieurs-fichiers-par-message-proposé)), auteur participant uniquement : chaque contenu différent ajoute un fichier, un onzième renvoie `422`. Répéter le même contenu restitue son `id` ; le même contenu encore en cours de dépôt renvoie `409`.
- Après le dépôt S3, l’API relit l’objet et vérifie sa taille et son empreinte avant de le rendre visible. Un échec de transport ou d’intégrité renvoie `503`. Si la réservation a pu être abandonnée, une nouvelle tentative est immédiatement possible avec une autre clé objet. En cas d’arrêt brutal, prévoir jusqu’à dix minutes avant expiration de la réservation.
- Au-delà de 8 Mio et jusqu’à 1 Gio ([ADR-018](decisions.md#adr-018--gros-fichiers-envoyés-par-parties-proposé)) : `POST` avec `{"name": …, "bytes": <taille exacte>}` réserve la place et ouvre un envoi multipart S3 ; réponse `{id, part_bytes}`. Puis `PUT /{file}/parts/{n}` (n à partir de 1, 128 au plus) avec exactement `part_bytes` octets, la dernière partie recevant le reste ; une partie peut être renvoyée. Enfin `POST /{file}/complete` assemble les parties, relit le fichier entier pour calculer SHA-256 et lire le type dans les premiers octets (un début de texte reste `application/octet-stream`), puis le publie. `422` s’il manque une partie ou si une taille diffère ; si le message porte déjà ce contenu, l’`id` existant est renvoyé et la copie retirée. Chaque partie prolonge l’envoi de 30 minutes ; au-delà, il expire et ses parties sont abandonnées dans S3. `DELETE /{file}` l’annule.
- `GET /{file}` vérifie les accès avant la lecture et contrôle la taille et SHA-256. Jusqu’à 8 Mio, le fichier est vérifié puis servi, et l’accès revérifié après lecture. Au-delà, il est servi en flux avec `Content-Length` : l’empreinte et l’accès sont contrôlés à la fin, et un écart coupe la connexion avant le dernier octet. Téléchargement forcé (`attachment`) sous `download.bin`, plus `filename*` (RFC 8187, encodé en pourcentage) avec le nom vérifié au dépôt ; jamais d’URL signée exposée. Pas d’aperçu ni d’indexation au-delà de 8 Mio (`404` et `422`). `DELETE /{file}` retire ce fichier de son propre message, les autres restent. Supprimer le message retire tous ses fichiers.
- Le serveur lit le type dans les premiers octets, jamais dans le nom ni dans l’en-tête : `application/pdf`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `application/zip`, `text/plain` (UTF-8 sans caractère de contrôle autre que tabulation et fins de ligne), sinon `application/octet-stream`. Un SVG reste `text/plain` ou `application/octet-stream` : il n’est jamais affiché comme image. L’interface s’en sert pour l’icône et l’aperçu ; le téléchargement reste forcé.
- `GET /{file}/preview` renvoie la première page d’un PDF en PNG (grand côté de 800 pixels, 1 Mio au plus), `404` pour un autre type ou si le rendu échoue, `503` si le service de rendu ou S3 manque. La première demande relit l’objet, le fait rendre par le [service PDF isolé](search.md#pdf-par-page) et garde le PNG en base (`slook.keep_preview`, une seule fois par fichier). Les suivantes le lisent sous RLS. Avec `?page=N` (à partir de 0), la visionneuse obtient n’importe quelle page en 1 600 pixels, rendue à chaque demande et jamais conservée, avec le nombre de pages dans `X-Page-Count` ; l’accès est revérifié après le rendu. Une page au-delà de la fin renvoie `404`. Réponse `Cache-Control: private, max-age=3600`. Sans `SLOOK_PDF=true` et le [service de rendu](../compose.pdf.yaml), pas d’aperçu : la carte du fichier reste affichée.
- `files` dans l’historique, la synchronisation et l’export liste les fichiers prêts dans l’ordre de dépôt ; chacun contient `id`, `bytes`, `sha256`, `name` (vide pour les fichiers antérieurs) et `media_type`. `file` reste le premier d’entre eux ou `null`, pour les clients antérieurs. L’export JSONL ne contient pas les octets S3. Les documents texte en base restent indépendants.

Hors Compose, configurer `SLOOK_S3_ENDPOINT` (HTTPS), `SLOOK_S3_REGION`, `SLOOK_S3_BUCKET`, `SLOOK_S3_ACCESS_KEY`, `SLOOK_S3_SECRET_KEY` avec un bucket privé précréé et des droits limités au préfixe `v1/`. Sans endpoint, transfert désactivé. L’option `SLOOK_S3_DEV_BOOTSTRAP=true` autorise exclusivement `http://rustfs:9000` pour la démo. Ne pas journaliser les URL S3. Pas encore d’analyse antivirus, de chiffrement applicatif par organisation ni de garantie de purge immédiate des objets physiques. Voir [ADR-011](decisions.md).

## Pièces jointes texte

Sous `/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/attachment` :

- `PUT` avec `Content-Type: text/plain` et le contenu brut UTF-8 (1 à 65 536 octets). Auteur participant uniquement. Renvoie `id` ; même contenu, même résultat. Un autre contenu renvoie `409` tant que le précédent n’est pas retiré.
- `GET /{document}` exige encore l’accès au message et force le téléchargement comme `document.txt`, jamais un affichage intégré. `DELETE /{document}` est réservé à l’auteur participant. La suppression du message supprime aussi le fichier.
- Le champ `attachment` de l’historique et des changements contient `id`, `bytes` et `sha256` ou `null`. L’ajout et le retrait avancent le curseur (`kind: attachment`), pas la version du texte. Aucun contenu de fichier dans la recherche ou les missions.

Pilote limité à un document par message dans PostgreSQL. Cette route ne passe pas par S3. Ni détection de logiciels malveillants, ni chiffrement par organisation de ces octets. Un document téléchargé reste une entrée non fiable.

## Notifications internes

`GET /v1/organizations/{org}/workspaces/{workspace}/inbox` liste au plus 50 notifications non lues du compte courant, par `message_id` décroissant. Pour la page suivante, passer le dernier identifiant dans `?before={message_id}`. Recharger la première page pour les nouveautés. Les entrées contiennent `reason`, `channel_id`, `message_id`, `thread_id`, `seq` et `created_at`, jamais une copie du texte.

Un nouveau direct (`direct`), une réponse au message racine de l’utilisateur (`reply`), un fil suivi (`thread`), une mention explicite (`mention`), une diffusion au canal (`channel`) ou, sur demande, tout nouveau message (`message`) peut déclencher une notification selon les [préférences](#préférences-de-notification). Une seule entrée par destinataire et par message ; la mention nominative est prioritaire. Pas de notification pour ses propres messages, les réactions, les modifications ou l’import. La sourdine masque les entrées existantes et empêche la création de nouvelles entrées. Le curseur de lecture les acquitte. La suppression du message ou le retrait du participant supprime les références correspondantes. Aucun push externe.

## Réactions et temps réel

Sous `/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}` :

- `PUT` ou `DELETE /messages/{message}/reactions/{emoji}` (segment encodé, sans corps) ajoute ou retire sa propre réaction. Opération idempotente réservée aux participants ; 64 octets par symbole, 64 symboles différents par message. L’historique et les changements renvoient les compteurs `reactions`. Un changement `reactions` avance `seq`, pas la version du texte.
- `GET /live` ouvre un WebSocket sécurisé avec cookie et `Origin` exact obligatoire. Le serveur envoie uniquement `{"seq":42}` à la connexion puis lorsque la position change. Ne pas enregistrer cette indication comme curseur de lecture : récupérer `/changes?after=…` jusqu’à rattrapage et conserver le dernier changement effectivement traité. Reprendre ainsi après chaque reconnexion.
- Chaque indication requiert une nouvelle vérification de session et de visibilité. Le contrôle périodique (15 s) rattrape aussi les écritures des autres processus sans prolonger la session. Plafond de 256 connexions par processus. Aucun envoi de contenu ni commande métier sur ce flux.

## Synchronisation de l’espace, présence et frappe

Une seule connexion par appareil suffit pour tout l’espace. Préfixe `/v1/organizations/{org}/workspaces/{workspace}`. Le flux par canal décrit ci-dessus reste disponible.

### Rattrapage durable

`GET /sync?after={cursor}` renvoie en un seul instantané :

| Champ | Usage |
| --- | --- |
| `cursor` | À conserver sur l’appareil, puis à renvoyer dans `after`. Valeur opaque propre à l’espace. |
| `channels` | Toutes les conversations visibles : `id`, `last_seq`, `settings_version`. Comparer aux valeurs locales puis appeler `/channels/{id}/changes?after=…` pour les seuls écarts. Une conversation connue absente de la liste n’est plus accessible : effacer sa copie locale. |
| `changes` | Ressources personnelles modifiées depuis `after` : `kind`, `channel_id` (ou `null`), `revision`. `channel` : participation, curseur de lecture, favori, section, sourdine, alertes ou rôle ; `inbox`, `draft`, `saved`, `following`, `preferences`. Relire la ressource. |
| `directory_revision` | S’il change, relire `/members`, `/groups` et les fiches de canaux. |
| `do_not_disturb` | État calculé au moment de la réponse. |

Sans `after`, la réponse est l’état initial et `changes` est vide. Une même modification peut être annoncée deux fois, jamais omise : ignorer une `revision` déjà traitée. Le journal garde une ligne par ressource, sans texte ni durée d’expiration. `410` signale un curseur inconnu de cette base, par exemple après une restauration : repartir sans `after`.

### Flux temps réel

`GET /live` ouvre un WebSocket avec cookie et `Origin` exact. Messages JSON du serveur :

| `type` | Champs et réaction attendue |
| --- | --- |
| `ready` | `cursor`, `principal_id`. Premier message. Appeler ensuite `/sync` avec le curseur **conservé avant la coupure** : rien ne peut tomber entre les deux. |
| `channel` | `channel_id`, `last_seq`, `settings_version`. Rattraper ce canal. |
| `channel_removed` | `channel_id`. Accès perdu ou canal supprimé. |
| `personal` | `kind`, `channel_id`, comme `changes`. Pour `inbox`, `silent: true` demande de ne pas alerter. Envoyé aux seuls appareils de la personne. |
| `directory` | `revision`. |
| `presence` | `principal_id`, `state` : `active`, `away` ou `offline`. Compléter par `GET /presence` à l’ouverture. |
| `typing` | `channel_id`, `thread_id`, `principal_id`, `active`. Masquer après six secondes sans répétition ou dès réception d’un message de cette personne. |

Deux commandes du client : `{"type":"activity","state":"away"}` (ou `active`) et `{"type":"typing","channel_id":"…","thread_id":null,"active":true}`, à répéter au plus toutes les trois secondes. Un message inconnu, plus de 60 commandes en 15 secondes ou une trame de plus de 1 Kio ferment la connexion. Ce flux ne transporte ni texte ni commande métier.

Reconnexion : délai croissant avec part aléatoire, puis `ready`, puis `/sync`. `401` impose une nouvelle connexion par passkey ; `404` signale la perte de l’espace ; `429`, trop de connexions (10 par personne et par espace, 256 par processus). Le contrôle de session et des droits est refait avant chaque envoi et toutes les 15 secondes, sans prolonger la session.

### Présence

`GET /presence` liste les personnes connectées visibles, avec `principal_id` et `state`. L’état le plus actif de ses appareils l’emporte. La déconnexion est annoncée après trois secondes pour absorber un rechargement de page. Un invité ne voit que les personnes avec lesquelles il partage une conversation. L’indication de frappe exige le droit de publier et n’est remise qu’aux autres participants, même dans un canal public. `show_presence: false` masque les deux. Rien n’est enregistré : ces états disparaissent au redémarrage et ne fonctionnent qu’avec une seule instance.

### Préférences de notification

- `GET` et `PATCH /preferences` : réglages personnels de l’espace. `replies`, `threads` et `channel_mentions` désactivent respectivement les réponses à ses fils, les fils suivis et les diffusions au canal. Les directs et mentions nominatives restent toujours notifiés, sauf sourdine. `show_presence` règle la visibilité.
- `snooze_minutes` de 1 à 10 080 suspend les alertes ; `0` les rétablit. `quiet_hours` : `{"from":"22:00","to":"07:00","timezone":"Europe/Paris"}`, plage quotidienne pouvant franchir minuit, ou `null`. Ne pas déranger n’empêche pas le classement dans `/inbox` : il fixe `do_not_disturb` et `silent`.
- `PATCH /channels/{channel}/preferences` accepte aussi `alerts` : `relevant` (défaut) ou `all` pour recevoir chaque nouveau message (`reason: message`). 256 abonnés `all` au maximum par canal, sinon `422`.

## Espaces d’une organisation

`GET /v1/organizations/{org}/workspaces` retourne seulement les espaces auxquels le compte actif appartient. Sur le même chemin, `POST` avec `{"source_id":"…","name":"Recherche"}` crée un espace dont le seul membre initial est le créateur. Celui-ci doit être administrateur ou propriétaire, membre de l’espace source et récemment authentifié.

Pour donner accès à un membre ordinaire existant, `PUT /v1/organizations/{org}/workspaces/{destination}/members/{principal}` avec `{"source_id":"…"}`. L’administrateur doit appartenir aux deux espaces et partager l’espace source avec le destinataire. Une réadhésion redonne accès aux canaux publics mais ne reconstitue pas les participations privées. La révocation dans un espace ne retire pas les autres adhésions.

## Invitations, profils et administration de l’équipe

Préfixe `/v1/organizations/{org}/workspaces/{workspace}`. Les commandes administratives et les listes de suivi nécessitent une authentification par passkey de moins de cinq minutes. Elles ne donnent pas accès aux conversations privées.

### Inviter une personne sans compte

1. Un administrateur ou propriétaire appelle `POST /invitations` avec `{"display_name":"Alex","guest":true}`. `201` renvoie `principal_id` et `enrollment` **une seule fois**. Transmettre cette autorisation de première clé en privé, jamais dans une URL, une trace ou un canal. Elle expire après dix minutes. Limite de 100 invitations ouvertes et 100 créations par heure par organisation.
2. La personne utilise `/v1/auth/register/start` avec `enrollment` et, si elle le souhaite, `label` (1 à 64 caractères, « Slook » par défaut) : le nom sous lequel son appareil range la passkey, pour distinguer plusieurs comptes. Ce n’est ni un identifiant ni une preuve d’identité. Elle enregistre sa passkey, puis se connecte séparément par WebAuthn. Aucun accès à l’espace à cette étape. Elle communique son `account_id` à l’administrateur par un canal indépendant vérifié.
3. Après vérification de l’identité, appeler `POST /members/{principal}/approve` comme ci-dessous. Ne jamais approuver une demande sur la seule possession du secret. Cette procédure ne rattache pas un compte global existant et ne remplace pas le partage d’espaces.

`GET /invitations` liste les invitations de cet espace avec `pending`, `expired`, `enrolled` ou `awaiting_approval`, sans identifiant global ni secret. `DELETE /invitations/{principal}` annule la demande et retire l’autorisation d’enrôlement si elle existe. Un compte déjà enrôlé ne reçoit aucun accès à l’espace. Pour renouveler une invitation expirée, annuler puis recommencer.

Un **invité** n’accède qu’aux canaux auxquels un responsable l’ajoute, même pour les canaux publics. Il ne peut ni rejoindre seul un canal, ni en créer un, ni devenir gestionnaire ou propriétaire, ni participer à un direct. Son annuaire et les avatars accessibles sont limités à lui-même et aux personnes avec lesquelles il partage une conversation. Les droits de publication du canal restent applicables.

### Profil et accès

- `PATCH /profile` : `{"display_name":"Alex","status":"En réunion","given_name":"Alex","family_name":"Martin","email":"alex.martin@example.org","title":"Design"}` ; au moins un champ. Nom affiché non vide de 100 caractères maximum, statut de 120, prénom, nom et poste de 100, `""` pour effacer. L’e-mail professionnel (254 caractères, forme seule vérifiée, enregistré en minuscules) sert à joindre la personne : il n’est ni vérifié, ni unique, ni utilisé pour se connecter. `GET /members` renvoie ces champs. Profil commun aux espaces de cette organisation, pas de présence déduite.
- `PUT /profile/avatar` : corps `application/octet-stream`, exactement 64 × 64 pixels RGBA8 bruts (16 384 octets, lignes de haut en bas). Le client décode et recadre localement. `DELETE /profile/avatar` retire l’avatar. `GET /members/{principal}/avatar` renvoie les octets ou `404`. Aucun lien externe ni décodeur d’image côté serveur.
- `PATCH /members/{principal}/access` : propriétaire de l’organisation uniquement. `{"action":"admin"}` ou `member` modifie le rôle dans **toute l’organisation**. `suspend` retire les participations et le rôle administrateur. `reactivate` rétablit le rôle membre et les espaces encore accordés, pas les anciens directs ni les participations privées. Le compte global et les autres organisations restent indépendants. Ni auto-modification ni modification d’un propriétaire. Transférer les canaux avant une suspension planifiée.
- `GET /suspended` : personnes suspendues encore rattachées à l’espace. `GET /team-events?before={id}` : 50 derniers événements de gestion de l’équipe, ordre décroissant, curseur exclusif. L’événement indique l’acteur local, l’action, la cible et l’horodatage, jamais les secrets ni les messages. Portée : espace dans lequel la commande a été exécutée ; ce n’est pas un journal de toutes les actions de la plateforme.

## Groupes d’utilisateurs et délégation par canal

Préfixe `/v1/organizations/{org}/workspaces/{workspace}`. Un groupe d’utilisateurs n’est ni une discussion directe de groupe ni une liste d’accès à un canal. Les invités sont exclus de ce répertoire. Toutes les mutations demandent une authentification récente.

| Route | Contrat |
| --- | --- |
| `GET /groups` | Membres non invités : groupes de l’espace, `id`, `handle` et liste `members` d’identifiants locaux. |
| `POST /groups` | Administrateur ou propriétaire : `{"handle":"engineering"}` → `201` avec `id`. 100 groupes au maximum par espace. Nom unique de 1 à 40 caractères, première lettre minuscule ASCII, puis minuscules ASCII, chiffres, `_` ou `-`. `here`, `channel` et `everyone` réservés. |
| `PATCH /groups/{group}` / `DELETE /groups/{group}` | Renommer avec `handle` ou supprimer le groupe et ses délégations. Le renommage conserve les droits attachés à l’identifiant. |
| `PUT` / `DELETE /groups/{group}/members/{principal}` | Ajouter ou retirer un humain actif non invité de l’espace. 100 personnes au maximum par groupe. Retrait automatique lors d’une suspension ou d’une révocation dans l’espace. |
| `GET /channels/{channel}/group-permissions` | Participants non invités : délégations du canal. |
| `PUT /channels/{channel}/group-permissions/{group}` | Propriétaire du canal uniquement. Remplace les deux droits avec `{"publish":true,"moderate":false}`. Les deux à `false` retirent la délégation. |
| `DELETE /channels/{channel}/group-permissions/{group}` | Retirer les deux droits sans modifier les participations. |

Seuls les administrateurs et propriétaires d’organisation modifient le répertoire des groupes. En accordant des droits à un groupe, le propriétaire du canal délègue donc à ces responsables le choix des bénéficiaires **parmi les participants**. `publish` permet de publier dans un canal restreint. `moderate` permet de supprimer les messages des participants ordinaires, jamais ceux du propriétaire, des gestionnaires ou des autres modérateurs. Aucun de ces droits ne permet d’inviter quelqu’un ou de changer les paramètres. Les fiches de canaux donnent les droits effectifs `can_post` et `can_moderate`. Il ne s’agit pas de rôles globaux personnalisables.

Pour une mention de groupe, le client résout `@engineering` via `GET /groups` puis transmet `mention_group_id` lors de la publication, sans `mentions` ni `mention_channel`. Hors directs, le serveur notifie seulement les membres déjà participants et non en sourdine. La liste `mentions` conserve les destinataires résolus à la création, pas l’appartenance future. Au-delà de 20 participants ciblés, toute la publication est refusée (`422`) plutôt que d’envoyer des notifications partielles.

## Accès d’équipe et messages directs

Pour **un nouvel utilisateur uniquement**, l’opérateur prépare un compte en attente. Remplacer les paramètres par les deux UUID du premier amorçage et le nom professionnel vérifié :

```sh
docker compose -f compose.dev.yaml run --rm --no-deps \
  -e SLOOK_ORG_ID="$ORG" -e SLOOK_WORKSPACE_ID="$WORKSPACE" -e SLOOK_MEMBER_NAME="$NAME" \
  migrate cargo run --locked -p slook-server -- provision
```

Pour tester à plusieurs en local, `sh infra/dev/demo.sh seed` crée une entreprise fictive avec ses conversations, et `open` ouvre une fenêtre Chrome connectée par personne (voir le [guide du client web](../frontend/README.md)). `sh infra/dev/people.sh` crée des personnes fictives, écrit leurs codes dans `~/slook-codes.txt` (lisible par vous seul) et approuve chacune après sa première connexion, au nom du propriétaire. Réservé à la base jetable de `compose.dev.yaml` : il agit directement en SQL.

L’opérateur conserve l’ID du principal et remet le secret de première clé uniquement au destinataire. Après enrôlement et connexion, celui-ci communique le `account_id` de `/v1/me` à l’administrateur via un canal indépendant vérifié. Le compte reste sans accès à l’espace jusqu’à l’approbation. Il ne faut jamais rapprocher deux utilisateurs par leur nom. Ce parcours n’ajoute pas un compte préexistant à un autre tenant.

Préfixe `/v1/organizations/{org}/workspaces/{workspace}`. Les commandes de gestion nécessitent une nouvelle authentification datant de moins de cinq minutes.

| Route | Autorisation |
|---|---|
| `GET /members` | Membres actifs visibles dans cet espace : identité locale, rôle, nom, `self`, `guest`, `status`, `has_avatar`. Aucune liaison de compte global exposée. |
| `POST /members/{principal}/approve` | Administrateur ou propriétaire ; `{ "account_id": "…" }` vérifié, après première connexion du destinataire. |
| `DELETE /members/{principal}` | Révoque un membre ordinaire de l’espace, pas son compte global. |
| `PUT` ou `DELETE /channels/{channel}/members/{principal}` | Propriétaire ou gestionnaire participant. Un gestionnaire ne peut retirer ni le propriétaire, ni un autre gestionnaire, ni un agent. L’ajout donne accès à l’historique ; le retrait d’un canal public ne supprime pas sa visibilité. |
| `GET /channels/{channel}/members` | Participants seulement, y compris pour un canal public. Identité locale, nom, type humain ou agent, indicateurs `self`, `creator` (propriétaire actuel du canal) et `manager`. Ni compte global ni préférences privées. |
| `POST /channels/{channel}/leave` | Quitter soi-même un canal dont on n’est pas propriétaire. Pas de départ des directs. Le retrait supprime la participation et les notifications ; un canal public reste lisible. Pas d’authentification récente requise pour ce départ volontaire. |
| `POST /directs` | `{ "principals": ["…"] }` : 1 à 9 autres membres, sans soi ni doublons. Retourne la conversation directe pour cette audience ; un groupe différent ouvre une autre discussion. |

Pour les directs, reprendre `/channels/{channel}/messages` avec l’ID retourné. `GET /channels` inclut les directs accessibles et `direct_members` contient les ID locaux des participants d’origine. Un membre révoqué puis réintégré ne récupère pas ses anciens directs.

## Missions locales de recherche de sources

Sous `/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}` :

1. `POST /evidence-agent` crée un principal machine local et renvoie `agent_id`. Réservé au propriétaire du canal, administrateur ou propriétaire de l’organisation, avec authentification récente. Directs exclus. Le retirer via `DELETE /members/{agent_id}` sous ce même préfixe de canal.
2. `POST /missions` avec `{"agent_id":"…","objective":"migration région"}` crée une mission privée et renvoie `id`. Le délégant doit participer au canal. Maximum 16 missions en attente par délégant et organisation, 256 octets pour la question.
3. `POST /missions/{id}` exécute la recherche locale une fois. `GET` consulte, `DELETE` annule une mission en attente. Seul le délégant peut utiliser ces trois méthodes. L’état `completed` contient `sources` (jusqu’à cinq messages, leur ID et leur version). Une liste vide signifie absence de preuve. Aucune synthèse générative ni publication.

Après dix minutes ou changement de génération des accès, la restitution est refusée (`expired` ou `404`). Une révision manquante ou obsolète masque toutes les sources (`needs_review`). Le serveur ne stocke pas de copie des textes cités. Les lexèmes de la question restent sensibles et sont conservés jusqu’à transition ou nettoyage à la prochaine création par le même délégant. Voir [agents](agents.md).

## Préparation et publication Slack

Préfixe `/v1/organizations/{org}/workspaces/{workspace}/imports/slack`. Propriétaire de l’organisation, membre actif de l’espace, session de moins de cinq minutes. Pour ce pilote, utiliser uniquement des archives synthétiques.

- `POST` avec `Content-Type: application/zip`, `Slook-Slack-Team: T…` et le ZIP brut (8 Mio maximum). L’espace doit être vide. Retour : `id`, `sha256`, `version`, `users`, `channels`, `messages`, `skipped_events`. Le même plan redonne le même lot ; un changement de plan ou d’équipe renvoie `409` tant que le lot existe.
- `GET /{batch}` retourne ce bilan sans les textes ni les profils. `DELETE /{batch}` supprime le lot et retourne `{}`. Seul le propriétaire ayant déposé le lot peut le consulter ou le supprimer.

- `POST /{batch}/publish` avec `{"team_id":"T1","sha256":"…","accept_text_only":true}` confirme explicitement le plan et ses pertes. Réservé à une organisation sans conversation. Une empreinte ou une équipe différente renvoie `412` avant publication. Un succès retourne `state: published` et le bilan ; répéter exactement la confirmation restitue le même reçu. Le lot préparé est supprimé.

Les canaux créés sont **privés**, accessibles initialement au seul propriétaire ayant confirmé. Les auteurs historiques ne peuvent pas se connecter. Voir le [contrat Slack](migration/contract.md) pour les limites de conversion. Aucune publication implicite, aucun envoi à un fournisseur externe.

## Exploitation et limites

- Mode `serve` : `SLOOK_APP_URL`, `SLOOK_IDENTITY_URL`, `SLOOK_ORIGIN` (HTTPS canonique sans slash final), `SLOOK_BIND` (par défaut `127.0.0.1:8080`). Le port HTTP interne ne doit pas être publié directement. Mode `migrate` et `init` : uniquement `SLOOK_MIGRATOR_URL` et, pour `init`, `SLOOK_ORG_NAME`. Chaque connexion physique contrôle le rôle attendu, identique au rôle de connexion, sans appartenance explicite à un autre rôle ni privilège élevé. Les rôles applicatifs ne doivent pas posséder la base. Ces contrôles ne remplacent pas une revue des droits SQL. Les trois rôles sont séparés ; les mots de passe factices de Compose ne sont pas ceux des utilisateurs.
- Au plus 1 024 cérémonies par processus, durée 120 s, consommation sous verrou avant décodage de la réponse. Une seule instance, pas de reprise des cérémonies après redémarrage. Le code ne fournit pas encore de quotas par client, de protection distribuée contre la saturation, de politique de sauvegarde ou de récupération de compte.
- Ce déploiement local ne démontre ni TLS hybride de bout en bout, ni sécurité de production. Aucune clé matérielle ou plateforme biométrique physique n’a été validée. Les politiques de récupération, les tests de charge, les délais de requête et la configuration des certificats restent à étudier avant exposition réseau.
