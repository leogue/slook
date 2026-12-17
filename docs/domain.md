# Domaine Slook — identités, espaces et première publication

**Périmètre livré** : [slook-domain](../backend/crates/slook-domain/src/lib.rs) contient une politique de lecture humaine et la préparation d’un message texte. C’est du Rust pur, sans accès aux données. Le reste de cette page décrit les contrats à conserver dans les futurs cas d’usage. Aucune session, ligne SQL ou livraison réseau n’est créée par cette crate.

## Cas de référence

Une même personne travaille pour deux entreprises. Son compte global s’authentifie par passkey. Dans A, son identité locale est administratrice, membre de l’espace Produit mais pas de l’espace Finance. Dans B, elle est membre ordinaire. Elle peut lire le canal public de Produit sans le rejoindre, mais doit le rejoindre pour poster. Elle ne voit ni les canaux publics de Finance ni les canaux privés de Produit dont elle n’est pas membre. Le rôle obtenu dans A n’existe pas dans B.

Chaque organisation commence avec un espace par défaut. Le créer et y inscrire le propriétaire sont deux opérations à valider dans la même transaction d’amorçage. **Aucune adhésion implicite** à un espace ajouté ultérieurement. Un canal importé conserve un rattachement explicite à un espace cible ; l’espace source Slack ne devient pas une organisation par convention de nommage.

## Vocabulaire et limites

| Terme | Identité et responsabilité | Ce qu’il ne donne pas |
|---|---|---|
| `Account` | Identité humaine globale. Les sessions et passkeys s’y rattachent. | Aucun accès métier sans `Principal` actif. |
| `Organization` | Tenant et frontière de sécurité, de conservation et de facturation. | Aucun rôle universel entre organisations. |
| `Principal` | Acteur local à une organisation. Humain, agent ou service. | Un propriétaire de machine ne lui transmet pas ses droits. |
| `Workspace` | Espace de collaboration d’une seule organisation. | L’adhésion n’ouvre pas les canaux privés. |
| `Conversation` | Audience et cycle de publication : canal public, privé, échange direct ou direct de groupe. | Ni son nom ni son identifiant seul ne prouvent un droit. |
| `Thread` | Fil durable d’une conversation ; une racine et ses réponses partagent le même périmètre. | Pas d’audience différente du parent, pas de droit hérité de l’auteur. |
| `Message` | Contribution d’un acteur, distincte du fil et de ses révisions. | Une citation, réaction ou mention ne crée pas d’adhésion. |

## Contextes et écritures atomiques visées

Un contexte délimite qui décide d’une règle, pas une obligation de créer un microservice. Une organisation n’est **pas** un objet géant contenant tous ses messages.

| Contexte | Unité de modification | Règle à préserver |
|---|---|---|
| Identité | Compte, enregistrement de passkey, session | Une preuve d’identité ne s’importe pas. La perte d’un appareil ne se résout pas par un mot de passe. |
| Accès | Identité locale et relations d’adhésion | Retrait d’accès et incrément de `access_epoch` ensemble. Un refus est prioritaire sur les rôles. |
| Messagerie | Conversation pour l’ordre ; message pour les révisions | Publication : fil éventuel, message, première révision, position, reçu et outbox dans une transaction. Ne pas charger l’historique pour valider un envoi. |
| Missions | Délégation, exécution et étapes | Un agent doit conserver sa propre identité. Recontrôler délégation et sources à chaque étape. |
| Connaissance | Décision validée et citations versionnées | Le texte dérivé ne survit pas comme contenu lisible à la révocation d’une source. |
| Migration | Lot préparé et correspondances externes | Aucun envoi en direct, activation de compte ou notification via la conversion d’historique. |
| Recherche et livraison | Projections reconstructibles | Jamais sources d’autorité ; revalider au retour d’un résultat ou d’un changement. |

## Contrat Rust actuel

