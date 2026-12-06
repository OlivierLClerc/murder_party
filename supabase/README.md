# Backend Supabase

Le frontend peut être utilisé en démonstration locale sans compte externe. Ce dossier contient le backend réel ; il n'est pas activé tant qu'un projet Supabase n'a pas été configuré.

## Installation sur un projet de développement

1. Créer un projet Supabase et conserver la clé `service_role` exclusivement côté serveur. Récupérer l'URL et la clé publique `anon` pour le frontend. Les fonctions utilisent les variables natives `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` fournies par Supabase.
2. Installer la CLI Supabase, puis exécuter depuis la racine :

   ```sh
   npx supabase login
   npx supabase link --project-ref VOTRE_REFERENCE
   npx supabase db push --remote
   ```

   Avec la CLI actuelle, `--remote` cible le projet lié ; sans cette option, `db push` tente de joindre une base locale. Pour vérifier les migrations prévues sans les appliquer, utiliser `npx supabase db push --remote --dry-run`.

   Les quatre migrations peuvent également être exécutées dans l'éditeur SQL, dans l'ordre : `migrations/202612060001_initial.sql` crée le schéma initial, `migrations/202612060002_press_anonymous.sql` ajoute les messages anonymes et la Presse, `migrations/202612060003_game_rules.sql` ajoute les règles communes, puis `migrations/202612060004_character_role.sql` ajoute le rôle libre des personnages. Sur une installation existante, appliquer uniquement les migrations manquantes. Ne pas réexécuter la création initiale sur les tables existantes. Aucun nouveau secret ni déploiement de fonction Edge n'est nécessaire pour les migrations 003 et 004.

3. Dans Authentication, désactiver la création publique de comptes et la connexion anonyme. Conserver le fournisseur email/mot de passe pour le MJ. Régler Site URL sur l'URL GitHub Pages et utiliser une durée JWT de 15 minutes. Aucune inscription ni réception d'email n'est demandée aux participants.
4. Créer un fichier local ignoré `.env.functions` :

   ```dotenv
   ALLOWED_ORIGINS=https://votre-compte.github.io,http://127.0.0.1:5173,http://localhost:5173
   LOGIN_RATE_LIMIT_SECRET=REMPLACER_PAR_UN_SECRET_ALEATOIRE_DE_32_CARACTERES_MINIMUM
   ```

   Un origin ne contient ni chemin `/depot/`, ni slash final. Générer le secret avec un gestionnaire de mots de passe ou `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Ne pas le committer.

   ```sh
   npx supabase secrets set --env-file .env.functions --remote
   npx supabase functions deploy access-code-login --remote --no-verify-jwt --use-api
   npx supabase functions deploy manage-participant --remote --no-verify-jwt --use-api
   npx supabase functions deploy upload-anonymous-image --remote --no-verify-jwt --use-api
   ```

   Les trois fonctions utilisent les mêmes `ALLOWED_ORIGINS` ; aucun nouveau secret n'est nécessaire pour l'upload anonyme. L'absence de contrôle JWT par la passerelle est intentionnelle : `access-code-login` établit une session ; `manage-participant` vérifie le bearer token avec `auth.getUser`, puis le rôle MJ et la propriété de la partie ; `upload-anonymous-image` vérifie le bearer token puis appelle un RPC avec le JWT du participant pour contrôler sa session et son droit d'envoi avant tout upload serveur. Les appels sans authentification ne peuvent ni administrer les participants, ni envoyer d'image anonyme.

5. Copier `.env.backend-test.example` vers `.env.backend-test`, y remplir les identifiants serveur et choisir un mot de passe MJ unique d'au moins 12 caractères. Créer uniquement le compte MJ avec :

   ```sh
   node --env-file=.env.backend-test scripts/seed-backend.mjs --gm-only
   ```

   Pour une partie fictive complète dans un projet de développement distinct, définir `CONFIRM_DEVELOPMENT_SEED=yes` puis lancer `npm run seed:demo`. Le script prépare onze fiches et onze participants, dont **PRESS 01** / **PRESS 02** affectés à **Presse 1** / **Presse 2**, ainsi que treize conversations : groupe, onze discussions privées et boîte Presse. Les messages d'exemple restent du Lorem Ipsum. Les codes sont enregistrés progressivement dans `.local/seed-access.json`, ignoré par Git, et ne sont jamais affichés par le script. Un deuxième lancement reprend la partie du même nom appartenant au MJ et complète uniquement les éléments manquants, notamment les deux personnages Presse d'une ancienne démo ; il conserve les fiches et les codes existants. Une correspondance ambiguë arrête la reprise. Si un participant existe sans code sauvegardé localement, régénérer son code depuis l'espace MJ.

6. Configurer le frontend avec `VITE_DEMO_MODE=false`, `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Voir le README racine pour le lancement et GitHub Pages. Se connecter au MJ, créer une partie, créer les fiches et les attribuer aux participants. Le code est affiché une seule fois après création ou régénération ; le copier pour le remettre personnellement au participant.

## Distinguer les deux adresses

