# Plan de réalisation et critères de passage

Pas de calendrier avant mesure. Chaque étape doit produire un résultat testable sans dépendre de la suivante. Les validations de sécurité s’appliquent en continu.

| Étape | Livrable backend | Critère de passage |
|---|---|---|
| 0 — Étude | Vision, modèle, ADR et protocoles de test | Relecture humaine des choix structurants ; documenter les désaccords avant de figer les interfaces |
| 1 — Diagnostic Slack | CLI Rust locale, dossier puis ZIP, rapport JSON versionné | Fixtures synthétiques reproductibles, aucun accès réseau ni fuite de contenu ; rejets bornés et diagnostic des cas inconnus |
| 2 — Identité et isolation | API, PostgreSQL, passkeys, organisations, sessions, audit | Deux organisations sur un même pool ; tests négatifs sur lectures et écritures ; perte de clé et révocation simulées ; matrice TLS réellement négociée |
| 3 — Collaboration et migration | Fils, messages, révisions, réactions, outbox, import préparé et publication | Redémarrage en milieu d’import, second passage sans doublon, accès refusé avant publication, réconciliation des écarts et reprise du flux après coupure |
| 4 — Recherche | FTS puis pgvector optionnel | [Mesures](search.md) publiées, comparaison à droits identiques, effacement et révocation sans résultat périmé ; dégradation lexicale testée |
| 5 — Première mission | Explication sourcée privée, fournisseur simulé puis modèle autorisé | Aucun effet externe non approuvé ; test de retrait d’accès pendant une mission, abstention et invalidation des sources |
| 6 — Pilote entreprise | Bascule répétée sur données autorisées, export de sortie, procédure d’exploitation | Restauration chronométrée, conservation et suppression vérifiées, test d’export aller-retour, risques résiduels acceptés et mesure de valeur avec les utilisateurs |

## Premier lot de travail Rust proposé

1. Initialiser le workspace minimal et un seul binaire `slook-import`. Définir les types `InspectionReport`, `Coverage`, `IssueCode` et la convention de comptage avant l’adaptateur. Pas de runtime serveur pour lire un dossier.
2. Créer un jeu synthétique minimal et un jeu reproduisant les agrégats de [l’export observé](migration/slack.md), sans recopier ses contenus. Tester les deux formes d’auteur, les canaux sans membres et les tableaux sentinelles.
3. Ajouter des cas adverses : JSON incomplet, identifiant manquant, type inconnu, découpage sur plusieurs jours, fil orphelin, doublon de timestamp dans deux canaux, caractères Unicode et entrée hors limites. Vérifier la sortie par comparaison à un rapport attendu.
4. Garantir que deux parcours de fichiers dans des ordres différents produisent le même rapport. Contrôler stdout et stderr avec des marqueurs sensibles synthétiques. Mesurer mémoire maximale sur un gros fichier généré avant de choisir les quotas.
5. Ajouter le lecteur ZIP derrière le même contrat. Comparer les rapports dossier/ZIP et tester les refus. Exécuter sur un export réel uniquement avec autorisation et hors CI.

## Arbitrages humains avant engagement

- **Avant identité** : domaine RP durable, procédure d’amorçage et de perte du dernier appareil ; hébergement mutualisé ou installation dédiée. Le nom du produit ne suffit pas à choisir un domaine.
- **Avant données réelles hébergées** : le serveur peut-il lire et indexer le texte ? Quel territoire, quelles durées de conservation, quelle exigence de transport hybride sans repli ? En cas d’E2EE obligatoire, reprendre l’ADR-004 avant l’indexation.
- **Avant migration pilote** : premier périmètre public uniquement acceptable ? Quels éléments manquants empêchent la bascule ? Qui valide les associations et la visibilité ?
- **Avant IA** : calcul local ou fournisseur approuvé, quelles données peuvent sortir, quel plafond de coût et quel jeu d’évaluation ? Par défaut, pas de sortie externe.

Ces points ne bloquent pas le diagnostic local sur données synthétiques.
