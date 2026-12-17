# Contrat de migration Slack

Distinguer ce que Slack [permet d’exporter](https://slack.com/intl/fr-fr/help/articles/201658943-Exporter-les-donn%C3%A9es-de-votre-espace-de-travail), ce que [l’échantillon contient](slack.md) et ce que Slook sait convertir. « Absent de l’export » ne signifie ni « supprimé » ni « aucune conversation privée ».

## Premier jalon : inspection locale sans écriture métier

Disponible : `slook-import inspect --source <dossier-ou-zip> [--format json]` ([compilation](../../backend/README.md)). Lecture seule, sans base ni réseau. Le ZIP est lu en mémoire sans extraction sur disque (32 Mio compressés au maximum, entrées stockées ou Deflate, non chiffrées, noms UTF-8, métadonnées Slack à la racine). Les entrées ambiguës ou se chevauchant, les liens et chemins non sûrs sont refusés. Les limites de 20 000 entrées, 16 Mio par fichier et 512 Mio décompressés sont également appliquées aux tailles déclarées des entrées ignorées. Seuls les fichiers analysés sont décompressés. Sortie JSON déterministe sur stdout, diagnostics expurgés sur stderr. Exemple synthétique abrégé :

```json
{
  "report_version": 1,
  "mode": "inspect",
  "complete": true,
  "manifest": "present_unverified",
  "counts": {"channels": 1, "messages": 2, "system_events": 1},
  "warnings": [{"code": "UNKNOWN_BLOCK", "count": 1}],
  "blockers": [],
  "coverage": {"direct_messages": "not_present"}
}
```

`messages` exclut les événements système. Sur l’échantillon : 15 messages + 6 événements = 21 enregistrements. Tester par fixtures synthétiques. Ne pas imprimer chemins personnels, titres, identifiants externes, URL, textes, noms ou adresses. Codes : 0 sans blocage (avertissements possibles), 2 données bloquantes ou usage incorrect, 1 erreur d’exécution. Usage incorrect et erreurs d’accès ne produisent pas de JSON.

### Portée du rapport v1

- `complete` indique que le parcours a pu se terminer, pas que tout est migrable. En cas d’arrêt anticipé (structure, quota, JSON), les compteurs sont réinitialisés, le premier blocage est retourné et `complete=false`. Les erreurs de référence détectées pendant un parcours complet restent dans `blockers`. Vérifier aussi `warnings` et `coverage`.
- `users` inclut les bots ; `messages` inclut les réponses et `bot_messages` (sous-type explicite). Un `app_id` seul ne désigne pas un bot. Un sous-type inconnu compte comme message avec avertissement. `reactions` additionne les `count` déclarés ; `file_references` ne compte pas les octets. Un parent manquant est signalé une fois par racine et par canal.
- Lecture des répertoires dont le nom correspond à un canal public après normalisation NFC. Tous leurs fichiers `.json` sont traités comme historiques. Autres dossiers signalés et non interprétés. Les index privés sont détectés par leur présence, pas analysés. Les autres métadonnées (listes, canevas, intégrations, etc.) sont ignorées ; le manifeste est détecté, jamais vérifié.
- Limites initiales de la CLI Unix : 20 000 entrées, un niveau de sous-dossiers, 16 Mio par fichier lu, 512 Mio cumulés, 500 000 enregistrements (index compris), 1 Mio par élément, limite de récursion de `serde_json` et délai coopératif de 120 s. Un fichier borné est chargé à la fois, puis les objets sont décodés individuellement. Les identifiants sont conservés pour les rapprochements ; les timestamps sont libérés après chaque canal.
- Sont refusés les liens rencontrés dans le dossier, fichiers spéciaux et collisions entre noms normalisés NFC et mis en minuscules. Fournir un chemin source de confiance vers un dossier local immuable. Le délai ne peut pas interrompre un appel disque bloqué.

## Préparation privée v1

L’[API](../api.md) accepte un sous-ensemble plus strict que l’inspecteur. Un ZIP de 8 Mio maximum, 16 Mio décompressés, 20 000 enregistrements et 8 Mio de plan JSON. Une préparation à la fois par processus, réception limitée à 30 secondes. Un seul lot par espace vide, dans une transaction. Pas encore de reprise partielle. L’empreinte porte sur l’équipe déclarée par le propriétaire et le plan normalisé, **pas** sur les octets du ZIP ; elle ne prouve pas l’origine.

`users.json` et `channels.json` sont nécessaires. Refus des index privés, du manifeste non vérifiable, des canaux déclarés partagés ou privés, des auteurs inconnus, des racines manquantes et des modifications ou suppressions système. Les timestamps `10 chiffres.6 chiffres` restent des chaînes. Les événements administratifs pris en charge sont comptés mais pas convertis. Seuls les identifiants, indicateurs de bot, noms de canaux, textes de repli et relations de fils sont préparés. Profils, membres, blocs, réactions et fichiers ne sont pas repris. Ce n’est pas une migration exhaustive. Les textes et identifiants conservés restent confidentiels ; supprimer explicitement les lots abandonnés.

## Publication initiale v1

Après [confirmation explicite](../api.md), une transaction verrouille l’organisation, vérifie le propriétaire, le lot, l’équipe, l’empreinte et l’absence de toute conversation dans l’organisation. Les canaux deviennent privés, avec un seul participant initial. Ne partager l’historique qu’après validation des droits des destinataires. Les profils historiques restent sans compte ni adhésion. Le pilote crée les fils, ordonne les messages selon `ts` à la microseconde et initialise le curseur du propriétaire en fin d’historique. Aucun événement de livraison n’est émis. Le journal de synchronisation reste consultable avec les droits courants.

La publication consomme le lot et conserve un reçu permettant de rejouer la même confirmation sans doublon. Une seule publication est possible par organisation. Pas de rapprochement ultérieur des profils ni de conservation des références `bot_id` et `app_id` après publication. Les enrichissements, modifications incrémentales et règles de conflit ci-dessous restent une cible.

### Cible au-delà de cette version

## Traitement des entrées

- Limiter fichiers, taille par entrée, total décompressé, profondeur JSON et temps. Parcourir les tableaux progressivement. Refuser liens symboliques, chemins absolus, remontées, noms en collision après normalisation et entrées ZIP ambiguës. Ne jamais extraire aveuglément. Tester les mêmes règles pour dossiers et archives.
- Distinguer manifeste absent, présent non vérifié, valide et invalide. Ne pas annoncer une vérification faute de format et d’ancre de confiance indépendants. Une signature reconnue invalide bloque la publication. Calculer une empreinte de lot pour la reprise, pas comme preuve d’origine.
- Résoudre d’abord utilisateurs, applications et canaux, puis messages, puis références croisées. Garder `ts` et `thread_ts` comme chaînes ; une réponse peut précéder sa racine dans le parcours. Racine absente : fil signalé incomplet, jamais de faux message. `bot_id`, `app_id` et `user` restent distincts.
- Ne pas suivre les URL. L’export JSON comporte des liens et non une garantie de disponibilité des fichiers. Les noter comme indisponibles. Une future récupération nécessite un connecteur autorisé, des destinations limitées, contrôle des redirections, analyse des fichiers et rapport séparé.

## Publication future, organisation neuve seulement

1. **Planifier.** L’administrateur confirme espace source stable, périmètre et autorisation. Ne pas identifier un espace par son nom. Adhésions historiques = suggestions à valider, profils historiques sans connexion. Visibilité ambiguë ou élargie : bloquer le canal concerné, jamais de publication implicite en public.
2. **Préparer.** Données dans un lot isolé non consultable par les membres. Transactions par lot borné avec checkpoint et déduplication persistés ensemble. Une reprise exige le même contenu et la même version de convertisseur. Aucune notification, action d’agent, indexation distante ou webhook.
3. **Réconcilier.** Pour chaque type, `lus = créés + déjà présents + mis à jour + ignorés justifiés + en conflit + rejetés`. Signaler les éléments inconnus et références non résolues. Le rapport d’application distingue les écritures réellement validées des prévisions de simulation.
4. **Publier.** Revalider mandat, empreinte du plan, absence de blocage et droits cibles. Bascule atomique de l’espace préparé. Invalider les caches ; ne pas rejouer le passé comme de nouveaux messages. Avant publication, abandon = purge du lot. Après publication, pas de suppression aveugle des modifications des utilisateurs.
5. **Sortir.** Prévoir un export Slook versionné, JSONL par type, identifiants stables, relations et manifeste de fichiers. Tester la réimportation dans un espace vide sans exporter credentials, clés ou secrets. Documenter les pertes éventuelles.

## Règles de conflit

| Situation | Comportement |
|---|---|
| Même clé source, même contenu canonique | compter comme déjà présent, aucun nouvel effet |
| Même clé, version source plus récente prouvée, pas de modification locale | nouvelle révision pendant la préparation |
| Édition locale, ordre incertain ou identifiant ambigu | conflit explicite ; ne pas écraser |
| Objet absent du nouvel export | ne pas en déduire une suppression |
| Canal renommé ou répertoire non attribuable | privilégier l’ID vérifié, sinon demander une correspondance |
| Bloc inconnu avec texte de repli | conserver le texte inerte et signaler la perte de format |
| Conversations privées non prises en charge | isoler, indiquer le manque ; aucune conversion en canal public |

Une synchronisation continue ou une fusion dans un espace actif sort de ce contrat. Avant bascule réelle, convenir d’une période de gel et vérifier le dernier export disponible avec l’entreprise.