`SUPABASE_URL` dans `.env.backend-test` et `VITE_SUPABASE_URL` désignent l'API du projet : `https://REFERENCE.supabase.co`. La Site URL d'Authentication désigne le site web GitHub Pages : `https://COMPTE.github.io/DEPOT/`. Ces adresses sont différentes.

Une erreur `Unexpected token '<' ... <!DOCTYPE ... is not valid JSON` pendant la création du MJ peut indiquer qu'une page HTML a été reçue à la place de l'API. Vérifier l'adresse avant de réessayer. Les scripts valident désormais l'origine avant d'envoyer les clés. Si une ancienne tentative a envoyé une clé secrète à l'adresse du site web, remplacer cette clé dans Supabase et dans le fichier local, puis révoquer l'ancienne.

## Architecture et sécurité

- `games.owner_id` référence `game_masters`. Le rôle MJ ne peut être accordé ni par une inscription, ni par les métadonnées utilisateur, ni par le frontend. Il est provisionné avec l'outil serveur.
- `participants` relie une identité Auth à une seule partie et, éventuellement, un personnage unique. Les clés étrangères composées empêchent une attribution entre parties différentes.
- Les relations, informations confidentielles et objectifs ont leurs propres tables ordonnées. `save_character` remplace la fiche et ses sections dans une transaction. Une erreur annule la totalité de la sauvegarde.
- `characters.role_description` contient le **Rôle** facultatif, multiligne, limité à 2 000 caractères et vide par défaut. Le MJ l'édite dans **Administration → Personnages → Modifier la fiche**. Les anciennes colonnes fictives `sex`, `age` et `first_name` restent conservées, mais ne sont plus affichées dans la fiche. Le prénom réel `participants.first_name` et le droit Presse `characters.is_press` restent distincts.
- `create_game` crée aussi le groupe et la boîte Presse. Le déclencheur d'ajout d'un participant crée sa conversation privée MJ et ses appartenances. Aucune API cliente ne permet de créer une conversation privée entre joueurs.
- `send_message` contrôle le droit d'envoi, dérive le vrai prénom et l'identité des messages ordinaires, puis écrit le message et son image éventuelle dans une transaction. Il masque les champs publics pour un envoi anonyme et impose ce mode dans la Presse. Le même UUID client peut être renvoyé après une coupure sans produire de doublon.
- Les codes personnels contiennent 10 caractères issus d'un alphabet de 32 lettres majuscules et chiffres sans `0`, `O`, `1` ni `I`, soit 50 bits aléatoires. Seul leur SHA-256 est stocké dans un schéma privé, sans accès API. Les tentatives sont limitées côté serveur ; les anciens codes hexadécimaux longs restent acceptés. Le code est un secret réutilisable jusqu'à sa révocation ; le transmettre comme un mot de passe. Le mot de passe interne Auth, généré séparément avec 256 bits aléatoires et limité à 68 caractères pour respecter bcrypt, n'est jamais présenté au participant.
- `access-code-login` vérifie le code côté serveur, génère un lien Auth interne, vérifie son jeton OTP sans envoyer d'email et retourne une session Supabase réelle. Le JWT conserve son mécanisme de rafraîchissement normal.
- L'autorisation des participants est liée au `session_id` signé du JWT, enregistré côté serveur pour la génération courante du code. Révoquer ou régénérer un code supprime ces autorisations. Un ancien refresh token peut éventuellement obtenir un JWT Auth, mais son ancien `session_id` reste refusé par toutes les politiques métier, même après une nouvelle connexion légitime. Aucune modification des tables internes Auth n'est nécessaire.
- Les tables privées ne sont pas exposées par PostgREST. Tous les RPC privilégiés sont réservés au rôle serveur. Les fonctions `security definer` fixent un `search_path` vide et vérifient explicitement l'autorisation.
- Les buckets `portraits` et `attachments` sont privés, limités à 5 Mio et aux formats JPEG/PNG/WebP. Les portraits sont accessibles au MJ propriétaire et au seul joueur assigné ; une image de message exige le droit de lire ce message. Cela empêche de contourner la confidentialité Presse via Storage. Les URLs signées déjà émises restent utilisables jusqu'à leur expiration courte (300 secondes côté client) ; une révocation ne peut pas retirer une image déjà téléchargée.
- Les tentatives de connexion sont limitées en base à 20 par fenêtre de dix minutes et par empreinte HMAC d'IP. L'en-tête fourni par la passerelle Cloudflare est utilisé ; en son absence, les requêtes partagent une limite de secours. Vérifier la transmission de cet en-tête si l'hébergement des fonctions change. Une attaque de déni de service nécessite aussi des protections réseau du fournisseur.
- Les abonnements Realtime portent sur les tables nécessaires. Les autorisations sont revérifiées par RLS ; ne jamais utiliser des canaux publics pour diffuser des fiches ou messages privés. Les suppressions Realtime peuvent n'exposer que des identifiants ; le frontend resynchronise les données autorisées.

Les champs `placeholder:01` à `placeholder:09` désignent uniquement les photographies fictives livrées avec l'application. Les portraits réels sont uploadés dans le bucket privé.

## Presse et anonymat

