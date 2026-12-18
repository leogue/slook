// Generated from backend/openapi.json by `pnpm generate`. Do not edit.
export interface paths {
    "/": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Identité du service */
        get: operations["service"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/healthz": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Vitalité du processus */
        get: operations["health"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/login/finish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Terminer la connexion et poser le cookie de session */
        post: operations["finishLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/login/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Commencer une connexion */
        post: operations["startLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Fermer la session courante */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/logout-all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Fermer toutes les sessions du compte */
        post: operations["logoutAll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/register/finish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Terminer l’enregistrement, sans connexion automatique */
        post: operations["finishRegistration"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/auth/register/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Commencer l’enregistrement d’une passkey
         * @description Avec `enrollment` pour une première clé, sinon session récente exigée.
         */
        post: operations["startRegistration"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Compte courant */
        get: operations["me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/passkeys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Clés actives */
        get: operations["listPasskeys"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/passkeys/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Retirer une clé, sauf la dernière */
        delete: operations["revokePasskey"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/security-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 50 derniers événements de sécurité */
        get: operations["listSecurityEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Sessions actives */
        get: operations["listSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Révoquer une autre session */
        delete: operations["revokeSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/me/workspaces": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Espaces du compte, toutes organisations confondues */
        get: operations["listMyWorkspaces"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Espaces accessibles */
        get: operations["listWorkspaces"];
        put?: never;
        /** Créer un espace */
        post: operations["createWorkspace"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Espace courant */
        get: operations["getWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Conversations visibles */
        get: operations["listChannels"];
        put?: never;
        /** Créer un canal */
        post: operations["createChannel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Fiche d’une conversation */
        get: operations["getChannel"];
        put?: never;
        post?: never;
        /** Supprimer un canal archivé */
        delete: operations["deleteChannel"];
        options?: never;
        head?: never;
        /** Administrer un canal, une action à la fois */
        patch: operations["updateChannel"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Changements à rattraper */
        get: operations["listChanges"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Brouillon privé */
        get: operations["getDraft"];
        /** Enregistrer un brouillon */
        put: operations["saveDraft"];
        post?: never;
        /** Effacer un brouillon */
        delete: operations["deleteDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/evidence-agent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Créer l’agent de recherche de sources */
        post: operations["enableEvidenceAgent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Page d’export JSONL */
        post: operations["exportChannel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/group-permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Délégations du canal */
        get: operations["listGroupPermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/group-permissions/{group}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Déléguer à un groupe */
        put: operations["setGroupPermission"];
        post?: never;
        /** Retirer une délégation */
        delete: operations["removeGroupPermission"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Rejoindre un canal public */
        post: operations["joinChannel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/leave": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Quitter un canal */
        post: operations["leaveChannel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** WebSocket d’un seul canal */
        get: operations["connectChannel"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Participants */
        get: operations["listParticipants"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/members/{principal}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Ajouter un participant */
        put: operations["addParticipant"];
        post?: never;
        /** Retirer un participant */
        delete: operations["removeParticipant"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Historique */
        get: operations["listMessages"];
        put?: never;
        /** Publier */
        post: operations["sendMessage"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Message courant */
        get: operations["getMessage"];
        put?: never;
        post?: never;
        /** Supprimer son message */
        delete: operations["deleteMessage"];
        options?: never;
        head?: never;
        /** Corriger son message */
        patch: operations["editMessage"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/attachment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Joindre un document texte */
        put: operations["attachDocument"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/attachment/{document}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Télécharger un document */
        get: operations["downloadDocument"];
        put?: never;
        post?: never;
        /** Retirer un document */
        delete: operations["detachDocument"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/edits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Versions remplacées de son message */
        get: operations["listEdits"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Ajouter un fichier
         * @description Le serveur déduit `media_type` des premiers octets (PDF, PNG, JPEG, GIF, WebP, ZIP, texte UTF-8, sinon `application/octet-stream`). Un message garde jusqu’à 10 fichiers : chaque dépôt d’un contenu différent en ajoute un, le même contenu renvoie le même `id`. Au-delà de 10, `422`. Jusqu’à 8 Mio en un seul envoi ; au-delà, jusqu’à 1 Gio, utiliser `startUpload`.
         */
        put: operations["uploadFile"];
        /**
         * Commencer l’envoi d’un gros fichier
         * @description Pour un fichier de plus de 8 Mio, jusqu’à 1 Gio. Réserve sa place sur le message (10 fichiers au plus) et ouvre un envoi en parties. Envoyer ensuite chaque partie avec `uploadPart`, puis `completeUpload`. Un envoi sans nouvelle partie pendant 30 minutes est abandonné ; `deleteFile` l’annule.
         */
        post: operations["startUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Télécharger un fichier */
        get: operations["downloadFile"];
        put?: never;
        post?: never;
        /**
         * Retirer un fichier
         * @description Annule aussi un envoi en parties non terminé.
         */
        delete: operations["deleteFile"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Terminer l’envoi d’un gros fichier
         * @description Assemble les parties, relit le fichier entier pour calculer SHA-256 et lire son type dans les premiers octets, puis le publie. `422` s’il manque une partie ou si une taille diffère. Si le message porte déjà ce contenu, renvoie l’`id` du fichier existant et retire la copie. Peut être renvoyé après un échec.
         */
        post: operations["completeUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}/parts/{part}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Envoyer une partie
         * @description Partie `part`, à partir de 1, de exactement `part_bytes` octets, sauf la dernière qui reçoit le reste. Une partie peut être renvoyée : la dernière copie compte. Chaque partie prolonge l’envoi de 30 minutes.
         */
        put: operations["uploadPart"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Aperçu d’une page d’un PDF
         * @description Sans `page` : PNG de la première page, au plus 800 pixels de côté, rendu une fois par le service PDFium isolé puis conservé. Avec `page` (à partir de 0) : la page demandée pour la visionneuse, au plus 1 600 pixels de côté, rendue à chaque demande et non conservée ; l’en-tête `X-Page-Count` donne le nombre de pages. `404` pour un fichier qui n’est pas un PDF, une page au-delà de la fin, ou si le rendu est désactivé ou refusé : afficher le fichier sans aperçu.
         */
        get: operations["previewFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/file/{file}/similar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Messages proches d’une image indexée */
        get: operations["listSimilar"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/index": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Indexer un texte, une image ou un PDF */
        put: operations["indexMessage"];
        post?: never;
        /** Retirer les projections */
        delete: operations["unindexMessage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/moderation": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Supprimer le message d’un participant */
        delete: operations["moderateMessage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/pin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Épingler */
        put: operations["pinMessage"];
        post?: never;
        /** Désépingler */
        delete: operations["unpinMessage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/reactions/{emoji}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Auteurs d’une réaction */
        get: operations["listReactors"];
        /** Réagir */
        put: operations["addReaction"];
        post?: never;
        /** Retirer sa réaction */
        delete: operations["removeReaction"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/messages/{message}/save": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Enregistrer pour soi */
        put: operations["saveMessage"];
        post?: never;
        /** Retirer des enregistrements */
        delete: operations["unsaveMessage"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/missions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Préparer une mission privée */
        post: operations["createMission"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/missions/{mission}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Consulter une mission */
        get: operations["getMission"];
        put?: never;
        /** Exécuter une mission */
        post: operations["runMission"];
        /** Annuler une mission */
        delete: operations["cancelMission"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/pins": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Messages épinglés */
        get: operations["listPins"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Favori, section et alertes personnels */
        patch: operations["updateChannelPreferences"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/read-state": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Curseur de lecture et sourdine */
        patch: operations["updateReadState"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/threads/{thread}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Résumé d’un fil */
        get: operations["getThread"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/channels/{channel}/threads/{thread}/follow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Suivre un fil */
        put: operations["followThread"];
        post?: never;
        /** Ne plus suivre un fil */
        delete: operations["unfollowThread"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/directs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Ouvrir une discussion directe */
        post: operations["openDirect"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/following": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Fils suivis */
        get: operations["listFollowedThreads"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/groups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Groupes de l’espace */
        get: operations["listGroups"];
        put?: never;
        /** Créer un groupe */
        post: operations["createGroup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/groups/{group}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Supprimer un groupe */
        delete: operations["deleteGroup"];
        options?: never;
        head?: never;
        /** Renommer un groupe */
        patch: operations["renameGroup"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/groups/{group}/members/{principal}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Ajouter une personne */
        put: operations["addGroupMember"];
        post?: never;
        /** Retirer une personne */
        delete: operations["removeGroupMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/imports/slack": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Préparer une archive Slack */
        post: operations["stageSlackImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/imports/slack/{batch}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Bilan d’un lot */
        get: operations["getSlackImport"];
        put?: never;
        post?: never;
        /** Abandonner un lot */
        delete: operations["discardSlackImport"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/imports/slack/{batch}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Publier un lot confirmé */
        post: operations["publishSlackImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/inbox": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Notifications non lues */
        get: operations["listNotifications"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Invitations ouvertes */
        get: operations["listInvitations"];
        put?: never;
        /** Inviter une personne sans compte */
        post: operations["invite"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/invitations/{principal}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Annuler une invitation */
        delete: operations["cancelInvitation"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** WebSocket de l’espace */
        get: operations["connectWorkspace"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Membres visibles */
        get: operations["listMembers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/members/{principal}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Donner accès à cet espace */
        put: operations["shareWorkspace"];
        post?: never;
        /** Révoquer un membre de l’espace */
        delete: operations["revokeMember"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/members/{principal}/access": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Changer le rôle, suspendre ou réactiver */
        patch: operations["changeAccess"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/members/{principal}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Activer une personne vérifiée */
        post: operations["approveMember"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/members/{principal}/avatar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Avatar RGBA 64 × 64 */
        get: operations["getAvatar"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/preferences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Préférences de notification */
        get: operations["getPreferences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Modifier des préférences */
        patch: operations["updatePreferences"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/presence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Personnes connectées visibles */
        get: operations["listPresence"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Modifier son profil */
        patch: operations["updateProfile"];
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/profile/avatar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Remplacer son avatar */
        put: operations["uploadAvatar"];
        post?: never;
        /** Retirer son avatar */
        delete: operations["deleteAvatar"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/saved": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Messages enregistrés */
        get: operations["listSaved"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Chercher dans les messages accessibles */
        post: operations["search"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/suspended": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Personnes suspendues */
        get: operations["listSuspended"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Positions courantes et changements personnels */
        get: operations["sync"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/organizations/{org}/workspaces/{workspace}/team-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Journal administratif */
        get: operations["listTeamEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AccountWorkspace: {
            /** Format: uuid */
            id: string;
            name: string;
            /** Format: uuid */
            org_id: string;
            org_name: string;
        };
        /** @description À convertir avec `PublicKeyCredential.parse…OptionsFromJSON()`. */
        CeremonyOptions: {
            publicKey: {
                [key: string]: unknown;
            };
        } & {
            [key: string]: unknown;
        };
        Change: {
            attachment: components["schemas"]["StoredFile"] | null;
            /** Format: uuid */
            author_id: string;
            /** Format: date-time */
            created_at: string;
            /** Format: int64 */
            current_version: number;
            /** @description Premier élément de `files`, conservé pour les clients antérieurs. */
            file: components["schemas"]["StoredFile"] | null;
            /** @description Fichiers prêts du message, dans l’ordre de dépôt (10 au plus). */
            files: components["schemas"]["StoredFile"][];
            /** @enum {string} */
            kind: "created" | "edited" | "deleted" | "reactions" | "attachment" | "pin";
            mention_channel: boolean;
            mentions: string[];
            /** Format: uuid */
            message_id: string;
            pinned: boolean;
            /** @description Réactions de la personne connectée. */
            reacted: string[];
            /** @description Nombre de personnes par symbole. */
            reactions: {
                [key: string]: number;
            };
            reference: components["schemas"]["Reference"] | null;
            saved: boolean;
            /** Format: int64 */
            seq: number;
            text: string | null;
            thread: components["schemas"]["ThreadSummary"] | null;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        Channel: {
            /** @enum {string|null} */
            alerts: "relevant" | "all" | null;
            archived: boolean;
            can_moderate: boolean;
            can_post: boolean;
            description: string;
            direct_members: string[] | null;
            favorite: boolean | null;
            /** Format: uuid */
            id: string;
            joined: boolean;
            /** @enum {string} */
            kind: "public_channel" | "private_channel" | "direct" | "group_direct";
            /** Format: int64 */
            last_seq: number;
            muted: boolean | null;
            /** @enum {string} */
            posting: "participants" | "managers";
            /** Format: int64 */
            read_seq: number | null;
            /**
             * @description `null` hors participation ou pour un direct.
             * @enum {string|null}
             */
            role: "owner" | "manager" | "participant" | null;
            section: string | null;
            /** Format: int64 */
            settings_version: number;
            title: string;
            topic: string;
            /** Format: int64 */
            unread: number | null;
        };
        ChannelHead: {
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            last_seq: number;
            /** Format: int64 */
            settings_version: number;
        };
        ChannelLiveEvent: {
            /** Format: int64 */
            seq: number;
        };
        ChannelSettings: {
            /** @constant */
            action: "edit";
            description?: string;
            title?: string;
            topic?: string;
        } | {
            /** @constant */
            action: "posting";
            /** @enum {string} */
            posting: "participants" | "managers";
        } | {
            /** @enum {string} */
            action: "archive" | "restore" | "make_private";
        } | {
            /** @constant */
            action: "publish_history";
            /** Format: int64 */
            confirm_seq: number;
        } | {
            /** @enum {string} */
            action: "promote" | "demote" | "transfer";
            /** Format: uuid */
            principal_id: string;
        };
        /** @description Résultat de `PublicKeyCredential.toJSON()`. */
        Credential: {
            [key: string]: unknown;
        };
        Draft: {
            /** Format: uuid */
            revision: string;
            text: string;
            /** Format: date-time */
            updated_at: string;
        };
        Edit: {
            /** Format: date-time */
            replaced_at: string;
            text: string;
            /** Format: int64 */
            version: number;
        };
        FollowedThread: {
            /** Format: uuid */
            author_id: string;
            /** Format: uuid */
            channel_id: string;
            /** Format: uuid */
            message_id: string;
            text: string;
            /** Format: uuid */
            thread_id: string;
        };
        Group: {
            handle: string;
            /** Format: uuid */
            id: string;
            members: string[];
        };
        GroupPermission: {
            /** Format: uuid */
            group_id: string;
            moderate: boolean;
            publish: boolean;
        };
        Id: {
            /** Format: uuid */
            id: string;
        };
        Invitation: {
            /** Format: date-time */
            created_at: string;
            display_name: string;
            guest: boolean;
            /** Format: uuid */
            principal_id: string;
            /** @enum {string} */
            state: "pending" | "expired" | "enrolled" | "awaiting_approval";
        };
        /** @description Message JSON du client sur le WebSocket de l’espace. */
        LiveCommand: {
            /** @enum {string} */
            state: "active" | "away";
            /** @constant */
            type: "activity";
        } | {
            active: boolean;
            /** Format: uuid */
            channel_id: string;
            /** Format: uuid */
            thread_id?: string | null;
            /** @constant */
            type: "typing";
        };
        /** @description Message JSON du serveur sur le WebSocket de l’espace. */
        LiveEvent: {
            /** Format: int64 */
            cursor: number;
            /** Format: uuid */
            principal_id: string;
            /** @constant */
            type: "ready";
        } | {
            /** Format: uuid */
            channel_id: string;
            /** Format: int64 */
            last_seq: number;
            /** Format: int64 */
            settings_version: number;
            /** @constant */
            type: "channel";
        } | {
            /** Format: uuid */
            channel_id: string;
            /** @constant */
            type: "channel_removed";
        } | {
            /** Format: uuid */
            channel_id: string | null;
            /** @enum {string} */
            kind: "channel" | "inbox" | "draft" | "saved" | "following" | "preferences";
            /** @description Présent pour `inbox` uniquement. */
            silent?: boolean;
            /** @constant */
            type: "personal";
        } | {
            /** Format: int64 */
            revision: number;
            /** @constant */
            type: "directory";
        } | {
            /** Format: uuid */
            principal_id: string;
            /** @enum {string} */
            state: "active" | "away" | "offline";
            /** @constant */
            type: "presence";
        } | {
            active: boolean;
            /** Format: uuid */
            channel_id: string;
            /** Format: uuid */
            principal_id: string;
            /** Format: uuid */
            thread_id: string | null;
            /** @constant */
            type: "typing";
        };
        MarkedMessage: {
            /** Format: uuid */
            author_id: string;
            /** Format: uuid */
            channel_id: string;
            /** Format: uuid */
            id: string;
            text: string;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        Member: {
            display_name: string;
            email: string;
            family_name: string;
            given_name: string;
            guest: boolean;
            has_avatar: boolean;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            role: "owner" | "admin" | "member";
            self: boolean;
            status: string;
            title: string;
        };
        Message: {
            attachment: components["schemas"]["StoredFile"] | null;
            /** Format: uuid */
            author_id: string;
            /** Format: date-time */
            created_at: string;
            /** @description Premier élément de `files`, conservé pour les clients antérieurs. */
            file: components["schemas"]["StoredFile"] | null;
            /** @description Fichiers prêts du message, dans l’ordre de dépôt (10 au plus). */
            files: components["schemas"]["StoredFile"][];
            /** Format: uuid */
            id: string;
            mention_channel: boolean;
            mentions: string[];
            pinned: boolean;
            /** @description Réactions de la personne connectée. */
            reacted: string[];
            /** @description Nombre de personnes par symbole. */
            reactions: {
                [key: string]: number;
            };
            reference: components["schemas"]["Reference"] | null;
            saved: boolean;
            /** Format: int64 */
            seq: number;
            /** @description `null` après suppression. */
            text: string | null;
            thread: components["schemas"]["ThreadSummary"] | null;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        MessageDetail: {
            attachment: components["schemas"]["StoredFile"] | null;
            /** Format: uuid */
            author_id: string;
            /** Format: uuid */
            channel_id: string;
            /** Format: date-time */
            created_at: string;
            /** @description Premier élément de `files`, conservé pour les clients antérieurs. */
            file: components["schemas"]["StoredFile"] | null;
            /** @description Fichiers prêts du message, dans l’ordre de dépôt (10 au plus). */
            files: components["schemas"]["StoredFile"][];
            /** Format: uuid */
            id: string;
            mention_channel: boolean;
            mentions: string[];
            pinned: boolean;
            /** @description Réactions de la personne connectée. */
            reacted: string[];
            /** @description Nombre de personnes par symbole. */
            reactions: {
                [key: string]: number;
            };
            reference: components["schemas"]["Reference"] | null;
            saved: boolean;
            /** Format: int64 */
            seq: number;
            text: string;
            thread: components["schemas"]["ThreadSummary"] | null;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        Mission: {
            sources?: {
                /** Format: uuid */
                message_id: string;
                text: string;
                /** Format: int64 */
                version: number;
            }[];
            /** @enum {string} */
            state: "queued" | "completed" | "cancelled" | "expired" | "needs_review";
        };
        NewReference: {
            /** @enum {string} */
            kind: "quote" | "forward";
            /** Format: uuid */
            message_id: string;
            /** Format: int64 */
            version: number;
        };
        Notification: {
            /** Format: uuid */
            channel_id: string;
            /** Format: date-time */
            created_at: string;
            /** Format: uuid */
            message_id: string;
            /** @enum {string} */
            reason: "direct" | "reply" | "mention" | "thread" | "channel" | "message";
            /** Format: int64 */
            seq: number;
            /** Format: uuid */
            thread_id: string;
        };
        Participant: {
            creator: boolean;
            display_name: string;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "human" | "agent";
            manager: boolean;
            self: boolean;
        };
        PersonalChange: {
            /** Format: uuid */
            channel_id: string | null;
            /** @enum {string} */
            kind: "channel" | "inbox" | "draft" | "saved" | "following" | "preferences";
            /** Format: int64 */
            revision: number;
        };
        Preferences: {
            channel_mentions: boolean;
            do_not_disturb: boolean;
            quiet_hours: components["schemas"]["QuietHours"] | null;
            replies: boolean;
            show_presence: boolean;
            /** Format: date-time */
            snooze_until: string | null;
            threads: boolean;
        };
        Presence: {
            /** Format: uuid */
            principal_id: string;
            /** @enum {string} */
            state: "active" | "away";
        };
        /** @description Format unique des erreurs. Se fier à `code`, pas à `title`. */
        Problem: {
            /** @enum {string} */
            code: "invalid_request" | "unauthenticated" | "origin_denied" | "recent_authentication_required" | "not_found" | "method_not_allowed" | "request_timeout" | "conflict" | "cursor_expired" | "version_mismatch" | "payload_too_large" | "unsupported_media_type" | "invalid_content" | "upgrade_required" | "precondition_required" | "too_many_requests" | "unavailable" | "processing_timeout" | "internal_error";
            status: number;
            title: string;
        };
        QuietHours: {
            from: string;
            /** @description Nom IANA, par exemple `Europe/Paris`. */
            timezone: string;
            to: string;
        };
        Reactor: {
            /** Format: uuid */
            principal_id: string;
            self: boolean;
        };
        Reference: {
            /** Format: uuid */
            channel_id: string;
            /** @enum {string} */
            kind: "quote" | "forward";
            /** Format: uuid */
            message_id: string;
            /** Format: int64 */
            version: number;
        };
        SearchHit: {
            /** Format: uuid */
            author_id: string;
            /** Format: uuid */
            channel_id: string;
            /** Format: date-time */
            created_at: string;
            /** Format: uuid */
            file_id?: string;
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            page?: number;
            text: string;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        SecurityEvent: {
            /** @enum {string} */
            kind: "key_added" | "key_revoked" | "login" | "logout" | "logout_all" | "session_revoked";
            /** Format: date-time */
            occurred_at: string;
        };
        Session: {
            current: boolean;
            /** Format: date-time */
            expires_at: string;
            /** Format: uuid */
            id: string;
            /** Format: date-time */
            issued_at: string;
            /** Format: date-time */
            last_used_at: string;
            /** Format: uuid */
            passkey_id: string;
        };
        SimilarHit: {
            /** Format: uuid */
            author_id: string;
            /** Format: uuid */
            channel_id: string;
            /** Format: uuid */
            file_id: string | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            matched_on: "text" | "image";
            /** Format: int64 */
            page?: number;
            text: string;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            version: number;
        };
        SlackBatch: {
            /** Format: int64 */
            channels: number;
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            messages: number;
            sha256: string;
            /** Format: int64 */
            skipped_events: number;
            /** Format: int64 */
            users: number;
            /** Format: int64 */
            version: number;
        };
        SlackPublication: {
            /** Format: int64 */
            channels: number;
            /** Format: uuid */
            id: string;
            /** Format: int64 */
            messages: number;
            sha256: string;
            /** Format: int64 */
            skipped_events: number;
            /** @constant */
            state: "published";
            /** Format: int64 */
            users: number;
        };
        StoredFile: {
            /** Format: int64 */
            bytes: number;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            media_type: "application/pdf" | "image/png" | "image/jpeg" | "image/gif" | "image/webp" | "application/zip" | "text/plain" | "application/octet-stream";
            /** @description Nom donné au dépôt, vide s’il n’y en a pas. */
            name: string;
            sha256: string;
        };
        SuspendedMember: {
            display_name: string;
            guest: boolean;
            /** Format: uuid */
            principal_id: string;
        };
        SyncState: {
            changes: components["schemas"]["PersonalChange"][];
            channels: components["schemas"]["ChannelHead"][];
            /** Format: int64 */
            cursor: number;
            /** Format: int64 */
            directory_revision: number;
            do_not_disturb: boolean;
        };
        TeamEvent: {
            /** @enum {string} */
            action: "invite" | "cancel_invitation" | "approve" | "revoke" | "admin" | "member" | "suspend" | "reactivate" | "group_create" | "group_rename" | "group_add" | "group_remove" | "group_delete" | "group_grant" | "group_revoke";
            /** Format: uuid */
            actor_id: string;
            /** Format: int64 */
            id: number;
            /** Format: date-time */
            occurred_at: string;
            /** Format: uuid */
            target_id: string;
        };
        Thread: {
            following: boolean;
            /** Format: date-time */
            last_reply_at: string | null;
            /** Format: int64 */
            reply_count: number;
            root_deleted: boolean;
            /** Format: uuid */
            root_id: string;
            /** Format: uuid */
            thread_id: string;
            /** Format: int64 */
            unread_replies: number;
        };
        /** @description Présent sur le premier message d’un fil, réponses ou non. `null` sur une réponse. */
        ThreadSummary: {
            /** @description Trois derniers auteurs distincts au maximum. */
            author_ids: string[];
            /** Format: date-time */
            last_reply_at: string | null;
            /** Format: int64 */
            reply_count: number;
        };
        Upload: {
            /** Format: uuid */
            id: string;
            /**
             * Format: int32
             * @description Taille de chaque partie, sauf la dernière qui reçoit le reste.
             */
            part_bytes: number;
        };
        UploadStart: {
            /**
             * Format: int32
             * @description Taille exacte du fichier, annoncée avant ses parties.
             */
            bytes: number;
            /** @description Nom affiché du fichier, mêmes règles que pour `uploadFile`. */
            name?: string;
        };
        Version: {
            /** Format: int64 */
            version: number;
        };
        Workspace: {
            /** Format: uuid */
            id: string;
            name: string;
            /** Format: uuid */
            org_id: string;
        };
        WorkspaceName: {
            /** Format: uuid */
            id: string;
            name: string;
        };
    };
    responses: {
        /** @description Requête mal formée. */
        E400: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Session absente ou expirée. */
        E401: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description `origin_denied`, ou `recent_authentication_required` : refaire une connexion par passkey. */
        E403: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Ressource absente ou inaccessible, sans distinction. */
        E404: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Corps reçu trop lentement. */
        E408: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description État incompatible ou clé d’idempotence réutilisée. */
        E409: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Curseur inconnu : repartir sans `after`. */
        E410: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Version ou curseur périmé : relire avant de réessayer. */
        E412: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Corps trop volumineux. */
        E413: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Type de contenu refusé. */
        E415: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Contenu hors limites ou champ inconnu. */
        E422: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Mise à niveau WebSocket attendue. */
        E426: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description En-tête de précondition manquant. */
        E428: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Capacité temporairement atteinte. */
        E429: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Service indisponible. */
        E503: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description Calcul interrompu par son délai. */
        E504: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    service: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        api: string;
                        service: string;
                    };
                };
            };
        };
    };
    health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    finishLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Credential"];
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    startLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CeremonyOptions"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            503: components["responses"]["E503"];
        };
    };
    logoutAll: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            503: components["responses"]["E503"];
        };
    };
    finishRegistration: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Credential"];
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    startRegistration: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    enrollment?: string;
                    /** @description Nom affiché par l’authentificateur pour distinguer les passkeys. Jamais un identifiant de connexion. */
                    label?: string;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CeremonyOptions"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        account_id: string;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            503: components["responses"]["E503"];
        };
    };
    listPasskeys: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Id"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            503: components["responses"]["E503"];
        };
    };
    revokePasskey: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            503: components["responses"]["E503"];
        };
    };
    listSecurityEvents: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["SecurityEvent"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            503: components["responses"]["E503"];
        };
    };
    listSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Session"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            503: components["responses"]["E503"];
        };
    };
    revokeSession: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            503: components["responses"]["E503"];
        };
    };
    listMyWorkspaces: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["AccountWorkspace"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            503: components["responses"]["E503"];
        };
    };
    listWorkspaces: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["WorkspaceName"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            503: components["responses"]["E503"];
        };
    };
    createWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    /** Format: uuid */
                    source_id: string;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Workspace"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listChannels: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Channel"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    createChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    private: boolean;
                    title: string;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Channel"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    deleteChannel: {
        parameters: {
            query: {
                /** @description `last_seq` confirmé. */
                confirm_seq: number;
            };
            header: {
                /** @description `settings_version` attendue, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            412: components["responses"]["E412"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    updateChannel: {
        parameters: {
            query?: never;
            header: {
                /** @description `settings_version` attendue, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChannelSettings"];
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: int64 */
                        settings_version: number;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    listChanges: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre croissant. */
                after?: number;
            };
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Change"][];
                        /** Format: int64 */
                        next: number | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getDraft: {
        parameters: {
            query?: {
                /** @description Brouillon d’un fil. */
                thread_id?: string;
            };
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Draft"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    saveDraft: {
        parameters: {
            query?: {
                /** @description Brouillon d’un fil. */
                thread_id?: string;
            };
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    revision?: string | null;
                    text: string;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        revision: string;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    deleteDraft: {
        parameters: {
            query?: {
                /** @description Brouillon d’un fil. */
                thread_id?: string;
            };
            header: {
                /** @description `revision` attendue, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    enableEvidenceAgent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: uuid */
                        agent_id: string;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    exportChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: int64 */
                    after?: number;
                    /** Format: int64 */
                    snapshot?: number | null;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/x-ndjson": string;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listGroupPermissions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["GroupPermission"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    setGroupPermission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                group: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    moderate: boolean;
                    publish: boolean;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    removeGroupPermission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                group: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    joinChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    leaveChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    connectChannel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description WebSocket ouvert : `ChannelLiveEvent` reçus. */
            101: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            426: components["responses"]["E426"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    listParticipants: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Participant"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    addParticipant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    removeParticipant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listMessages: {
        parameters: {
            query?: {
                /** @description `seq` exclusif, ordre croissant. Défaut : 0. */
                after?: number;
                /** @description `seq` exclusif, du plus récent au plus ancien. Exclut `after`. Pour les derniers messages : `last_seq` + 1. */
                before?: number;
                /** @description Recherche lexicale. */
                q?: string;
                /** @description `true` : seulement les premiers messages des fils, sans les réponses. */
                roots?: boolean;
                /** @description Un seul fil. */
                thread_id?: string;
            };
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Message"][];
                        /** Format: int64 */
                        next: number | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    sendMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description UUID nouveau par intention d’envoi, identique pour un rejeu. */
                "Idempotency-Key": string;
            };
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    mention_channel?: boolean;
                    /** Format: uuid */
                    mention_group_id?: string | null;
                    mentions?: string[];
                    reference?: components["schemas"]["NewReference"] | null;
                    text: string;
                    /** Format: uuid */
                    thread_id?: string | null;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    getMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MessageDetail"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    deleteMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description Version du message, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Version"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    editMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description Version du message, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    text: string;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Version"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    attachDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "text/plain": Blob;
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    downloadDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                document: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": Blob;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    detachDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                document: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listEdits: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: number;
            };
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Edit"][];
                        /** Format: int64 */
                        next: number | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    uploadFile: {
        parameters: {
            query?: {
                /** @description Nom affiché du fichier : sans chemin, sans caractère de contrôle ni d’inversion de sens. Le type ne dépend jamais du nom. */
                name?: string;
            };
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": Blob;
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            408: components["responses"]["E408"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    startUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UploadStart"];
            };
        };
        responses: {
            /** @description Envoi ouvert. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Upload"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    downloadFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": Blob;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    deleteFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    completeUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fichier publié. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    uploadPart: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                part: number;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": Blob;
            };
        };
        responses: {
            /** @description Partie reçue. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            408: components["responses"]["E408"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    previewFile: {
        parameters: {
            query?: {
                page?: number;
            };
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    /** @description Nombre de pages, seulement avec `page`. */
                    "X-Page-Count"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "image/png": Blob;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    listSimilar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                file: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["SimilarHit"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    indexMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    file_id?: string | null;
                    /** Format: int64 */
                    version: number;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
            504: components["responses"]["E504"];
        };
    };
    unindexMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    moderateMessage: {
        parameters: {
            query?: never;
            header: {
                /** @description Version du message, entre guillemets. */
                "If-Match": string;
            };
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Version"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            412: components["responses"]["E412"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    pinMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    unpinMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listReactors: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre croissant. */
                after?: string;
            };
            header?: never;
            path: {
                channel: string;
                emoji: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Reactor"][];
                        /** Format: uuid */
                        next: string | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    addReaction: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                emoji: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    removeReaction: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                emoji: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    saveMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    unsaveMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                message: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    createMission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    agent_id: string;
                    objective: string;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getMission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                mission: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mission"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            503: components["responses"]["E503"];
        };
    };
    runMission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                mission: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mission"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            503: components["responses"]["E503"];
        };
    };
    cancelMission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                mission: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Mission"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            503: components["responses"]["E503"];
        };
    };
    listPins: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: string;
            };
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["MarkedMessage"][];
                        /** Format: uuid */
                        next: string | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    updateChannelPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    alerts?: "relevant" | "all";
                    favorite?: boolean;
                    section?: string;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    updateReadState: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    muted?: boolean;
                    /** Format: int64 */
                    read_seq?: number;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** Format: int64 */
                        read_seq: number;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getThread: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                thread: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Thread"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    followThread: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                thread: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    unfollowThread: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                channel: string;
                org: string;
                thread: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    openDirect: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    principals: string[];
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listFollowedThreads: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: string;
            };
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["FollowedThread"][];
                        /** Format: uuid */
                        next: string | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listGroups: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Group"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    createGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    handle: string;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Id"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    deleteGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                group: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    renameGroup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                group: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    handle: string;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    addGroupMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                group: string;
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    removeGroupMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                group: string;
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    stageSlackImport: {
        parameters: {
            query?: never;
            header: {
                /** @description Identifiant d’équipe Slack, `T…`. */
                "Slook-Slack-Team": string;
            };
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/zip": Blob;
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SlackBatch"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            408: components["responses"]["E408"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    getSlackImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batch: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SlackBatch"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    discardSlackImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batch: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": Record<string, never>;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    publishSlackImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batch: string;
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    accept_text_only: boolean;
                    sha256: string;
                    team_id: string;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SlackPublication"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            412: components["responses"]["E412"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listNotifications: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: string;
            };
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Notification"][];
                        /** Format: uuid */
                        next: string | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listInvitations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Invitation"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    invite: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    display_name: string;
                    guest: boolean;
                };
            };
        };
        responses: {
            /** @description Créé. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @description Secret affiché une seule fois. */
                        enrollment: string;
                        /** Format: uuid */
                        principal_id: string;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    cancelInvitation: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    connectWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description WebSocket ouvert : `LiveEvent` reçus, `LiveCommand` envoyés. */
            101: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            426: components["responses"]["E426"];
            429: components["responses"]["E429"];
            503: components["responses"]["E503"];
        };
    };
    listMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Member"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    shareWorkspace: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    source_id: string;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    revokeMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            503: components["responses"]["E503"];
        };
    };
    changeAccess: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "admin" | "member" | "suspend" | "reactivate";
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            409: components["responses"]["E409"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    approveMember: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    account_id: string;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    getAvatar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                principal: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": Blob;
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    getPreferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Preferences"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    updatePreferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    channel_mentions?: boolean;
                    quiet_hours?: components["schemas"]["QuietHours"] | null;
                    replies?: boolean;
                    show_presence?: boolean;
                    snooze_minutes?: number;
                    threads?: boolean;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Preferences"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listPresence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["Presence"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    updateProfile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    display_name?: string;
                    /** @description Adresse professionnelle, pour identifier et joindre la personne. Jamais utilisée pour se connecter. Chaîne vide pour l’effacer. */
                    email?: string;
                    family_name?: string;
                    given_name?: string;
                    status?: string;
                    /** @description Poste ou fonction. */
                    title?: string;
                };
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    uploadAvatar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/octet-stream": Blob;
            };
        };
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            428: components["responses"]["E428"];
            503: components["responses"]["E503"];
        };
    };
    deleteAvatar: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Fait. */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    listSaved: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: string;
            };
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["MarkedMessage"][];
                        /** Format: uuid */
                        next: string | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    search: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    author_id?: string | null;
                    /** Format: uuid */
                    channel_id?: string | null;
                    clipstral?: boolean;
                    q: string;
                    semantic?: {
                        model: string;
                        vector: number[];
                    };
                    /** Format: uuid */
                    thread_id?: string | null;
                };
            };
        };
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["SearchHit"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            413: components["responses"]["E413"];
            415: components["responses"]["E415"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listSuspended: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["SuspendedMember"][];
                        next: null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
    sync: {
        parameters: {
            query?: {
                /** @description `cursor` de la réponse précédente. Omettre pour un état initial. */
                after?: number;
            };
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SyncState"];
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            404: components["responses"]["E404"];
            410: components["responses"]["E410"];
            422: components["responses"]["E422"];
            503: components["responses"]["E503"];
        };
    };
    listTeamEvents: {
        parameters: {
            query?: {
                /** @description Curseur exclusif, ordre décroissant. */
                before?: number;
            };
            header?: never;
            path: {
                org: string;
                workspace: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Succès. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        items: components["schemas"]["TeamEvent"][];
                        /** Format: int64 */
                        next: number | null;
                    };
                };
            };
            400: components["responses"]["E400"];
            401: components["responses"]["E401"];
            403: components["responses"]["E403"];
            404: components["responses"]["E404"];
            503: components["responses"]["E503"];
        };
    };
}
