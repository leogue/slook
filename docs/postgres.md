# Persistance PostgreSQL — pilote local

**Migrations 1 à 25** : identité, cloisonnement, passkeys, messagerie, membres, réactions, curseurs privés, recherche, missions, import Slack, notifications internes, documents texte et gestion des sessions et des participants, réservations S3 avec reprise après échec et index multimodal avec pages PDF, références de messages, mentions, historique, épingles, suivis, enregistrements, brouillons, administration des canaux, invités, gestion de l’équipe, permissions de groupe, journal de synchronisation et préférences de notification. Voir [API](api.md). La migration 8 exige l’extension `vector` dans `public`, à installer avant migration avec les droits d’administration PostgreSQL. Les scénarios de test utilisent uniquement des identités synthétiques.

## Vérification reproductible

Depuis la racine, `sh backend/test-postgres.sh` construit le conteneur de test et démarre un PostgreSQL 17 temporaire sans port publié. [Compose](../compose.test.yaml) utilise un projet distinct, un répertoire de données en mémoire et [trois rôles de test](../infra/postgres/test-bootstrap.sql). Le script nettoie ce projet à la sortie. Il ne fait aucune migration sur le service `db` de développement. Les identifiants factices et l’absence de TLS ne sont valables que sur ce réseau jetable ; ne pas réutiliser cette configuration pour un déploiement.

Les [tests SQLx](../backend/crates/slook-storage/tests/postgres.rs) sont marqués `ignored` dans la suite générale et exécutés explicitement dans le job GitHub `backend` :

- installation depuis zéro puis deuxième passage sans modification ; installation de la version précédente avec un compte puis mise à niveau sans perte ;
- [contrôle du catalogue PostgreSQL](../backend/crates/slook-storage/tests/support/schema.sql) après création et mise à niveau : colonne `org_id`, politiques restrictives, FK composites entre tables métier, privilèges sensibles et `search_path` des fonctions `SECURITY DEFINER`. Un octroi d’écriture volontaire dans la base jetable vérifie que le contrôle détecte la dérive. Ces contrôles structurels ne prouvent pas la logique des politiques ;
- vérification des rôles et de `ENABLE` + `FORCE ROW LEVEL SECURITY` ; refus par défaut sans contexte, y compris pour le propriétaire des tables métier ;
- même compte, mêmes identifiants locaux, organisations différentes et **même connexion physique** : résultat propre au tenant et disparition du contexte après `COMMIT` et `ROLLBACK` ;
- requête sans filtre applicatif, tentative avec un autre compte, espace non rejoint, suspension de l’organisation ou du principal, révocation d’adhésion et désactivation globale ;
- refus des écritures ordinaires. Dans la seule base de mise à niveau, des privilèges et une politique permissive supplémentaires permettent de vérifier qu’une insertion valide passe, mais pas un insert inter-tenant ni un changement d’organisation par update. Une FK composite refuse un acteur présent uniquement dans une autre organisation.

## Rôles et schémas

| Rôle | Droits | Limite |
|---|---|---|
| Administrateur du cluster | Provisionnement initial des rôles et bases | Jamais utilisé par le lecteur ou le migrateur |
| `slook_migrator` | Propriétaire de la base de test et des schémas, application des migrations, gestion des comptes | RLS forcée sur les lignes métier ; reste un rôle de confiance capable de changer les politiques |
| `slook_app` | Lecture de son propre compte actif (`id`, `state`), de son principal et des relations accessibles | Écritures par fonctions dédiées uniquement, sans DDL ni héritage du rôle migrateur |
| `slook_identity` | Vérification WebAuthn, sessions et événements de sécurité | Aucun accès aux tables de collaboration |

Prérequis de déploiement à préparer séparément : ces trois rôles dédiés, non superutilisateurs, sans `BYPASSRLS`, `CREATEROLE` ni `CREATEDB`, aucun droit indu par un autre groupe ; le migrateur doit pouvoir créer les schémas et la table de suivi SQLx. Les rôles ne sont pas créés par les migrations. Depuis la migration 3, prévoir aussi le rôle distinct `slook_identity` décrit dans [Identité persistante](sessions.md). Ne pas utiliser de pool applicatif pour migrer. Seule la configuration locale jetable est testée à ce jour.

1. [0001_identity.sql](../backend/migrations/0001_identity.sql) : `identity.account` est global. La politique de lecture métier exige le compte courant actif. Aucune passkey ni clé privée dans cette migration.
2. [0002_tenancy.sql](../backend/migrations/0002_tenancy.sql) : `slook.organization`, `principal`, `workspace` et `workspace_membership`. Les références entre objets métier incluent `org_id`. La FK différée de l’espace par défaut impose sa création dans la transaction d’amorçage. La commande `init` crée aussi le propriétaire humain initial et son adhésion dans cette transaction.

