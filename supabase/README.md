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

   La migration `migrations/202612060001_initial.sql` peut également être exécutée intégralement dans l'éditeur SQL d'un projet neuf. Elle crée les tables, les index, les politiques RLS, les fonctions transactionnelles, les buckets privés et la publication Realtime. Ne pas l'appliquer à un schéma contenant déjà des tables du même nom.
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
   ```

   L'absence de contrôle JWT par la passerelle est intentionnelle : la première fonction établit une session, la seconde vérifie elle-même le bearer token avec `auth.getUser`, puis le rôle MJ et la propriété de la partie. Les appels sans authentification ne peuvent pas administrer de participants.
5. Copier `.env.backend-test.example` vers `.env.backend-test`, y remplir les identifiants serveur et choisir un mot de passe MJ unique d'au moins 12 caractères. Créer uniquement le compte MJ avec :

   ```sh
   node --env-file=.env.backend-test scripts/seed-backend.mjs --gm-only
   ```

   Pour une partie fictive complète dans un projet de développement distinct, définir `CONFIRM_DEVELOPMENT_SEED=yes` puis lancer `npm run seed:demo`. Le script crée neuf fiches, neuf participants, dix conversations et des messages Lorem Ipsum. Les codes sont enregistrés progressivement dans `.local/seed-access.json`, ignoré par Git, et ne sont jamais affichés par le script. Un deuxième lancement reprend la partie du même nom appartenant au MJ et complète uniquement les éléments manquants ; il conserve les fiches et les codes existants. Une correspondance ambiguë arrête la reprise. Si un participant existe sans code sauvegardé localement, régénérer son code depuis l'espace MJ.
6. Configurer le frontend avec `VITE_DEMO_MODE=false`, `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Voir le README racine pour le lancement et GitHub Pages. Se connecter au MJ, créer une partie, créer les fiches et les attribuer aux participants. Le code est affiché une seule fois après création ou régénération ; le copier pour le remettre personnellement au participant.

## Distinguer les deux adresses

`SUPABASE_URL` dans `.env.backend-test` et `VITE_SUPABASE_URL` désignent l'API du projet : `https://REFERENCE.supabase.co`. La Site URL d'Authentication désigne le site web GitHub Pages : `https://COMPTE.github.io/DEPOT/`. Ces adresses sont différentes.

Une erreur `Unexpected token '<' ... <!DOCTYPE ... is not valid JSON` pendant la création du MJ peut indiquer qu'une page HTML a été reçue à la place de l'API. Vérifier l'adresse avant de réessayer. Les scripts valident désormais l'origine avant d'envoyer les clés. Si une ancienne tentative a envoyé une clé secrète à l'adresse du site web, remplacer cette clé dans Supabase et dans le fichier local, puis révoquer l'ancienne.

## Architecture et sécurité