- [Identifiants](../backend/crates/slook-domain/src/ids.rs) : types distincts validant version et variante UUIDv7. `PrincipalKey` et `WorkspaceKey` incluent l’organisation ; `ConversationKey` contient l’espace ; `ThreadKey` contient la conversation. Le stockage pourra exploiter des clés plus courtes tant qu’il prouve ces mêmes relations. Un UUID n’est pas une capacité.
- [Accès](../backend/crates/slook-domain/src/access.rs) : `HumanAccess` est une projection des faits nécessaires à **une seule opération**. Seul `PrincipalState::Human` représente un humain actif lié au bon compte. Un profil historique, en attente ou suspendu ne peut pas se connecter par ce chemin. Un agent ou service n’est jamais traité comme son responsable. Absence ou révocation d’une adhésion : `None`.
- [Publication](../backend/crates/slook-domain/src/messaging.rs) : `post_text` contrôle d’abord l’accès. `Start` alloue logiquement un nouveau fil avec un ID fourni par l’application ; `Reply` exige la clé du fil chargé en base. Le texte doit être non blanc et sans NUL ; les espaces de mise en forme sont conservés. L’auteur vient exclusivement de l’identité locale vérifiée. Le résultat `NewPost` est une intention validée à persister, pas un événement déjà publié.

### Matrice exécutable

Prérequis communs : organisation active, compte authentifié lié à l’acteur humain actif du tenant choisi, adhésion actuelle au bon espace. Sans ces trois conditions : refus, y compris pour un propriétaire.

| Conversation | Membre de la conversation ? | Lire | Poster ou répondre |
|---|---|---|---|
| En préparation | indifférent | non | non |
| Canal public publié | non | oui | non |
| Canal privé ou direct publié | non | non | non |
| Publiée, mode `participants` | oui | oui | oui |
| Canal publié, mode `managers` | oui | oui | propriétaire, gestionnaire ou membre d’un groupe autorisé à publier dans ce canal |
| Archivée | selon le type | comme avant archivage | non |

Un retrait du canal public seul n’interdit donc pas de relire son historique. Pour cela, retirer l’adhésion à l’espace ou modifier l’audience. Le retrait de l’espace désactive dans la même transaction ses adhésions aux conversations : une réintégration ultérieure ne doit pas réactiver les anciens accès privés. Un invité est soumis à une restriction supplémentaire : même sur un canal public, il doit être participant. Cette limite est imposée par la RLS et les commandes de gestion. Pas de canal partagé entre espaces. Les participants aux échanges directs sont fixes ; changer le groupe exige une nouvelle conversation.

## Passage futur à l’application et au stockage

1. L’adaptateur d’identité valide la session. À partir du compte et de l’organisation demandée, résoudre une appartenance active, sans accepter du client `principal_id`, rôle, statut ou liste d’adhésions.
2. Dans la transaction, établir le contexte RLS local, charger les relations actuelles depuis la base primaire et revalider l’état du tenant. Sérialiser les mutations concurrentes des droits nécessaires à l’écriture. Une clé de contexte absente doit empêcher toute opération métier.
3. Pour une réponse, résoudre le fil existant dans ce périmètre, pas une clé reconstruite à partir de la requête. Appliquer la politique du domaine. Une cible absente et une cible inaccessible sont indistinguables pour le client.
4. Écrire uniquement dans la transaction qui a validé ces faits. Garantir unicité, idempotence et ordre de commit comme décrit dans [l’architecture](architecture.md). Recharger et revalider après conflit ; ne jamais conserver `HumanAccess` en session ou en cache.

**Limite de confiance** : les projections sont constructibles par le code Rust appelant. La crate ne vérifie ni la provenance ni la fraîcheur des données. Ses [tests](../backend/crates/slook-domain/tests/domain.rs) simulent des faits modifiés ; ils ne prouvent pas la sécurité de PostgreSQL, de la concurrence ou de WebAuthn. Les futurs tests d’intégration devront couvrir le changement de tenant sur une même connexion, la révocation concurrente, l’isolation des workers et les transactions annulées.
