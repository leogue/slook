# Modèle logique — première proposition

Ce modèle spécifie les contraintes à préserver, pas le DDL final. Voir [la tranche PostgreSQL implémentée](postgres.md) pour les champs et contrôles déjà disponibles. UUIDv7 pour les identifiants internes générés, `timestamptz` pour les instants, compteurs entiers pour l’ordre local. Toutes les tables métier portent `org_id` (abrégé `O`). Chaque FK métier inclut `O`, même quand le diagramme le masque. Indexer les FK côté enfant. Aucun identifiant Slack ne sert de clé interne.

```mermaid
erDiagram
    ACCOUNT ||--o{ PASSKEY : registers
    ACCOUNT o|--o{ PRINCIPAL : represents
    ORGANIZATION ||--o{ PRINCIPAL : contains
    ORGANIZATION ||--|{ WORKSPACE : owns
    WORKSPACE ||--o{ WORKSPACE_MEMBERSHIP : grants
    PRINCIPAL ||--o{ WORKSPACE_MEMBERSHIP : holds
    WORKSPACE ||--o{ CONVERSATION : contains
    PRINCIPAL ||--o{ MEMBERSHIP : holds
    CONVERSATION ||--o{ MEMBERSHIP : grants
    CONVERSATION ||--o{ THREAD : groups
    THREAD ||--o{ MESSAGE : contains
    PRINCIPAL ||--o{ MESSAGE : authors
    MESSAGE ||--|{ REVISION : versions
    REVISION ||--o{ SEARCH_CHUNK : projects
    PRINCIPAL ||--o{ RUN : executes
    RUN o|--o{ MESSAGE : produces
    DECISION ||--|{ CITATION : requires
    REVISION ||--o{ CITATION : supports
```

## Identités et accès

| Relation | Colonnes et contraintes essentielles |
|---|---|
| `account`, `passkey`, `session` | Plan d’identité global isolé. Compte humain, handle WebAuthn aléatoire opaque unique, credential unique par RP, clé publique, état, révocation. Session liée au compte, empreinte du secret, création, échéances et révocation. Jamais de clé privée utilisateur. |
| `organization` | `id`, état, politique de conservation, profil crypto, `access_epoch`. Incrémenter l’époque avec les mutations de droits ; invalidation grossière mais simple au pilote. |
| `principal` | PK `(O,id)`, `kind=human/agent/service`, `state=historical/pending/active/suspended`, `account_id?`, rôle, `owner_id?`. Unique `(O,account_id)` si lié. Humain actif ⇒ compte validé ; machine ⇒ aucun compte humain et responsable actif. Une application connectée est distincte de l’acteur. |
| `workspace` | PK `(O,id)`, nom, état, espace par défaut unique par organisation. Au moins un espace à l’amorçage. Un espace appartient à un seul tenant. |
| `workspace_membership` | PK `(O,workspace_id,principal_id)`, état, date d’effet. FK composites vers espace et acteur. L’accès aux canaux publics dépend de cette relation, pas du seul rôle organisationnel. |
| `conversation` | PK `(O,id)`, FK `(O,workspace_id)`, unicité supplémentaire `(O,workspace_id,id)` pour les FK d’adhésion. `kind=public_channel/private_channel/direct/group_direct`, titre facultatif, état de publication, `last_seq`, `import_batch_id?`. Direct ⇒ privé, participants fixes. Le nom n’est pas une clé. |
| `membership` | PK `(O,conversation_id,principal_id)`, `workspace_id`, rôle local, état, date d’effet. FK vers `(O,workspace_id,conversation_id)` de la conversation et `(O,workspace_id,principal_id)` de l’adhésion à l’espace. Les FK prouvent la cohérence structurelle, pas l’état actif des deux liens. Voir [le domaine](domain.md). |

## Collaboration

| Relation | Contrainte ou index clé |
|---|---|
| `thread` | PK `(O,conversation_id,id)`, titre facultatif. Un message isolé ouvre un fil. L’effacement du premier message ne détruit pas les réponses. |
| `message` | PK `(O,id)`, FK composite vers fil, `author_id`, `via_app_id?`, `run_id?`, `occurred_at`, `created_at`, `current_version`, `deleted_at?`. Index `(O,conversation_id,occurred_at DESC,id DESC)` et équivalent par fil. |
| `revision` | PK `(O,message_id,version)`, éditeur, texte de repli, `blocks` JSONB versionnés et validés, état. Version courante existante à la fin de la transaction. Effacement du contenu indépendant du maintien d’un marqueur de suppression. |
| `reaction` | Unique `(O,message_id,principal_id,emoji_key)`. Ne pas inventer d’acteur si seul un total agrégé existe. |
| `attachment` | `(O,id)`, message, clé objet privée, taille, empreinte, état `unavailable/pending/ready/rejected`. Autoriser via le message, pas via la connaissance d’une URL. |
| `change` | PK `(O,conversation_id,seq)`, type, ID cible, version. Un changement de réaction ou suppression avance aussi le curseur. |
| `command_receipt`, `outbox`, `audit` | Respectivement déduplication des commandes, travail à livrer et trace des actions sensibles. Durées distinctes ; jamais d’historique de texte dans l’audit. |

## Migration, recherche et agents

- `import_source(O,id,provider,external_workspace_id,target_workspace_id)` unique par triplet organisation/fournisseur/espace ; `import_batch(O,id,source_id,digest,state,checkpoint)` identifie une tentative. Correspondances **typées** vers principal, conversation et message pour maintenir les FK. Pour un message, unicité `(O,source_id,external_channel_id,ts_text)` ; le nom de dossier et le lot ne participent pas à la clé.
- `search_chunk(O,message_id,version,part,lexemes)` référence une révision. `embedding(O,message_id,version,part,model_revision,vector)` unique par fragment et modèle ; dimension et distance fixées par génération. Ne jamais mélanger deux espaces vectoriels. Voir [recherche](search.md).
- `grant_scope(O,id,grantor_id,agent_id,conversation_id,actions,expires_at,revoked_at)` ; `run(O,id,grant_id,agent_id,state,budget,deadline,version)` garantit le même agent que la délégation par FK composite. `run_step` unique par mission et clé logique d’effet. `approval` liée à l’étape, empreinte, décideur, échéance et consommation unique.
- `decision(O,id,conversation_id,state,owner_id,supersedes_id?)`, `citation(O,decision_id,message_id,version)` référence une révision précise. Pilote : sources et décision dans la même conversation, pas de cycle de remplacement, une décision validée exige une citation lisible et un validateur humain. Vérifier ces contraintes multiligne en transaction. Une source retirée masque immédiatement le dérivé, même avant purge asynchrone.

## Cas négatifs à traduire en tests SQL

1. Un message de A qui référence le fil ou l’auteur de B échoue même pour un rôle capable de voir les deux organisations.
2. Deux créations concurrentes avec la même clé donnent un seul objet et un seul changement logique. Un rejet ne laisse pas de reçu de succès.
3. Un ancien embedding calculé après une édition n’est jamais sélectionnable. La suppression d’une source rend aussi sa synthèse non consultable.
4. Un profil historique dépourvu de compte peut signer l’historique au sens de l’attribution, mais ne peut pas ouvrir de session ni approuver une mission.
