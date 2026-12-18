# Étude initiale — décembre 2026

Point de départ : [README du projet](../README.md). Sauf indication explicite, les documents décrivent une cible. Le [domaine Rust](domain.md) distingue les règles testées des futurs services. Les liens externes au fil des fiches distinguent les pratiques observées des recommandations pour Slook.

| Question | Document |
|---|---|
| Pour qui et pourquoi changer de produit ? | [Vision, comparaison et hypothèses](vision.md) |
| Quelles alternatives avons-nous écartées ? | [Registre des ADR](decisions.md) |
| Comment traiter une commande, synchroniser et reprendre après panne ? | [Architecture](architecture.md) |
| Qu’est-ce qu’une organisation, un espace et un acteur ? Qui peut publier ? | [Domaine et règles exécutables](domain.md) |
| Quelles clés, contraintes et relations garantir ? | [Modèle logique](data-model.md) |
| Comment tester le schéma et l’isolation PostgreSQL ? | [Migrations, RLS et rôles](postgres.md) |
| Que vérifie WebAuthn avant la création d’une session ? | [Passkeys et menaces](passkeys.md) |
| Comment démarrer le serveur et utiliser ses routes ? | [API locale](api.md) |
| Quel est le contrat exact de chaque route ? Comment l’appeler en TypeScript ? | [OpenAPI](../backend/openapi.json), [erreurs et collections](api.md#contrat-v1), [client](../clients/typescript/README.md) |
| Comment reprendre après une coupure et synchroniser plusieurs appareils ? | [Synchronisation de l’espace](api.md#synchronisation-de-lespace-présence-et-frappe) |
| Comment récupérer les messages et pièces jointes accessibles ? | [Export JSONL par conversation](api.md#export-jsonl-dune-conversation) |
| Comment sont enregistrées les clés et révoquées les sessions ? | [Identité persistante](sessions.md) |
| Comment lancer le client web et qu’y trouve-t-on ? | [Guide du client](../frontend/README.md) |
| Quels jetons et composants pour le client web ? | [Design system](design-system.md) |
| Qui peut voir quoi ? Que protège réellement le post-quantique ? | [Sécurité et menaces](security.md) |
| Comment chercher sans exposer de canaux privés ? | [Recherche et protocole pgvector](search.md) |
| Qui peut déléguer, approuver ou interrompre une mission ? | [Agents et mémoire](agents.md) |
| Que contient réellement le premier échantillon ? | [Observations Slack](migration/slack.md) |
| Que faire des conflits et données manquantes ? | [Contrat de migration](migration/contract.md) |
| Que construire et tester en premier ? | [Feuille de route](roadmap.md) |

## État des choix

- **Exigences du projet** : backend Rust ; client web relié à l’API ([ADR-015](decisions.md#adr-015--client-web-monopage-tanstack-proposé)), isolation multi-tenant par organisation avec [RLS PostgreSQL obligatoire](security.md) sur les tables métier, accès humain exclusivement par passkey, préparation post-quantique, portabilité Slack, agents prévus dans les identités dès le départ.
- **Propositions** : monolithe modulaire, PostgreSQL, recherche hybride avec pgvector, délégation restreinte et pilote avec serveur de confiance, création d’organisation en libre-service et annuaire d’entreprise par SSO ([ADR-016](decisions.md#adr-016--création-dorganisation-en-libre-service-et-annuaire-dentreprise-proposé)), plusieurs fichiers par message ([ADR-017](decisions.md#adr-017--plusieurs-fichiers-par-message-proposé)), gros fichiers envoyés par parties ([ADR-018](decisions.md#adr-018--gros-fichiers-envoyés-par-parties-proposé)). Voir les [ADR](decisions.md) avant implémentation.
- **À mesurer** : qualité de recherche, performances, coûts, récupération de compte et valeur d’une mémoire validée. Un petit export ne constitue ni un benchmark ni une preuve de couverture.

Les règles de travail sont dans [AGENTS.md](../AGENTS.md). Une évolution des droits doit être répercutée dans le modèle, la recherche, la synchronisation, les imports et les tests des agents.
