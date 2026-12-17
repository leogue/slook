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

## ADR-010 — Client web monopage TanStack

Un client React monopage (TanStack Router par fichiers, TanStack Query, Vite, Tailwind CSS v4), servi en fichiers statiques sur la même origine que l’API. Écarter un rendu serveur Node (TanStack Start, Next.js) : un second runtime serveur à exploiter et à sécuriser, alors qu’Axum porte déjà sessions et droits, et que la recherche n’a pas besoin d’indexation publique. La même origine garde des cookies de session stricts et un seul RP WebAuthn ([ADR-009](#adr-009--passkeys-découvrables-et-état-de-cérémonie-côté-serveur)). Le design system est repris de Sky et porté de Svelte vers React ; voir [la fiche](design-system.md). Coût : premier affichage après chargement du bundle, pas de rendu sans JavaScript. Réévaluer si des pages publiques ou des contraintes de performance mesurées l’exigent ; TanStack Start reste compatible avec les mêmes routes.
