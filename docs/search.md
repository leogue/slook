# Recherche hybride : PostgreSQL FTS et pgvector

**Question à trancher par mesure :** sur un corpus d’entreprise bilingue, la proximité sémantique aide-t-elle à retrouver une preuve sans détériorer les recherches exactes, le cloisonnement et la latence des messages ?

Une référence comme `INC-427` appelle une correspondance littérale. « Pourquoi a-t-on changé de région ? » peut appeler un message sans mot commun. Ne pas remplacer le premier cas par le second.

## Pilote implémenté

La [requête SQL](../backend/crates/slook-storage/src/messaging/search.sql) combine FTS `simple` et cosinus exact par RRF, dans un seul instantané sous RLS. Les deux branches partagent les mêmes filtres d’espace, de canal, d’auteur et de fil. La [migration 8](../backend/migrations/0008_search.sql) exclut les directs de la vectorisation, vérifie la révision à l’insertion et purge les projections lors des éditions et suppressions. Les tests injectent des vecteurs synthétiques sous le rôle de migration. L’application n’a pas de droit d’écriture directe sur les tables de projections.

La [migration 32](../backend/migrations/0032_search_text.sql) indexe chaque texte trois fois : mots tels qu’écrits, sans accents ni majuscules, et leurs racines françaises. Chaque mot de la question doit correspondre, soit à un début de mot (trois lettres au moins), soit à la même racine. « maquette » trouve donc « Maquettes », « reunion » trouve « Réunion », « maq » trouve « maquettes » ; `INC-427` reste exact. Les mots vides (« le », « de ») ne sont cherchés que tels quels.

Sans modèle configuré, la recherche est seulement lexicale : l’interface n’envoie pas `clipstral`, et les projections ne sont calculées qu’à la demande de l’auteur. Il n’y a pas encore de worker d’indexation, de filtre temporel ou de priorité dédiée aux identifiants. Les tests vérifient le cloisonnement et la fusion, pas la pertinence sémantique.

## Clipstral local facultatif

