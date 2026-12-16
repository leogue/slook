# Passkeys — contrat de vérification avant toute API

## Frontière

Le compte WebAuthn est global à l’installation, jamais créé à partir d’un profil Slack. Une preuve WebAuthn authentifie un compte ; elle ne donne aucun droit sur une organisation. Les règles d’accès et la [RLS](postgres.md) restent nécessaires après authentification. Aucun mot de passe, OTP ou lien d’invitation ne peut ouvrir une session.

Le vérificateur en mémoire est complété par un [adaptateur PostgreSQL](sessions.md) pour les clés et sessions. La description suivante concerne uniquement la couche WebAuthn. Elle ne sert pas de route HTTP, ne stocke pas de clé privée et ne délivre pas de cookie. Elle suppose une application de confiance qui :

1. sélectionne une origine HTTPS canonique en configuration au démarrage, indépendamment de `Host` ou `Forwarded` ; le RP ID est exactement son nom DNS, sans port ni origine sœur ;
2. conserve une seule instance de `BrowserFlow` par pré-session serveur, inaccessible au client, sous accès exclusif ; borne le nombre de pré-sessions, limite les tentatives et détruit les états abandonnés ;
3. autorise l’enrôlement pour un compte précis après amorçage contrôlé ou réauthentification récente ; charge son identifiant opaque et ses clés existantes depuis des données fiables ;
4. sélectionne la clé active à partir du `rawId` non fiable de la réponse, dans le bon RP, sans révéler si le compte existe. Le vérificateur contrôle ensuite la correspondance avec le handle et la preuve cryptographique.

## Deux cérémonies

- **Enregistrement** : handle UUIDv4 aléatoire et stable, distinct de l’UUIDv7 du compte. Aucun e-mail ou identifiant métier dans le handle. Demander une clé découvrable et la vérification utilisateur, exclure les clés déjà associées. Une réponse valide produit une clé publique candidate, **pas** une connexion. `credProps.rk` est une indication client non signée : un refus explicite est rejeté ; en son absence seule une connexion découvrable prouve l’utilisabilité de la clé.
- **Connexion sans identifiant** : aucun e-mail et aucune liste de clés autorisées au départ. Exiger une assertion avec handle et vérification utilisateur. L’identité de sortie vient de la clé enregistrée vérifiée, jamais d’un champ d’identité proposé par le navigateur. Mettre à jour les métadonnées via la bibliothèque WebAuthn.

Les deux utilisent des challenges indépendants générés par la bibliothèque. Une nouvelle cérémonie remplace la précédente dans la même pré-session. Toute tentative de finalisation consomme l’état **avant** validation, même si le type est incorrect ou la preuve invalide. Délai serveur de 120 secondes sur horloge monotone. Une pré-session perdue au redémarrage impose de recommencer. Pas de sérialisation des états serveur en JSON, cookie ou jeton client.

## Menaces et conditions de mise en service

| Risque | Contrôle de cette tranche | Encore nécessaire avant exposition |
|---|---|---|
| Rejeu ou mélange entre navigateurs | État non clonable, consommation exclusive, vérification du challenge | Liaison à un cookie de pré-session protégé, suppression atomique entre instances, contrôle CSRF et origine HTTP |
| Détournement du compte lors de l’ajout d’une clé | Identité fixée au départ, exclusion des clés fournies | Approbation de l’identité initiale, attestation récente pour ajout, unicité transactionnelle `(rp_id, credential_id)` et du handle |
| Clé révoquée pendant la vérification | Refus si aucune clé active n’est fournie | Relire et verrouiller état et version du compte et de la clé avant mise à jour et création de session ; refuser sur conflit |
| Énumération ou fuite | Demande de connexion indépendante du compte, refus uniforme du vérificateur | Bornes de taille avant désérialisation, quotas, messages et traces expurgés, contrôle des logs des dépendances |
| Perte d’appareil | Pas de contournement du protocole | Seconde clé, gestion de la dernière clé et procédure de récupération contrôlée |

Références : [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/), [webauthn-rs](https://docs.rs/webauthn-rs/), [authentificateur de test passkey-rs](https://github.com/1Password/passkey-rs). Le prototype utilise le flux découvrable `conditional-ui` : tester la compatibilité des navigateurs et clés matérielles avant de figer le choix. Ni la vérification locale simulée ni l’attestation de modèle d’appareil ne sont une preuve de sécurité post-quantique.
