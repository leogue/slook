# Registre des décisions d’architecture (ADR)

**Statut de chaque ADR ci-dessous : proposé, décembre 2026.** Les exigences sont rappelées dans [l’index](README.md). Une validation humaine passe une fiche à « accepté » avec date et motif. Une décision acceptée reste dans l’historique ; une nouvelle fiche peut la remplacer en la référençant.

## ADR-001 — Monolithe modulaire Rust

L’import, les droits et la publication ont besoin de transactions communes. Préférer un workspace Cargo, un serveur Tokio/Axum, SQLx et un processus de travail issu du même code à des microservices ou à une crate par entité. L’inspecteur local reste indépendant du serveur. Coût : coordination des déploiements. Extraire un service seulement si isolation opérationnelle ou profils de charge mesurés le justifient.

## ADR-002 — État relationnel et publication transactionnelle

PostgreSQL garde l’état courant. Une transaction inscrit aussi les changements synchronisables et les tâches à distribuer (outbox). Écarter la double écriture avec un broker et la reconstruction intégrale depuis des événements : supprimer des données et exploiter les migrations devient plus simple. Coût : consommateurs idempotents, nettoyage et supervision du retard. Réévaluer le transport si la file compromet les requêtes interactives malgré les quotas.

## ADR-003 — Droits relationnels dans la transaction métier

