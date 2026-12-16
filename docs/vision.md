# Vision — retrouver le pourquoi d’une décision

## Hypothèse produit

Première cible à interroger : équipes techniques de 20 à 200 personnes, déjà sur Slack, où les décisions se perdent entre discussions, alertes et tickets. Ce segment est une hypothèse, pas une étude de marché. L’administrateur décide de la migration ; le nouveau membre juge le résultat en retrouvant seul ce que l’équipe a décidé.

**Test produit :** six mois après un changement de fournisseur, une recrue demande « pourquoi avoir évité la région européenne ? ». La recherche retrouve le fil même si celui-ci parle de « résidence des données ». L’agent distingue une option évoquée, une décision approuvée et sa révision. Si les preuves manquent, il le dit. Il ne révèle pas l’existence d’un canal inaccessible.

L’unité durable est une décision avec sources, responsable, état et éventuel successeur. La discussion reste utilisable sans modèle. Un client doit pouvoir exporter les deux, relations comprises.

## Étude comparative

Comparaison de comportements documentés, pas de suppositions sur les bases internes de ces produits.

| Observation | Choix pour Slook | Limite assumée |
|---|---|---|
| [Slack](https://slack.com/intl/fr-fr/help/articles/220556107-Comment-lire-les-exportations-des-donn%C3%A9es-Slack) livre du JSON et des liens ; [Mattermost](https://docs.mattermost.com/administration-guide/onboard/bulk-loading-data.html) accepte un import en lot structuré. | Prévisualisation, correspondances stables et bilan par type avant publication. | Aucun engagement sur les données non exportées. |
| [Zulip](https://zulip.com/help/introduction-to-topics) organise les échanges par sujet ; [Discord](https://docs.discord.com/developers/topics/threads) traite le fil comme un sous-canal. | Un fil a un identifiant durable et un titre facultatif, indépendant du premier message. | Pas de droits propres aux fils au pilote. |
| [Linear](https://linear.app/docs/issue-relations) distingue relations et blocages ; [Notion](https://www.notion.com/help/relations-and-rollups) relie les objets entre bases. | Une décision peut en remplacer une autre ; le lien est typé et vérifiable. | Pas d’éditeur de bases généraliste ni de clone de gestionnaire de tickets. |
| [Slack](https://docs.slack.dev/ai/agent-governance/) recommande identité visible, contrôle et interruption. | Ces propriétés deviennent des contraintes du backend, y compris sans interface graphique. | Pas d’agent omniscient, pas d’exécution automatique après import. |
| [Matrix](https://spec.matrix.org/latest/client-server-api/) prévoit les trous de synchronisation ; [Automerge](https://automerge.org/docs/hello/) réconcilie les éditions locales concurrentes. | Reprise par curseur pour la messagerie ; tester un CRDT uniquement si l’édition simultanée de documents devient centrale. | Pas de fédération ni de promesse de modification hors ligne au départ. |

## Trois horizons

1. **Changer d’outil sans perdre confiance.** Réconcilier un export, contrôler les accès, lire et répondre dans les fils. Pouvoir ressortir les données dans un format documenté.
2. **Retrouver les preuves.** Détecter les décisions candidates sur demande, les faire valider, les signaler comme obsolètes si les sources changent. La mémoire n’est pas un journal de tout ce qu’un modèle a dit.
3. **Déléguer avec des limites.** Une mission traverse les changements de modèle et les redémarrages. Une action externe a une cible, un coût, une approbation et un résultat consultables. La plateforme ne dépend pas d’un fournisseur de modèles.

## Comment invalider la vision

Recruter trois équipes volontaires. Pour chacune, préparer dix questions réelles avec réponses et périmètre attendus, dont deux sans réponse accessible. Comparer recherche habituelle, recherche Slook et synthèse sourcée, en alternant l’ordre sur des questions équivalentes. Mesurer temps médian jusqu’à la bonne preuve, erreurs de contexte, abstentions, corrections et coût. Ne conserver que des mesures agrégées avec accord.

Cible expérimentale : réduire de 30 % le temps médian à exactitude au moins égale. Si les citations ne font pas mieux que les résultats bruts, améliorer la recherche avant d’automatiser. Toute fuite de contenu ou de métadonnée privée bloque le pilote, même si les moyennes sont bonnes.
