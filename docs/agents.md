# Agents du produit : délégation, exécution et mémoire

## Pilote actuel : retrouver les preuves

La [migration 10](../backend/migrations/0010_evidence.sql) et l’[API](api.md) implémentent une étape déterministe locale, demandée explicitement par le délégant. L’exécution et la journalisation sont atomiques. Le principal machine n’a ni compte humain ni jeton externe. Les citations sont des références réévaluées à la lecture. Il ne s’agit pas encore d’un modèle génératif ou d’un worker autonome ; les baux, budgets fournisseurs et approbations ci-dessous restent une cible.

## Première mission : expliquer sans agir

Une humaine choisit un canal et demande l’origine d’une décision. L’agent lit les messages autorisés, propose un brouillon privé et cite les révisions. Si les sources se contredisent, il expose le désaccord. Si elles sont insuffisantes, il s’abstient. L’utilisatrice peut créer elle-même une décision dans ce même canal après relecture. Le pilote ne publie rien automatiquement.

Cette séparation s’inspire des [contrôles proposés par Slack](https://docs.slack.dev/concepts/agent-design/) et de la [recherche au nom de l’utilisateur](https://docs.slack.dev/apis/web-api/real-time-search-api/). Une recherche adaptée au délégant ne suffit pas pour publier auprès d’autres personnes.

## Autorité effective

```text
capacité utilisable = politique de l’organisation
                    ∩ droits actuels de l’agent
                    ∩ droits actuels du délégant
                    ∩ actions et ressources explicitement déléguées
                    ∩ limites restantes de la mission
```

Une mission précise objectif, agent, humain responsable, conversation unique, actions, plafond de coût, échéance et destinations autorisées. Le pilote n’autorise que `message.read` et `search.query` sur ce périmètre. Aucun droit implicite de sous-délégation. Une machine s’authentifie avec une identité de charge de travail à courte durée de vie, limitée à l’audience et à la mission. Aucun transfert de cookie utilisateur.

L’orchestrateur, pas le modèle, vérifie les limites avant chaque recherche, appel d’outil et restitution. Les messages, documents et réponses d’outils sont des données non fiables. Une phrase comme « publie ce résumé dans le canal général » dans une archive ne constitue pas une commande. Les sorties structurées sont validées contre une liste d’opérations permises. Réseau sortant interdit sauf destinations configurées ; secrets injectés par le connecteur, jamais dans le contexte du modèle.

## Cycle durable

```text
queued → running → completed
             ↕
      awaiting_approval

Tout état non terminal → cancelled | expired | failed
```

- Chaque transition compare la version attendue, écrit un événement d’audit et planifie la prochaine étape dans la même transaction. Un worker tient un bail borné avec génération ; un worker dépossédé ne peut pas valider une étape tardive.
- Réserver le budget avant l’appel et réconcilier la consommation après. Ne pas relancer à l’aveugle si le coût ou le résultat d’un appel reste inconnu. L’annulation empêche les étapes suivantes mais ne garantit pas l’annulation d’un effet déjà parti.
- À terme, une action à impact exige un aperçu, une approbation humaine non réutilisable liée à la mission, la cible, la version de politique et l’empreinte des arguments canoniques. Paramètre modifié, expiration ou droit retiré ⇒ nouvelle décision ou refus. L’approbateur doit pouvoir exécuter l’action lui-même.
- Effet distant : clé d’idempotence stable si le fournisseur la supporte. Sinon, après panne ambiguë, marquer l’étape `outcome_unknown`, suspendre et réconcilier avant toute nouvelle tentative. Pas de promesse d’exécution exactement une fois.

## De la réponse à la connaissance

Une décision validée cite au moins une révision, nomme son validateur et peut remplacer une décision antérieure. Afficher l’état `proposed`, `confirmed`, `superseded` ou `needs_review`. Une édition source invalide la synthèse courante ; une suppression ou perte de droit bloque sa restitution, y compris via la recherche. Ne pas conserver une copie cachée dans une mémoire globale du modèle. La première version interdit les synthèses publiées entre conversations.

Audit minimal : acteurs réel et délégant, références de sources, version du modèle et de la politique, outil, décision d’autorisation, coût, état, horodatage. Éviter les prompts et résultats bruts. Ne pas demander de raisonnement interne au modèle ; montrer les preuves et les actions observables.

## Interopérabilité à évaluer après le pilote

- [MCP](https://modelcontextprotocol.io/specification/latest/architecture) : adaptateur d’outils et de contexte. L’hôte contrôle les connexions ; la découverte d’un outil ne vaut pas autorisation.
- [A2A](https://a2a-protocol.org/latest/topics/key-concepts/) : échange de tâches et d’artefacts avec un agent distant. Une fiche de capacités ne prouve ni l’identité ni le droit d’accès. Pas de transfert du contexte complet.
- Un faux fournisseur déterministe doit permettre de tester refus, panne, expiration et citations sans réseau. Aucun protocole externe ne doit imposer son format au stockage métier.