S’inspirer de [Zanzibar](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/) sans déployer un graphe distribué. Un rôle global ne décrit pas l’accès à une conversation privée. Relations typées SQL et contrôle d’organisation par RLS permettent une révocation sans double écriture. Si les relations transitives ou plusieurs services l’exigent, comparer le modèle [OpenFGA](https://openfga.dev/docs/concepts) et les modes de [cohérence SpiceDB](https://authzed.com/docs/spicedb/concepts/consistency) sur nos tests de révocation avant extraction.

## ADR-004 — Passkeys, transport hybride, serveur de confiance

WebAuthn avec vérification utilisateur pour les humains ; identités de service courtes pour les machines. TLS 1.3 hybride quand négocié, profil strict à tester. Le pilote accepte que le serveur traite le contenu en clair en mémoire. Ce choix permet la recherche et exclut une promesse E2EE. Si un client exige que l’opérateur ne puisse rien lire, suspendre ce pilote pour lui et redessiner indexation, récupération et agents côté terminaux. Voir [sécurité](security.md).

## ADR-005 — Recherche hybride dans PostgreSQL

Préférer FTS + pgvector à un second magasin vectoriel : mêmes transactions, jointures de droits et effacements. La recherche lexicale fonctionne sans modèle. Commencer par le calcul exact puis comparer HNSW ; aucune dimension ni fournisseur arrêté. Coût : concurrence CPU, mémoire et WAL avec la messagerie. Isoler la charge si le [protocole de mesure](search.md) le justifie.

## ADR-006 — Agents distincts et missions persistantes

Un agent possède son identité, pas la session du délégant. État de mission et étapes persistés en SQL plutôt qu’une boucle en mémoire ou un moteur distribué dès le premier jour. Coût : gérer baux, reprises et annulations. Évaluer [Temporal](https://docs.temporal.io/workflows) lorsque des compensations et temporisations longues se multiplient ; vérifier alors la maturité de l’intégration Rust. MCP et A2A restent des adaptateurs, pas le modèle métier.

## ADR-007 — Import en deux temps et publication isolée

Écarter l’écriture immédiate dans une organisation en activité. Première cible : organisation neuve, lot préparé invisible, validation explicite puis bascule de visibilité atomique. Stockage temporaire supplémentaire, mais abandon avant publication et rapprochement vérifiable. Les fusions dans un espace déjà actif demandent une politique de conflit distincte.

## ADR-008 — Une organisation, plusieurs espaces explicitement cloisonnés

L’organisation est le tenant PostgreSQL et l’espace est un périmètre de collaboration interne. Un public limité à l’espace évite d’exposer les discussions d’une équipe lors de l’ajout d’un service ou d’une acquisition. L’alternative « une organisation par espace » dupliquerait les acteurs, les politiques et la gestion des accès. Coût : une relation d’adhésion supplémentaire à vérifier, même pour les propriétaires et administrateurs. Premier pilote avec un espace par défaut et chaque conversation dans un seul espace ; les canaux partagés et déplacements de conversations demanderont une nouvelle décision. La [première politique Rust](domain.md) permet d’évaluer ce choix avant le DDL.

## ADR-009 — Passkeys découvrables et état de cérémonie côté serveur

Préférer une connexion sans identifiant à une recherche de compte par e-mail qui risquerait de divulguer des inscriptions. Tester `webauthn-rs` dans `slook-auth`, indépendamment des rôles et du stockage SQL. Un seul RP par installation et une origine HTTPS configurée, sans sous-domaines implicites. Un flux serveur contient au plus un challenge, consommé même en cas d’échec ; ni état client signé ni bascule vers un mot de passe. Coût : recommencer après un redémarrage, départager les onglets concurrents, et valider sur navigateurs et clés physiques la prise en charge du flux découvrable. Pour plusieurs réplicas, établir une stratégie de consommation exclusive avant exposition. Voir le [contrat des passkeys](passkeys.md).

## ADR-010 — Pièce jointe texte transactionnelle pour le pilote (proposé)

Limiter le pilote à un document texte UTF-8 de 64 Kio par message. Garder les octets dans PostgreSQL sous RLS évite les objets orphelins et rend atomiques le rattachement, la suppression et la synchronisation. Coût : WAL et sauvegardes plus volumineux. Avant les fichiers binaires ou plus grands, prévoir stockage objet privé, chiffrement par organisation, quotas, quarantaine, analyse et purge. Ne pas généraliser cette solution aux médias.

## ADR-011 — RustFS local et objets S3 privés (proposé)

Le serveur signe les requêtes S3 avec `rusty-s3`, sans déléguer d’URL au navigateur. Les objets ont des clés opaques `v1/{org}/{uuid}`. La [migration 17](../backend/migrations/0017_objects.sql) réserve un emplacement sous RLS avant le PUT, puis vérifie à nouveau les droits pour rendre l’objet visible. Aucun appel réseau dans une transaction SQL. Un échec avant confirmation laisse une réservation invisible, récupérable après dix minutes. Le retrait logique est immédiat ; un nettoyage opportuniste tente jusqu’à huit suppressions à chaque dépôt ou retrait dans l’espace, avec reprise en cas d’échec. Sans activité, les objets peuvent persister : prévoir un worker de purge, des quotas par tenant et une politique de sauvegarde cohérente avant production. RustFS mono-nœud n’apporte pas de redondance.

## ADR-012 — Clipstral facultatif, isolé du backend Rust (proposé)

Utiliser [Clipstral](search.md) pour explorer la recherche de captures par texte. Le backend Rust conserve les décisions d’accès, la validation et la recherche PostgreSQL. Le processus d’inférence local, séparé pour isoler les dépendances PyTorch et le code spécifique du modèle, ne reçoit qu’une entrée à la fois, sans accès à S3 ni à PostgreSQL. Aucun téléchargement automatique de poids ni de contenu distant. Préférer une indexation explicite au traitement implicite d’un historique entier. Coût : mémoire, latence à froid et nécessité de contrôler chaque révision de code et de poids. Mesurer la qualité sur corpus synthétique bilingue avant toute activation par défaut.

## ADR-013 — Rattrapage par état et présence en mémoire (proposé)

Après une coupure, un appareil compare des positions (`last_seq` par conversation, révisions des ressources personnelles) au lieu de rejouer un journal d’événements. Une ligne par ressource suffit : stockage borné, aucune purge, aucun appareil trop en retard. Le curseur personnel s’appuie sur les numéros de transaction PostgreSQL. Écarter un compteur par personne, qui ferait s’attendre ou se bloquer mutuellement deux canaux notifiant les mêmes destinataires, et une séquence globale, qui perdrait les validations tardives. Coût : répétitions possibles, rythme global des transactions observable par les membres, et curseurs à invalider après une restauration logique. `410` couvre un numéro en avance sur la base ; **avant production**, ajouter une époque changée à chaque restauration.

Présence et frappe restent en mémoire : les écrire produirait du WAL et un historique de surveillance sans valeur durable. Coût : une seule instance. Pour plusieurs réplicas, relayer ces signaux et les réveils par un canal commun (`LISTEN/NOTIFY` ou équivalent) ; le contrôle toutes les 15 secondes rattrape déjà les données durables.

## ADR-014 — Contrat OpenAPI versionné et client généré (proposé)

Maintenir [`openapi.json`](../backend/openapi.json) à la main et le vérifier, plutôt que le déduire d’annotations Rust. Les réponses sont assemblées en JSON par PostgreSQL : des annotations décriraient des types que le serveur n’utilise pas. Deux contrôles évitent la dérive : égalité exacte entre routes servies et routes décrites, puis validation des échanges réels dans Chrome. Coût : modifier le contrat avec chaque route, et une opération non parcourue par le test Chrome n’a que sa route vérifiée ; le test affiche leur liste. Le serveur n’expose pas ce fichier.

Une enveloppe unique `{items, next}` et un format d’erreur unique évitent un traitement particulier par route. `code` ne dépend que du statut, sauf pour l’origine refusée : il ne révèle rien de plus. `403` distingue une réauthentification à demander d’une session perdue (`401`), ce qu’apprend seulement le détenteur d’une session valide. Rupture assumée avec les tableaux JSON et les corps d’erreur vides, avant tout client publié.

Le [client TypeScript](../clients/typescript/README.md) reste un paquet séparé, sans interface ni stockage. Ses types générés sont versionnés et comparés en CI.

## ADR-015 — Client web monopage TanStack (proposé)

Un client React monopage (TanStack Router par fichiers, TanStack Query, Vite, Tailwind CSS v4), servi en fichiers statiques sur la même origine que l’API. Écarter un rendu serveur Node (TanStack Start, Next.js) : un second runtime serveur à exploiter et à sécuriser, alors qu’Axum porte déjà sessions et droits, et que la recherche n’a pas besoin d’indexation publique. La même origine garde des cookies de session stricts et un seul RP WebAuthn ([ADR-009](#adr-009--passkeys-découvrables-et-état-de-cérémonie-côté-serveur)). Le client s’appuie sur le [client TypeScript](../clients/typescript/README.md) généré, lié depuis ses sources. Les pages sont servies avec une politique de contenu limitée à leur origine. Le design system est repris de Sky et porté de Svelte vers React ; voir [la fiche](design-system.md). Coût : premier affichage après chargement du bundle, pas de rendu sans JavaScript. Réévaluer si des pages publiques ou des contraintes de performance mesurées l’exigent ; TanStack Start reste compatible avec les mêmes routes.

## ADR-016 — Création d’organisation en libre-service et annuaire d’entreprise (proposé)

Aujourd’hui, une organisation naît seulement de `init`, lancé par un opérateur vérifié, et une personne n’entre que sur invitation approuvée. Le profil porte prénom, nom, e-mail professionnel et poste, déclarés par la personne : l’adresse sert à identifier et joindre, jamais à se connecter ni à rapprocher deux comptes ([sécurité](security.md)). Le sélecteur en haut à gauche liste les espaces de toutes les organisations du compte.

Proposition, à valider avant tout code :

1. **Arrivée.** Une personne invitée rejoint l’organisation qui l’invite, comme aujourd’hui. Sans invitation, la création d’un compte propose de créer une organisation vide dont elle est propriétaire, avec un espace par défaut. Aucune organisation existante n’est jamais déduite du domaine de l’adresse saisie.
2. **Ouverture contrôlée.** Création libre désactivée par défaut au niveau de l’instance. Quotas par compte (organisations créées, invitations) et liste d’attente possible, pour ne pas en faire un moyen d’envoyer des codes en masse.
3. **Annuaire d’entreprise (SSO).** Une organisation peut relier un fournisseur OIDC (Entra ID, Google Workspace, Okta) puis SAML si un client l’exige. L’annuaire fournit nom, prénom, e-mail, poste et appartenance ; il **remplace l’approbation manuelle** pour les personnes qu’il certifie, pas la passkey : la connexion reste par passkey, l’annuaire sert à l’enrôlement et au retrait. Un compte relié garde un identifiant stable (`iss` + `sub`), jamais l’e-mail.
4. **Domaines vérifiés.** Un domaine ne compte qu’après preuve DNS (enregistrement TXT). Il permet de proposer l’organisation à une personne certifiée par l’annuaire, jamais de l’y ajouter sur la seule adresse.
5. **SCIM 2.0.** Création, modification et suspension des personnes depuis l’annuaire. Une suspension SCIM révoque sessions et participations comme une suspension manuelle, dans la même transaction.

Coût : un second chemin d’entrée à auditer, la gestion des secrets et certificats des fournisseurs, des tests d’isolation sur les liens d’annuaire (table avec `org_id` et RLS forcée) et des quotas. Écarté : connexion par lien e-mail ou mot de passe, rapprochement automatique par adresse, organisation partagée par défaut entre inconnus.

## ADR-017 — Plusieurs fichiers par message (proposé)

Jusqu’ici, un message portait au plus un fichier S3 (index unique `one_file_per_message`). Une capture d’écran accompagnée d’un PDF demandait deux messages.

Décision proposée :

1. **Limite.** Jusqu’à 10 fichiers prêts ou en cours par message, 8 Mio chacun (1 Gio depuis l’[ADR-018](#adr-018--gros-fichiers-envoyés-par-parties-proposé)). Le onzième est refusé (`422`). La limite borne la taille d’une ligne d’historique et le coût d’un message pour le stockage.
2. **Un contenu, un fichier.** L’unicité passe de `(org_id, message_id)` à `(org_id, message_id, digest)`. Renvoyer les mêmes octets restitue le même fichier : une nouvelle tentative après une coupure ne crée pas de doublon.
3. **Dépôts séparés.** Le message est publié d’abord, puis chaque fichier est déposé par son propre `PUT`, comme avant. Pas d’envoi groupé atomique : un fichier qui échoue n’empêche pas les autres, et le client ne propose à nouveau que ceux qui manquent. `change_file` verrouille le message pour compter les dépôts concurrents l’un après l’autre.
4. **Contrat additif.** `files` (ordre de dépôt) s’ajoute aux messages, changements et exports ; `file` reste égal au premier. Les clients antérieurs continuent d’afficher un fichier.

Limites : la projection visuelle Clipstral reste unique par message (`PRIMARY KEY (org_id, message_id, modality)`) ; seule la dernière image indexée d’un message est cherchable par l’image, alors que chaque PDF garde ses pages. Écarté : un envoi multipart unique, qui obligerait à tout recommencer pour un seul fichier en échec, et des pièces jointes sans limite.

## ADR-018 — Gros fichiers envoyés par parties (proposé)

Un fichier était limité à 8 Mio, lu entier en mémoire par l’API à l’envoi comme au téléchargement. Slack accepte 1 Go par fichier.

Décision proposée :

1. **Limite.** 1 Gio par fichier, 10 fichiers par message. Jusqu’à 8 Mio, l’envoi en une requête reste inchangé.
2. **Parties via l’API.** Au-delà, le client envoie des parties de 8 Mio à l’API, qui les transmet à un envoi multipart S3. Pas d’URL signée remise au navigateur ([ADR-011](#adr-011--rustfs-local-et-objets-s3-privés-proposé)) : chaque partie repasse par l’authentification, le contrôle d’origine et la vérification d’accès. La mémoire est bornée à 8 parties en cours dans le processus.
3. **Contenu vérifié à la fin.** L’empreinte n’est pas fournie par le client : l’API relit le fichier assemblé pour calculer SHA-256 et lire le type, puis le publie. Une réservation sans contenu expire après 30 minutes sans partie ; la collecte abandonne alors l’envoi S3.
4. **Téléchargement en flux.** Au-delà de 8 Mio, le fichier est servi au fil de la lecture S3 ; l’empreinte et l’accès sont contrôlés à la fin et un écart coupe la connexion. Le nom vérifié au dépôt est proposé au navigateur (`filename*`).

Limites : pas de reprise d’un envoi après rechargement de la page ; pas d’aperçu, de visionneuse ni d’indexation au-delà de 8 Mio ; pas de quota de stockage par organisation, à prévoir avant une ouverture large. Écarté : URL S3 présignées (exposerait le stockage au navigateur), empreinte calculée par le client (non fiable et coûteuse en mémoire pour 1 Gio), lecture entière en mémoire côté API.
