# Architecture cible du backend

Les noms sont des frontières de responsabilité, pas une liste de crates à créer maintenant. Premier binaire : inspecteur local. À terme, API et worker utilisent les mêmes règles et le même schéma, avec des rôles SQL séparés.

```mermaid
flowchart LR
  C[Client] -->|HTTPS / WebSocket| A[API Rust]
  I[Inspecteur local] --> P[Parseur Slack]
  P --> R[Rapport sans contenu]
  A --> D[Cas métier et autorisation]
  W[Worker] --> D
  W --> P
  D --> DB[(PostgreSQL + pgvector)]
  D --> O[Stockage privé des objets]
  W --> G[Passerelle de modèles et outils]
```

L’inspecteur ne dépend ni de PostgreSQL, ni d’un fournisseur IA, ni d’un service externe. En mode serveur, le parseur produit des enregistrements inertes ; seule une commande métier peut publier un lot.

## Frontières et dépendances

| Module | Possède | Ne décide pas |
|---|---|---|
| `identity` | cérémonies WebAuthn, sessions, identités machine | accès aux messages |
| `access` | contexte organisation, appartenance, délégation, politique d’accès | contenu retourné |
| `messaging` | conversations, fils, révisions, réactions, curseurs | ordre de livraison réseau |
| `migration` | adaptateurs, rapprochement, préparation, rapport | activation de comptes |
| `search` | projections lexicales et vectorielles reconstructibles | droits à partir d’un index |
| `agents` | missions, approbations, sources, décisions | octroi de ses propres droits |
| `delivery` | outbox, projection temps réel, reprises | autorisation à partir d’un ancien événement |

Le domaine reçoit des types Rust validés, pas une requête HTTP. Les cas d’usage orchestrent les transactions ; SQLx, stockage objet, WebAuthn et fournisseurs implémentent les interfaces nécessaires. Les modules passent par des commandes explicites pour modifier les données d’un autre domaine. Aucun appel réseau distant dans une transaction SQL.

## Tranche de référence : envoyer un message

Contrat HTTP envisagé, non publié : `POST /v1/organizations/{org}/conversations/{id}/messages`, en-tête `Idempotency-Key`, corps `{ "thread_id": null, "text": "Choix de la région ?" }`. L’auteur vient de la session, jamais du corps.

1. Valider taille, schéma et session. Établir le contexte organisationnel pour la transaction. Verrouiller les relations nécessaires dans un ordre stable et vérifier `message.create`, conversation non archivée et fil de la même conversation.
2. Réserver la clé sous `(org, actor, operation, key)` avec empreinte de la cible et du corps canonique. Rejeu identique autorisé : même identifiant ; corps différent : `409`. Vérifier à nouveau le droit de lecture avant de renvoyer un résultat mémorisé.
3. Incrémenter le compteur de conversation sous verrou, créer le fil si nécessaire, le message et sa première révision. Ajouter changement, outbox et résultat de commande dans la même transaction. Une erreur annule tout.
4. Après commit, répondre `201` avec identifiant, révision et position. Une perte de réponse se résout par rejeu. À l’édition, exiger la révision attendue (`If-Match`), sinon `412`. Une ressource invisible retourne le même `404` qu’une ressource absente.
5. Le worker réclame un lot borné avec bail, valide la version courante, effectue la projection, puis acquitte. Un bail expiré rend la tâche reprenable. Clé de déduplication `(consumer, event_id)` atomique avec les écritures locales. Pour les effets distants, voir [missions](agents.md).

## Synchronisation et concurrence

- L’ordre d’affichage historique (`occurred_at`, puis ID) diffère de l’ordre des changements locaux (`seq`). Ni UUIDv7, ni horloge, ni séquence SQL globale ne prouvent l’ordre de commit. Sérialiser les mutations d’une conversation par son compteur transactionnel. Mesurer la contention sur un canal très actif.
- `GET …/conversations/{id}/changes?after=<cursor>` rend une page et un prochain curseur opaque lié au sujet, à la conversation et à la version des droits. Le flux contient des références de versions et suppressions ; hydrater uniquement les données encore visibles. Flux distinct de l’outbox, conservé pour une fenêtre bornée.
- WebSocket signale qu’il faut relire, sans transporter de texte. Après reconnexion ou trou, reprendre par HTTP. Curseur périmé : `410` après autorisation, puis instantané et position haute lus dans le même snapshot. Abonnement révoqué : couper le flux, invalider le cache et redemander les conversations visibles. Un client déconnecté peut avoir conservé une copie.
- Verrouiller les relations de droits communes aux écritures et révocations. Pour les lectures, décisions d’accès sur la base primaire ; recontrôler au moment de distribuer les résultats différés. Ne pas promettre de rappeler une réponse déjà transmise.

## Exploitation et pannes

Limiter les connexions et le travail concurrent par organisation et par classe (interactif, import, calcul). Une panne IA désactive la synthèse, pas l’envoi. Reprises avec délai croissant, aléa, nombre maximal puis quarantaine. Le redémarrage ne doit pas republier un message. Objets privés : dépôt temporaire, validation, rattachement transactionnel puis nettoyage des orphelins.

Mesurer p50/p95/p99, attentes de verrous, saturation du pool, âge du plus ancien travail, échecs par catégorie, délai de désindexation et volume WAL. Traces corrélées par identifiant technique, sans contenus ni labels par utilisateur. Tester restauration PostgreSQL et objets ensemble, réappliquer les effacements avant réouverture et reconstruire les projections. Fixer les objectifs de perte et de délai de reprise avec les pilotes, puis chronométrer une restauration isolée avant toute mise en service.
