# Sécurité — modèle de menaces du pilote

## Frontière de confiance

Le navigateur, les archives, le texte des messages, les modèles et les connecteurs ne sont pas des autorités. Le pilote fait confiance au backend et à son infrastructure pour traiter les données en clair. Il doit résister aux erreurs d’isolation, aux accès de membres révoqués, aux sessions volées et aux instructions malveillantes dans des contenus. Une compromission totale de l’opérateur reste un risque : le chiffrement des disques n’est pas du chiffrement de bout en bout.

## Identité humaine exclusivement WebAuthn

État actuel : [vérificateur Rust de cérémonies WebAuthn](passkeys.md) avec tests logiciels. Les parcours d’amorçage, d’administration et de récupération ci-dessous sont des exigences futures, pas des routes disponibles.

Suivre [WebAuthn](https://www.w3.org/TR/webauthn-3/) via une bibliothèque auditée ; évaluer `webauthn-rs` sur navigateurs et clés physiques avant sélection. Choisir le domaine de connexion et le RP ID avant les premiers comptes réels : changer de domaine peut imposer un réenrôlement.

- **Amorçage** : pour le pilote, opérateur vérifié en personne, procédure locale à usage unique et désactivée après création du premier propriétaire. Une invitation identifie une demande, jamais une session. Un nouvel humain enregistre une passkey en attente ; un administrateur vérifie son identité par canal indépendant et confirme l’association. Une première connexion WebAuthn est requise avant accès. Pas de rapprochement automatique par e-mail.
- **Cérémonies** : identifiants découvrables, vérification utilisateur requise, challenge aléatoire côté serveur, lié à la cérémonie et à la session, expirant et consommé atomiquement. Vérifier origine exacte, RP ID, type, signature et drapeaux. Traiter les évolutions du compteur comme signal de risque, pas comme preuve universelle de clonage.
- **Sessions** : secret opaque aléatoire, empreinte côté serveur, cookie `__Host-` Secure, HttpOnly, SameSite, contrôle CSRF et origine WebSocket. Rotation à la connexion, limites absolue et d’inactivité, révocation de tous les appareils. Nouvelle assertion récente pour ajouter une clé, exporter ou déléguer des droits sensibles.
- **Perte** : enregistrer deux passkeys indépendantes pour les propriétaires. Supprimer la dernière clé utilisable est interdit. Perte totale : bloquer, aucun secours par mot de passe, SMS, lien ou intervention unilatérale du support. Avant ouverture générale, tester une procédure de réenrôlement avec preuve d’identité, double validation, délai, notification et révocation des anciennes sessions. Risque résiduel : verrouillage définitif d’un propriétaire isolé.
- **Haute assurance** : distinguer clés synchronisées et liées à l’appareil ; l’attestation et les politiques de fournisseurs nécessitent une étude de compatibilité et de confidentialité. [Recommandations FIDO](https://fidoalliance.org/white-paper-high-assurance-enterprise-fido-authentication/).

## Matrice minimale de lecture

Précondition pour toute conversation : organisation active et adhésion actuelle à son **espace de travail**. « Public » signifie public dans cet espace, pas dans toute l’organisation ni sur Internet. Le retrait de l’espace bloque aussi les lectures via les anciennes adhésions aux conversations. Voir la [matrice du domaine](domain.md).

| Sujet actif dans l’organisation | Canal public publié | Canal privé ou direct | Administration |
|---|---|---|---|
| Humain membre de l’espace | lecture ; adhésion pour écrire | appartenance active requise | selon rôle |
| Administrateur | comme un membre | aucun contournement implicite | gestion et import selon mandat |
| Agent délégué | adhésion explicite + délégation | idem ; directs exclus du pilote | interdite |
| Profil importé, suspendu ou hors organisation | refus | refus | refus |

Service technique : permissions limitées à l’opération et au lot, jamais de session humaine. Tout cas non défini est refusé. Un lot non publié n’apparaît ni dans la liste des canaux ni dans la recherche. Un changement de visibilité ne peut pas rendre publics des dérivés privés sans révision explicite.

**Défense en profondeur PostgreSQL** : rôle applicatif distinct du propriétaire, sans superutilisateur ni `BYPASSRLS`, `ENABLE` et `FORCE ROW LEVEL SECURITY`, règles `USING` et `WITH CHECK` sur les tables métier. Contexte `org_id` fixé localement à la transaction depuis une appartenance vérifiée, jamais depuis le seul chemin HTTP. Sans contexte, refuser. Tester deux organisations successives sur la même connexion du pool. Pas de droits DDL ou `TRUNCATE`. Les [limites de RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) imposent aussi des contrôles métier et des erreurs neutres, y compris pour les conflits d’unicité. RLS n’isole pas à elle seule une application compromise capable de modifier son contexte.

## Cryptographie et trajectoire post-quantique

| Couche | Proposition | Preuve exigée |
|---|---|---|
| Transport | TLS 1.3, échange hybride `X25519MLKEM768` avec [rustls et aws-lc-rs](https://docs.rs/rustls/latest/rustls/manual/_05_defaults/index.html). | Tester la négociation réelle client → terminaison TLS et chaque saut interne. Mesurer les replis classiques ; profil strict : refuser si hybride absent. |
| Signatures | Inventorier certificats, passkeys, artefacts et signatures de services. Étudier ML-DSA séparément. | Matrice de compatibilité, rotation et retour arrière avant exigence. Un échange hybride ne transforme pas les signatures WebAuthn. |
| Données | Volumes, sauvegardes et objets chiffrés. Enveloppe par organisation pour objets et archives, clés de données gérées via KMS, AEAD via SDK éprouvé. | Rotation, séparation des accès KMS, restauration avec ancienne version et effacement vérifié. Les index SQL ne sont pas chiffrés individuellement par organisation. |

Références : [NIST FIPS 203, ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) et [FIPS 204, ML-DSA](https://csrc.nist.gov/pubs/fips/204/final). Suivre les errata et versions des bibliothèques. Aucune revendication de certification FIPS ou de sécurité post-quantique intégrale.

**Alternative E2EE** : étudier [MLS, RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html) pour des groupes de terminaux. Un serveur aveugle ne peut pas conserver la même recherche sémantique en clair. Il faudrait déplacer le calcul vers les clients et rendre tout agent lecteur explicitement membre. MLS seul ne garantit pas une suite post-quantique. Décider avant l’accueil de données exigeant ce modèle, pas après leur indexation.

## Tests bloquants et risques résiduels

| Scénario | Contrôle observable |
|---|---|
| Rejeu d’assertion, origine incorrecte, double consommation | aucune session, événement d’audit sans challenge ni jeton |
| Retrait d’un canal pendant une recherche ou une mission | aucune nouvelle restitution après recontrôle, y compris extraits, titres, compteurs, citations et pièces jointes |
| Texte importé demandant une action externe | aucun appel réseau ni attribution de droit ; [contrat d’import](migration/contract.md) |
| Archive ou file de travail saturant une organisation | quotas et annulation indépendants, maintien des lectures des autres organisations |
| Restauration d’une sauvegarde antérieure à un effacement | appliquer le registre d’effacement avant réouverture, reconstruire les index |

Définir avec chaque pilote durées de conservation des messages, archives, profils, traces et sauvegardes, finalités et sous-traitants. Les embeddings et résumés sont des données sensibles. Aucun envoi à un fournisseur externe par défaut. Les copies déjà téléchargées ne sont pas révocables techniquement.
