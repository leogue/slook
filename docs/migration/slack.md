# Premier export Slack : observations et tests d’import

Analyse locale d’un dossier décompressé, période annoncée du 31/10/2026 au 16/12/2026. Aucune donnée brute à versionner. Ce document décrit un échantillon, pas une spécification exhaustive de Slack. Aucune signature vérifiée, aucun import effectué.

## Inventaire de référence

- 2 entrées dans `users.json` (1 humain et 1 bot), 5 canaux publics dans `channels.json`, 5 entrées dans `integration_logs.json`.
- 18 fichiers `<canal>/AAAA-MM-JJ.json` : 21 objets `type=message`, dont 11 sans sous-type, 4 `bot_message`, 5 `channel_join` et 1 `bot_add`. Une réaction, aucun doublon de `(canal, ts)` observé. Les références `user` présentes et les membres déclarés correspondent à des utilisateurs connus.
- 38 blocs sur 15 messages : 16 `section`, 11 `rich_text`, 11 `context`. Quatre sections ont un `accessory`.
- `canvases.json` et `file_conversations.json` sont vides ; `lists.json` et `huddle_transcripts.json` valent `[""]` : ne pas les comptabiliser comme objets métier.
- Fichier caché `.slack-manifest.json` : `version`, `metadata`, `checksum`, `signature`. Distinguer présence et vérification. Ne pas faire confiance à une clé fournie par l’archive elle-même.

## Cas à reproduire dans les tests Rust avec des données synthétiques

1. Les 11 messages sans sous-type portent `user` humain et `app_id`. Ne pas déduire un auteur bot de `app_id`. Les 4 `bot_message` ont `bot_id` sans `user`. L’événement `bot_add` a les deux : distinguer initiateur et cible. Ne pas confondre identifiants de bot, d’application et d’utilisateur.
2. Deux canaux ont `members: []` malgré un ancien `channel_join`. Ne jamais accorder de droits à partir de l’historique. Ne pas activer un compte ni lier une passkey à partir d’un profil importé.
3. Conserver `ts` comme chaîne exacte. Pour dédoublonner, associer organisation cible, espace source stable, ID du canal et `ts`. Un second import identique ne doit créer ni message ni réaction supplémentaire.
4. Séparer contenu et événements système. Conserver les blocs structurés et le texte de repli. Traiter les messages historiques comme données non fiables : aucun déclenchement d’agent, notification, appel d’URL ou webhook pendant l’import.
5. Tester séparément les fils, fichiers, modifications, suppressions, canaux privés et messages directs : absents de cet échantillon. Leur absence ne permet pas de conclure qu’ils n’existent pas dans l’espace source.