[Mistral Multimodal Embed 1B](https://huggingface.co/mistralai/Mistral-Multimodal-Embed-1B) ([documentation Mistral](https://docs.mistral.ai/models/mistral-multimodal-embed)) est un double encodeur de 1,24 milliard de paramètres sous Apache 2.0. Texte multilingue, image et vidéo partagent 1 024 dimensions normalisées. L’intérêt pour Slook est de retrouver une capture par une question textuelle, pas de remplacer les correspondances exactes. La pertinence sur les discussions internes reste à mesurer. La vidéo n’est pas prise en charge par cet adaptateur.

La [migration 18](../backend/migrations/0018_clipstral.sql) sépare cet espace des 384 dimensions initiales. Révision du modèle obligatoire, une projection texte et une image par message, meilleure distance par message avant fusion. Une édition invalide les deux ; retirer le fichier invalide l’image. Une suppression d’index empêche un calcul déjà engagé de rétablir les vecteurs. Le pilote n’indexe que sur demande explicite de l’auteur, sans traitement automatique des imports ni des directs.

### Activation locale

Le Compose standard ne télécharge ni poids ni bibliothèque d’inférence. Préparer hors du dépôt une copie autonome du checkpoint officiel, sans liens vers un cache extérieur. **Vérifier sa provenance et examiner son code Python** : le chargement nécessite `trust_remote_code=True`, limité ici au dossier local monté en lecture seule. La révision fournie sert à séparer les générations ; ce n’est pas une preuve d’intégrité. Ne pas monter un dossier non vérifié. Prévoir plusieurs Gio pour les poids et les dépendances, et suffisamment de RAM pour les poids en float32 (environ 5 Go avant les activations).

```sh
export SLOOK_CLIPSTRAL_PATH=/chemin/absolu/vers/le/checkpoint
export SLOOK_CLIPSTRAL_REVISION='remplacer-par-le-commit-hexadecimal-de-40-caracteres'
docker compose -f compose.dev.yaml -f compose.clipstral.yaml up -d --build gateway clipstral
```

Le [service d’inférence](../infra/clipstral/server.py) n’a pas de port publié, ne reçoit aucun cookie Slook et ne télécharge aucune URL. Le [réseau interne](../compose.clipstral.yaml) le relie uniquement à l’API. Il accepte un texte de 2 048 tokens maximum ou une image PNG/JPEG fixe de 12 mégapixels maximum. L’API limite les requêtes simultanées et vérifie dimension, norme, génération et droits avant de publier les projections. En recherche, l’indisponibilité ou un délai dépassant trois secondes laisse la voie lexicale disponible. Voir le [contrat HTTP](api.md).

Le test Chrome branche une fonction déterministe à la place du modèle pour vérifier le trajet RustFS → encodeur → pgvector → recherche → retrait. Ce test n’exécute pas les poids réels ni le décodage des images par le modèle.

### Vérifier une installation avec ses poids réels

Une fois le service `clipstral` déclaré `healthy` par Compose, lancer :

```sh
docker compose -f compose.dev.yaml -f compose.clipstral.yaml exec -T clipstral python -I /opt/clipstral/check.py
```

Le [diagnostic](../infra/clipstral/check.py) génère trois PNG et trois légendes françaises, sans requête vers Internet. Il vérifie la génération, la dimension, la norme, l’absence de sorties identiques et le refus d’une image invalide. `text_to_image_top1` est le **nombre** de bonnes associations strictes sur les trois paires, pas une mesure de pertinence sur les échanges d’une équipe. Un score faible doit être examiné, pas masqué par un seuil arbitraire. `elapsed_seconds` inclut les six encodages. Aucune image, légende ou représentation n’est imprimée.

Pour tester uniquement la logique du diagnostic, sans modèle, exécuter `python3 -B infra/clipstral/test_check.py` avec Pillow installé. Les vecteurs de ces tests sont synthétiques.

## PDF par page

Après configuration du modèle local ci-dessus, ajouter le [service de rendu](../compose.pdf.yaml) :

```sh
docker compose -f compose.dev.yaml -f compose.clipstral.yaml -f compose.pdf.yaml up -d --build gateway clipstral pdf
```

Le dépôt dans RustFS ne déclenche aucune analyse. L’auteur choisit explicitement [l’indexation du fichier](api.md). Le [service Rust](../backend/crates/slook-pdf/src/main.rs) appelle PDFium dans un processus neuf par document. Son conteneur non privilégié est en lecture seule, sans accès à Internet, PostgreSQL, RustFS ni au modèle. Il utilise la bibliothèque native livrée avec `pypdfium2`, pas un interpréteur Python. Les pages sont rendues en PNG en mémoire (grand côté de 1 024 pixels), sans annotations ni formulaires interactifs. Pour la recherche, aucune page rendue n’est conservée. Seul l’[aperçu de la première page](api.md#fichiers-binaires-privés-s3), demandé à l’affichage, est gardé en base (800 pixels, 1 Mio au plus). Les pages de la visionneuse (1 600 pixels, 4 Mio au plus) sont rendues à la demande, une à la fois, et ne sont pas conservées.

- Chaque page produit une projection visuelle Clipstral. Une page sans texte reste donc recherchable par similarité. Pas d’OCR.
- Le texte natif normalisé alimente la recherche lexicale ; ses 1 536 premiers octets au plus, sans couper de caractère UTF-8, alimentent une seconde projection Clipstral. Le texte extrait peut différer du rendu ou inclure du texte masqué : vérifier l’original, notamment en cas de caviardage.
- Le classement ne compte chaque message qu’une fois par voie, quel que soit le nombre de pages. La citation privilégie la meilleure page lexicale puis, à défaut, la page sémantique la plus proche. Ce n’est pas une preuve de pertinence.
- Le pilote accepte 1 à 8 pages non chiffrées, 8 Mio par fichier, au plus 16 Kio de texte normalisé par page et un rapport de dimensions de 16 au maximum. Rendu limité à 20 s et 512 Mio ; indexation limitée à 120 s et un calcul à la fois par API. La requête attend le résultat, sans file de reprise persistante.
- La session, les droits et la source sont revérifiés avant chaque calcul. L’écriture finale remplace toutes les pages en une transaction. Une modification, une suppression ou un retrait invalide les pages ; une ancienne tentative ne peut pas annuler un retrait. Les recherches restent filtrées par RLS.

## Chemin de lecture proposé

1. Établir le sujet, l’organisation et les restrictions éventuelles de la mission. Construire la relation des messages publiés, non supprimés, dans leur révision courante, lisibles par ce sujet. Ajouter les filtres canal, auteur, plage de dates et fil. Ces conditions font partie de **chaque requête SQL**, pas d’un filtrage en Rust après un top global.
2. Branche lexicale : identifiants normalisés sur index dédié, `tsvector` + GIN pour le texte. Comparer configuration `simple` et configurations français/anglais, notamment pour le code et les accents. [Documentation PostgreSQL FTS](https://www.postgresql.org/docs/current/textsearch.html).
3. Branche sémantique optionnelle : encoder la question avec la même génération que les fragments autorisés, distance cosinus `<=>` pour un modèle compatible. Référence exacte sur l’ensemble admissible. Si modèle absent, désactivé ou hors délai, renvoyer le lexical sans bloquer.
4. Par branche, retenir le meilleur fragment de chaque message et classer les messages. Fusionner les 50 premiers de chaque liste par Reciprocal Rank Fusion : `score(m) = somme(1 / (60 + rang(m)))`, rang dès 1, contribution nulle si absent. Constantes expérimentales. Priorité distincte à un identifiant exact demandé. Départager de manière stable par ID.
5. Revalider droits et révisions avant de produire extraits, liens ou contexte pour un modèle. Si la politique change en cours de traitement, invalider et recommencer ou refuser. Éviter les caches partagés au pilote. Aucune statistique globale du corpus privé dans la réponse.

## Cycle de vie des projections

- Un fragment ne traverse jamais deux messages. Conserver les offsets, la version du découpage et l’ID du modèle. La conversion blocs → texte ne charge aucune URL. Seule une image explicitement sélectionnée peut être vectorisée en plus du texte du message ; jamais un direct.
- Index lexical mis à jour avec la révision. Encodage hors transaction par travail idempotent `(O,message,version,part,model_revision)` ; ne publier que si source et consentement sont toujours valides. Une importation ne lance pas un calcul externe implicitement.
- Révocation : visibilité calculée au présent, sans attendre une réindexation. Suppression : exclure immédiatement puis purger projections, caches et dérivés. Contrôler le retard de purge. Pas d’embedding ni de question brute dans les traces.
- Nouveau modèle : nouvelle génération physique adaptée à sa dimension, reconstruction en parallèle, validation sur le même jeu, bascule atomique, retrait de l’ancienne après la fenêtre de retour. Ne jamais comparer des vecteurs de modèles différents.

## Pourquoi ne pas commencer par HNSW ?

[pgvector](https://github.com/pgvector/pgvector#filtering) permet le calcul exact et des index approximatifs. Un parcours approximatif peut visiter surtout des lignes ensuite écartées par les filtres. Un employé autorisé à voir 1 % des messages peut donc recevoir trop peu de résultats, même si les droits sont correctement appliqués. La qualité et le temps de recherche peuvent aussi dépendre des autres organisations.

Commencer par des index B-tree sur les restrictions et une référence exacte vérifiée avec `EXPLAIN (ANALYZE, BUFFERS)` sur données synthétiques. Si nécessaire comparer HNSW, scans itératifs selon version et partitionnement des gros espaces. Ne pas abaisser les contrôles d’accès pour remplir une page.

## Expérience reproductible proposée — aucun résultat mesuré

| Axe | Protocole initial |
|---|---|
| Corpus | Générateur à graine fixe, 10 000 puis 1 million de messages synthétiques, français/anglais, code, alertes et doublons. Deux organisations avec marqueurs privés disjoints. Visibilité de 1 %, 10 %, 100 %. |
| Requêtes | 100 requêtes annotées : 25 identifiants, 25 paraphrases, 25 questions contextuelles, 25 sans réponse accessible. Séparer réglage et évaluation finale. |
| Variantes | Lexical seul, vecteur exact seul, hybride exact, hybride HNSW si nécessaire. Même instantané, même modèle, même matériel, versions et paramètres publiés. |
| Mesures | nDCG@10 sur jugements humains ; rappel ANN@10 contre les voisins exacts **autorisés** pour les mêmes filtres ; taux de succès top 1 des identifiants, résultats interdits, coût et taille des index. |
| Charge | Distinguer cache froid et chaud, 1 et 20 clients avec écritures concurrentes ; relever p50/p95/p99, mémoire, débit d’indexation, temps d’encodage séparé et latence totale. |

Seuils de départ à valider : zéro résultat interdit, pas de régression top 1 des identifiants, gain relatif de 10 % de nDCG@10 sur paraphrases face au lexical. N’adopter HNSW que si l’exact dépasse le budget proposé de 300 ms p95 côté base et si le rappel ANN@10 atteint 95 % **dans chaque classe de visibilité**. Si les gains ne compensent pas le coût, garder le lexical seul pour le pilote.