- `games.owner_id` référence `game_masters`. Le rôle MJ ne peut être accordé ni par une inscription, ni par les métadonnées utilisateur, ni par le frontend. Il est provisionné avec l'outil serveur.
- `participants` relie une identité Auth à une seule partie et, éventuellement, un personnage unique. Les clés étrangères composées empêchent une attribution entre parties différentes.
- Les relations, informations confidentielles et objectifs ont leurs propres tables ordonnées. `save_character` remplace la fiche et ses sections dans une transaction. Une erreur annule la totalité de la sauvegarde.
- `create_game` crée aussi la conversation de groupe. Le déclencheur d'ajout d'un participant crée sa conversation privée et ses appartenances. Aucune API cliente ne permet de créer une conversation privée entre joueurs.
- `send_message` contrôle l'appartenance, dérive le vrai prénom et l'identité de l'expéditeur, puis écrit le message et son image éventuelle dans une transaction. Le même UUID client peut être renvoyé après une coupure sans produire de doublon.
- Les codes personnels contiennent 10 caractères issus d'un alphabet de 32 lettres majuscules et chiffres sans `0`, `O`, `1` ni `I`, soit 50 bits aléatoires. Seul leur SHA-256 est stocké dans un schéma privé, sans accès API. Les tentatives sont limitées côté serveur ; les anciens codes hexadécimaux longs restent acceptés. Le code est un secret réutilisable jusqu'à sa révocation ; le transmettre comme un mot de passe. Le mot de passe interne Auth, généré séparément avec 256 bits aléatoires et limité à 68 caractères pour respecter bcrypt, n'est jamais présenté au participant.
- `access-code-login` vérifie le code côté serveur, génère un lien Auth interne, vérifie son jeton OTP sans envoyer d'email et retourne une session Supabase réelle. Le JWT conserve son mécanisme de rafraîchissement normal.
- L'autorisation des participants est liée au `session_id` signé du JWT, enregistré côté serveur pour la génération courante du code. Révoquer ou régénérer un code supprime ces autorisations. Un ancien refresh token peut éventuellement obtenir un JWT Auth, mais son ancien `session_id` reste refusé par toutes les politiques métier, même après une nouvelle connexion légitime. Aucune modification des tables internes Auth n'est nécessaire.
- Les tables privées ne sont pas exposées par PostgREST. Tous les RPC privilégiés sont réservés au rôle serveur. Les fonctions `security definer` fixent un `search_path` vide et vérifient explicitement l'autorisation.
- Les buckets `portraits` et `attachments` sont privés, limités à 5 Mio et aux formats JPEG/PNG/WebP. Les portraits sont accessibles au MJ propriétaire et au seul joueur assigné ; les images de conversation le sont uniquement à ses membres. Les URLs signées déjà émises restent utilisables jusqu'à leur expiration courte (300 secondes côté client) ; une révocation ne peut pas retirer une image déjà téléchargée.
- Les tentatives de connexion sont limitées en base à 20 par fenêtre de dix minutes et par empreinte HMAC d'IP. L'en-tête fourni par la passerelle Cloudflare est utilisé ; en son absence, les requêtes partagent une limite de secours. Vérifier la transmission de cet en-tête si l'hébergement des fonctions change. Une attaque de déni de service nécessite aussi des protections réseau du fournisseur.
- Les abonnements Realtime portent sur les tables nécessaires. Les autorisations sont revérifiées par RLS ; ne jamais utiliser des canaux publics pour diffuser des fiches ou messages privés. Les suppressions Realtime peuvent n'exposer que des identifiants ; le frontend resynchronise les données autorisées.

Les champs `placeholder:01` à `placeholder:09` désignent uniquement les photographies fictives livrées avec l'application. Les portraits réels sont uploadés dans le bucket privé.

## Validation

```sh
npm run test:db
npm run test:backend
```

`test:db` n'a besoin d'aucun compte : il exécute la migration PostgreSQL dans PGlite avec des tables Auth/Storage de test et vérifie les politiques RLS. Il couvre deux MJ distincts, l'isolation des parties, des personnages et conversations, les tentatives d'usurpation, les images privées, les non-lus, les sauvegardes atomiques, les doublons et les sessions révoquées. Il ne valide ni GoTrue, ni l'API Storage, ni le transport Realtime.

`test:backend` utilise `.env.backend-test` et exige `CONFIRM_BACKEND_TEST=yes`. Sur un projet de test avec les deux fonctions déployées, il crée des données temporaires, connecte deux joueurs et un MJ, teste Auth/refresh/Realtime, les images, les politiques API et les non-lus, puis supprime les identités et parties temporaires. Il n'a pas été exécuté lors de la livraison initiale, faute de projet Supabase configuré. Le test doit passer avant une vraie soirée. Vérifier aussi deux navigateurs et deux téléphones réels, la fermeture/réouverture, les coupures réseau et les images de grande taille.

## Exploitation

Les accès au texte cessent dès la révocation en base. Les écrans déjà ouverts, les captures et les images téléchargées ne peuvent pas être effacés à distance. Le frontend ne met pas les fiches privées en cache PWA. La suppression d'un participant supprime ses appartenances, ses codes, ses autorisations de session et sa conversation privée. Son identité Auth reste désactivée afin de préserver les images de groupe dont elle est propriétaire : Supabase peut refuser la suppression d'une identité possédant encore des objets Storage. Les anciens messages de groupe conservent le prénom enregistré. Après l'événement, les fichiers Storage non référencés et les comptes désactivés peuvent être nettoyés dans le tableau de bord Supabase, dans cet ordre. Ne pas supprimer un fichier encore associé à un message ou à une fiche. Voir [suppression des comptes et fichiers possédés](https://supabase.com/docs/guides/auth/managing-user-data).

Références : [sessions Supabase](https://supabase.com/docs/guides/auth/sessions), [génération interne d'un lien Auth](https://supabase.com/docs/reference/javascript/auth-admin-generatelink), [politiques Storage](https://supabase.com/docs/guides/storage/security/access-control), [Postgres Changes et RLS](https://supabase.com/docs/guides/realtime/postgres-changes).