La case **Membre de la presse** de l'éditeur MJ correspond à `characters.is_press`. Son affectation à un participant actif lui donne accès à tous les envois de la boîte Presse de sa partie. Cette boîte est en lecture seule pour lui : `send_message` et `prepare_anonymous_upload` refusent ses envois, même par requête API directe. Les autres joueurs peuvent envoyer des informations toujours anonymes et relire uniquement leurs propres envois. Il n'y a pas de réponse ni de conversation individuelle avec un auteur. Le compte MJ n'a accès ni à la boîte, ni aux images, ni à un outil de révélation des auteurs.

Les droits sont évalués à partir de la fiche actuellement attribuée et de la session active, sans appartenance Presse persistante qui pourrait devenir obsolète. Retirer le rôle, changer l'affectation ou révoquer l'accès modifie immédiatement les autorisations en base. Les aperçus de conversations, horodatages récents, compteurs de non-lus et marqueurs de lecture sont calculés uniquement à partir des messages visibles. Chaque membre de la presse conserve sa propre position de lecture.

Un message anonyme est stocké avec `is_anonymous=true`, `sender_id=NULL` et `sender_name='Anonyme'` dans `public.messages`. La correspondance avec son auteur est conservée séparément dans `app_private.message_authors`, sans accès utilisateur ni publication Realtime. Le RPC `own_message_ids(p_ids)` renvoie seulement les identifiants visibles appartenant à l'appelant ; il sert aux bulles sortantes, aux réessais et à l'exclusion de ses propres messages des non-lus. Il ne révèle aucun autre auteur.

Pour une image anonyme, `prepare_anonymous_upload` réserve un identifiant dans `app_private.anonymous_uploads`. La fonction Edge transfère les octets au moyen de la clé serveur, à l'adresse `conversationId/anonymous/messageId.jpg`, sans propriétaire joueur ni métadonnées utilisateur. Le nom public est toujours `image.jpg`. Le SQL vérifie la réservation, le fichier et l'absence de propriétaire avant de l'associer au message. Les uploads directs par un joueur vers la boîte Presse sont refusés ; les images envoyées ne peuvent pas être remplacées lors d'un réessai.

Cette protection porte sur l'application, ses API utilisateur et ses événements Realtime, y compris pour le compte MJ. L'opérateur disposant d'un accès administrateur direct à la base peut toujours consulter les correspondances privées. Le système ne prétend donc pas assurer un anonymat vis-à-vis de l'administrateur du projet Supabase. Le contenu d'une image ou d'un texte peut également révéler ce que son auteur y a inclus.

## Validation

```sh
npm run test:db
npm run test:backend
```

`test:db` n'a besoin d'aucun compte : il exécute toutes les migrations PostgreSQL dans PGlite avec des tables Auth/Storage de test et vérifie les politiques RLS. Il couvre deux MJ distincts, l'isolation des parties, des personnages et conversations, les tentatives d'usurpation, les images privées, les non-lus, les sauvegardes atomiques, les doublons, les sessions révoquées, l'anonymat des champs publics et les droits de lecture/envoi Presse. Il ne valide ni GoTrue, ni l'API Storage, ni le transport Realtime.

`test:backend` utilise `.env.backend-test` et exige `CONFIRM_BACKEND_TEST=yes`. Sur un projet de test avec les quatre migrations et les trois fonctions déployées, il crée des données temporaires, connecte des joueurs et un MJ, teste Auth/refresh/Realtime, les images, les politiques API, les non-lus, les messages anonymes et la Presse, puis nettoie ses données temporaires. Voir [le rapport de validation](../docs/VALIDATION.md) pour les résultats de la version courante. Le test doit passer avant une vraie soirée. Vérifier aussi deux navigateurs et deux téléphones réels, la fermeture/réouverture, les coupures réseau et les images de grande taille.

## Exploitation

Les accès au texte cessent dès la révocation en base. Les écrans déjà ouverts, les captures et les images téléchargées ne peuvent pas être effacés à distance. Le frontend ne met pas les fiches privées en cache PWA. La suppression d'un participant supprime ses appartenances, ses codes, ses autorisations de session et sa conversation privée. Son identité Auth reste désactivée afin de préserver les images de groupe dont elle est propriétaire : Supabase peut refuser la suppression d'une identité possédant encore des objets Storage. Les anciens messages nominatifs de groupe conservent le prénom enregistré ; les messages anonymes restent anonymes. Après l'événement, les fichiers Storage non référencés, les réservations d'upload abandonnées et les comptes désactivés peuvent être nettoyés avec les accès d'administration. Ne pas supprimer un fichier encore associé à un message ou à une fiche. Voir [suppression des comptes et fichiers possédés](https://supabase.com/docs/guides/auth/managing-user-data).

Références : [sessions Supabase](https://supabase.com/docs/guides/auth/sessions), [génération interne d'un lien Auth](https://supabase.com/docs/reference/javascript/auth-admin-generatelink), [politiques Storage](https://supabase.com/docs/guides/storage/security/access-control), [Postgres Changes et RLS](https://supabase.com/docs/guides/realtime/postgres-changes).