Chaque table métier a une politique **restrictive** `tenant_boundary` pour `USING` et `WITH CHECK`. Un contexte local absent ou réinitialisé à une chaîne vide ne donne aucune ligne. Les politiques permissives de lecture se cumulent avec cette restriction, jamais à sa place. L’autorisation plus fine suit les relations compte → acteur → organisation → adhésion → espace. Ajouter une nouvelle table impose d’activer et de forcer la RLS dans sa propre migration, pas de modifier rétroactivement la migration 2.

## Contrat de lecture et frontière de confiance

[`workspace_name`](../backend/crates/slook-storage/src/lib.rs) reçoit un compte déjà authentifié et une cible typée. La transaction privée limite d’abord son contexte avec `set_config(..., true)` : `slook.org_id` est le périmètre **demandé**, pas une preuve d’appartenance. La première et seule lecture vérifie l’appartenance active dans le même instantané que la récupération du nom, à la fois par les jointures du lecteur et par les politiques SQL. Aucun contenu n’est retourné auparavant. Compte, tenant ou espace inaccessible donnent `None` comme une cible absente ; une erreur SQL n’est pas transformée en autorisation.

L’adaptateur HTTP dérive `AccountId` de la session vérifiée, jamais d’un champ fourni par le client. Les variables de session PostgreSQL ne sont pas des secrets ni des identités infalsifiables : un code capable d’exécuter du SQL arbitraire sous le rôle applicatif peut les changer. Pas de SQL utilisateur, pas de `SET` de session persistant, pas de réutilisation de la décision pour une écriture. Une révocation est visible à la prochaine lecture après commit, pas rétroactivement sur une réponse déjà partie.

## Migration 4 — canaux, fils et messages

`0004_messaging.sql` n’accorde aucune écriture directe à `slook_app`. Les commandes SQL autorisées s’exécutent sous le rôle propriétaire non-superutilisateur, avec `search_path` fixé, objets qualifiés et `EXECUTE` retiré à `PUBLIC`. La RLS restrictive reste active, mais les politiques de maintenance permettent de voir les lignes de l’organisation. Chaque commande doit donc contrôler à nouveau le compte, le principal, l’espace et l’audience. Ne jamais autoriser le rôle HTTP à appeler les fonctions internes de verrouillage.

La publication verrouille le canal pour ordonner les changements et contrôler une clé d’idempotence. Le reçu contient une empreinte et non le texte. Les éditions écrasent le corps courant ; le journal et l’outbox contiennent des références. L’effacement ne constitue pas un effacement immédiat des sauvegardes. Une révocation d’espace supprime les participations pour ne pas restaurer les accès privés lors d’une réadhésion. Tests : [rejeu concurrent, isolement, suppression, révocation](../backend/crates/slook-storage/tests/support/messaging.rs).

Les missions locales contrôlent l’acteur humain, le principal machine, son responsable et `access_epoch`. Restent à implémenter les identités de workers externes, la livraison asynchrone et la politique de rétention. Ne pas élargir les politiques du lecteur humain pour faire fonctionner un worker.

## Migration 25 — synchronisation entre appareils

