# Contrat de migration Slack

Distinguer ce que Slack [permet d’exporter](https://slack.com/intl/fr-fr/help/articles/201658943-Exporter-les-donn%C3%A9es-de-votre-espace-de-travail), ce que [l’échantillon contient](slack.md) et ce que Slook sait convertir. « Absent de l’export » ne signifie ni « supprimé » ni « aucune conversation privée ».

## Premier jalon : inspection locale sans écriture métier

Interface proposée, non disponible : `slook-import inspect --source <dossier> --format json`. Commencer par un répertoire décompressé, puis ajouter le ZIP. Lire sans modifier, sans base ni réseau. Sortie JSON déterministe sur stdout, diagnostics expurgés sur stderr. Exemple synthétique abrégé :

```json
{
  "report_version": 1,
  "mode": "inspect",
  "manifest": "present_unverified",
  "counts": {"channels": 1, "messages": 2, "system_events": 1},
  "warnings": [{"code": "UNKNOWN_BLOCK", "count": 1}],
  "blockers": [],
  "coverage": {"direct_messages": "not_present"}
}
```

`messages` exclut les événements système. Sur l’échantillon : 15 messages + 6 événements = 21 enregistrements. Tester par fixtures synthétiques. Ne pas imprimer chemins personnels, titres, identifiants externes, URL, textes, noms ou adresses. Codes proposés : 0 inspection complète, 2 données bloquantes, 1 erreur d’exécution. Une couverture partielle reste visible même avec code 0.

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