`0025_realtime.sql` ajoute `sync_mark` (une ligne par personne, ressource et conversation), `directory_revision` (compteur par organisation) et `notification_preference`. Des déclencheurs marquent les changements quelle que soit la commande. Le curseur est la plus ancienne transaction encore ouverte dans l’instantané du lecteur (`pg_snapshot_xmin`) : une validation tardive est donc répétée, jamais perdue, sans compteur partagé ni verrou entre deux publications. Une restauration logique dans un autre cluster change ces numéros ; voir [ADR-013](decisions.md#adr-013--rattrapage-par-état-et-présence-en-mémoire-proposé). [Tests](../backend/crates/slook-storage/tests/support/sync.rs) : validation tardive, regroupement, refus interorganisation, révocation, préférences et présence.

## Migration 26 — lectures pour un client

`0026_client_views.sql` remplace `message_tools` par `message_views`, qui complète une page entière de messages en un seul appel. La version par message relançait toutes les politiques imbriquées à chaque ligne : environ 3 secondes pour 100 messages sur une base locale, contre 0,4 pour l’appel groupé, dont l’essentiel est la planification. La fonction reste `SECURITY INVOKER` : les politiques s’appliquent, et un identifiant invisible ne revient pas. Appeler toute future fonction de lecture par lot pour la même raison. L’export JSONL utilise encore trois fonctions par message.

## Migration 27 — fiche d’annuaire

`0027_profile_fields.sql` ajoute à `slook.principal` `given_name`, `family_name`, `email` et `job_title`, vides par défaut et bornés par des contraintes. L’adresse est enregistrée en minuscules, sans unicité : elle n’identifie aucun compte et ne sert jamais à se connecter. `slook.profile` prend quatre paramètres de plus et `slook.members` les renvoie, avec le même filtre `directory_access` : un invité ne voit toujours que les personnes avec qui il partage une conversation.

`identity.account_organization` associe un compte aux organisations à interroger après connexion. Elle est globale, comme `account` : le lecteur n’y voit que ses propres lignes, sans écriture possible. Elle n’autorise rien ; une organisation qui a retiré la personne ne renvoie aucun espace. Un déclencheur la tient à jour et la migration reprend les comptes existants. [Tests](../backend/crates/slook-storage/tests/postgres.rs) : reprise depuis la version 25, refus interorganisation et révocation.

## Migration 28 — détails des messages sans contrôle répété

Avec `message_views` en `SECURITY INVOKER`, chaque réaction, épingle, mention ou réponse relançait toute la chaîne des politiques (message, conversation, espace, adhésion, principal, compte) : environ 0,75 s pour dix messages sur la base locale, et 1 376 lectures d’index dans le plan. `0028_message_details.sql` ajoute `slook.message_details`, en `SECURITY DEFINER`. Elle vérifie une fois que le lecteur peut voir la conversation, avec les mêmes conditions que ces politiques : compte et principal actifs, organisation active, adhésion active à l’espace, conversation non supprimée, canal public pour un non-invité ou participation sinon. Elle lit ensuite les détails sans contrôle par ligne. `reacted` et `saved` ne concernent que le lecteur, et ce qui appartient à un message supprimé reste masqué. Appelée directement, elle ne donne rien de plus que `message_views`. Les tests vérifient le refus d’une autre organisation et le retrait d’un canal privé.

`message_views` garde le même contrat et passe en PL/pgSQL, qui conserve ses plans pour la session. Elle filtre toujours les identifiants avec les politiques du lecteur. Elle lit une citation sous ces mêmes politiques, et seulement pour un message qui en contient une : la politique sur la source peut porter sur toute l’organisation. Mesure locale : environ 30 ms au lieu de 820 ms pour la même page. Toute modification des politiques de `conversation`, `workspace_membership`, `principal` ou `participant` doit être reportée dans `message_details`.

## Migration 29 — nom, type et aperçu des fichiers

`0029_file_details.sql` ajoute à `file_object` le nom d’affichage (`name`, vide par défaut), le type lu dans les octets (`media_type`, liste fermée) et l’aperçu PNG de la première page d’un PDF (`preview`, 1 Mio au plus). Des contraintes `CHECK` refusent un nom de plus de 200 caractères ou contenant un caractère de contrôle, une barre oblique ou un caractère de direction, un type hors liste et un aperçu qui n’est pas un PNG. `change_file` reçoit le nom et le type ; `file_info` et `message_details` les renvoient.

`slook.keep_preview`, en `SECURITY DEFINER`, enregistre l’aperçu calculé par l’API. Elle verrouille l’acteur, vérifie qu’il voit encore la conversation (mêmes conditions que `message_details`) et n’écrit que sur un PDF prêt d’un message non supprimé, et seulement si aucun aperçu n’existe : le premier gagne. La lecture de l’aperçu passe par les politiques du lecteur. Les tests vérifient le refus d’une autre organisation et le retrait d’un canal privé, en lecture et en écriture, le refus d’un contenu qui n’est pas un PNG, et le nettoyage des fichiers d’un message supprimé.

`0030_multiple_files.sql` permet plusieurs fichiers par message ([ADR-017](decisions.md#adr-017--plusieurs-fichiers-par-message-proposé)). L’index unique `one_file_per_message` devient `one_content_per_message` sur `(org_id, message_id, digest)` hors fichiers abandonnés. `change_file` verrouille le message pour compter les dépôts concurrents l’un après l’autre, libère d’abord les réservations expirées, restitue le fichier prêt de même contenu, renvoie `SL409` si ce contenu est encore en cours, puis `SL422` au-delà de 10 fichiers. `commit` et `delete` visent le fichier nommé. `message_details` ajoute `files`, trié par identifiant (ordre de dépôt), et garde `file` égal au premier ; l’export lit `files_info`. Les tests couvrent la limite, la restitution du même contenu, le retrait d’un seul fichier, le refus pour un autre participant, une autre organisation et une personne retirée du canal.

`0031_large_files.sql` porte la taille maximale à 1 Gio ([ADR-018](decisions.md#adr-018--gros-fichiers-envoyés-par-parties-proposé)). `digest` devient facultatif tant qu’un fichier n’est pas prêt (contrainte `known_content`) et `upload_id` garde l’identifiant de l’envoi multipart S3. `change_file` réserve sans empreinte pour un envoi en parties (expiration à 30 minutes), et `commit` reçoit alors l’empreinte et le type relus : si le message porte déjà ce contenu, la copie passe en `garbage` et l’`id` existant est renvoyé. `slook.file_upload`, en `SECURITY DEFINER`, vérifie à chaque partie que l’auteur participe encore à un canal non archivé et que l’envoi est ouvert, enregistre une seule fois `upload_id` et prolonge l’expiration. `collect_files` renvoie désormais `upload_id` pour abandonner l’envoi en plus de supprimer l’objet. Les tests couvrent la réservation sans contenu, le refus pour un autre participant, une autre organisation et un auteur retiré du canal, la publication, le contenu déjà présent et la collecte avec l’identifiant d’envoi.
