# Pumpkin'Pop

Application de murder party réutilisable, en français, avec une interface éditoriale inspirée de la référence fournie : portraits sur fond orange commun (`#e8812e`), typographie noire et fonds clairs. Svelte 5, TypeScript et Vite côté navigateur ; Supabase Auth, PostgreSQL, Realtime, Storage et Edge Functions côté serveur. Hébergement statique prévu sur GitHub Pages.

Le projet comprend une démonstration locale explicitement signalée et une intégration Supabase réelle. Il inclut désormais l'envoi anonyme dans le groupe et une boîte de réception commune aux personnages de presse. Le [rapport de validation](docs/VALIDATION.md) distingue les vérifications locales des essais sur le backend réel. Le déploiement GitHub Pages et les essais sur téléphones restent à vérifier.

## Démarrer en local

Prérequis : Node.js 24 LTS et npm.

```sh
npm ci
npm run dev
```

Ouvrir `http://127.0.0.1:5173`. Sans variables Supabase en développement, deux boutons donnent accès à la démonstration : **Découvrir mon personnage** et **Ouvrir l'espace MJ**. Ouvrir un deuxième onglet avec une nouvelle navigation vers cette URL pour explorer les deux rôles et échanger des messages locaux. Les sessions de démo sont propres à chaque onglet ; les données fictives sont partagées entre onglets du même navigateur et conservées dans `localStorage`.

Les onze fiches sont accessibles dans **Administration → Personnages**, avec un aperçu individuel : les neuf personnages initiaux et **PRESS 01** / **PRESS 02**, attribués à **Presse 1** / **Presse 2**. Le joueur voit sa fiche, le groupe, sa conversation privée MJ et **La presse**. La démo existante reçoit ces deux personnages et la boîte Presse lors de sa mise à niveau. Ses données ne sont pas confidentielles : ce mode n'est ni une authentification sécurisée, ni un serveur de messagerie. Il ne communique pas entre appareils. Ne jamais y saisir les véritables secrets d'une partie.

Pour réinitialiser la démo, supprimer les clés `entracte.demo.v1` de `localStorage` et `entracte.demo.session` de `sessionStorage` dans les outils du navigateur, puis recharger. Aucune donnée Supabase n'est affectée.

## Fonctionnalités

- Fiche réutilisable : portrait, nom, rôle libre, contexte, jour J, relations, informations confidentielles et objectifs avec points informatifs. Paragraphes, gras, italique et listes ; HTML nettoyé avant affichage.
- Navigation mobile permanente entre personnage, groupe, presse et conversation privée MJ, avec non-lus.
- **Règles du jeu** : page commune aux participants de la partie, avec les rubriques initiales **Pitch**, **Corruption** et **Objectifs**. Le MJ peut modifier le texte et les titres, ajouter, supprimer et réordonner les rubriques.
- Messages texte et images, aperçu avant envoi, agrandissement, historique paginé, heures, états d'envoi et réessai sans doublon. Les messages ordinaires portent le vrai prénom ; le groupe propose aussi un envoi anonyme. Rattrapage des messages après reconnexion.
- Presse : les joueurs sans rôle Presse envoient des informations toujours anonymes et voient leurs propres envois. Les participants affectés à un personnage **Membre de la presse** partagent la réception de tous les envois, en lecture seule, sans réponse possible. Le compte MJ n'a pas accès à cette boîte ni à l'identité des auteurs anonymes.
- Administration : créer/sélectionner/renommer une partie, gérer participants et affectations, générer/copier/régénérer/révoquer les codes, éditer les fiches et réordonner leurs entrées, désigner les personnages de presse, consulter le groupe et les conversations privées MJ.
- Images redimensionnées à 1 600 pixels maximum, réencodées en JPEG à qualité 80 %, métadonnées retirées. Entrée JPEG/PNG/WebP jusqu'à 15 Mio ; stockage privé limité à 5 Mio par objet.
- Aucune mécanique de validation d'objectif, calcul de score, conversation joueur-joueur, appel ou notification push.

## Activer le backend réel

Le [guide Supabase](supabase/README.md) contient les commandes détaillées, les secrets des fonctions, le modèle de sécurité et les tests. Résumé :

1. Créer un projet Supabase de développement.
2. Appliquer les quatre migrations dans l'ordre : `202612060001_initial.sql`, `202612060002_press_anonymous.sql`, `202612060003_game_rules.sql`, puis `202612060004_character_role.sql`, via la CLI (`supabase link`, `supabase db push --remote`) ou l'éditeur SQL. Elles ajoutent successivement le schéma initial, la Presse et l'anonymat, les règles communes, puis le rôle libre des personnages. L'option `--remote` cible le projet Supabase lié ; sans elle, la CLI actuelle cible une base locale.
3. Désactiver l'inscription publique et l'authentification anonyme. Conserver email/mot de passe pour le MJ. Régler la durée des JWT à 15 minutes et la Site URL sur le frontend.
4. Configurer `ALLOWED_ORIGINS` et `LOGIN_RATE_LIMIT_SECRET`, puis déployer `access-code-login`, `manage-participant` et `upload-anonymous-image`. Les trois utilisent les mêmes origines autorisées. Leur configuration `verify_jwt=false` est intentionnelle : les fonctions privilégiées valident le bearer token côté serveur, puis les droits en base.
5. Copier `.env.backend-test.example` vers `.env.backend-test`, remplir les valeurs serveur et créer le MJ avec `npm run seed:gm`. Ce fichier et `.local/` sont ignorés par Git.
6. Copier `.env.example` vers `.env`, renseigner l'URL Supabase et la clé publique `anon`, laisser `VITE_DEMO_MODE=false`, puis relancer Vite.

```dotenv
VITE_SUPABASE_URL=https://VOTRE_REFERENCE.supabase.co
VITE_SUPABASE_ANON_KEY=VOTRE_CLE_PUBLIQUE
VITE_DEMO_MODE=false
BASE_PATH=/
```

**Ne jamais mettre de clé `service_role`, de mot de passe MJ ou de code participant dans une variable `VITE_*`, un fichier public ou Git.** La clé `anon` est publique ; la protection repose sur les politiques RLS, les contraintes SQL et les contrôles serveur.

Pour initialiser une démonstration **réelle** sur un projet Supabase de développement distinct, définir `CONFIRM_DEVELOPMENT_SEED=yes` dans `.env.backend-test`, puis lancer `npm run seed:demo`. Ce script prépare un MJ, onze participants avec identités Auth, onze personnages fictifs dont **PRESS 01** et **PRESS 02**, et treize conversations : groupe, onze discussions privées MJ et boîte Presse. Les messages d'exemple restent du Lorem Ipsum. Les codes sont conservés dans le fichier privé local `.local/seed-access.json`. Aucun mot de passe ni code connu n'est livré avec les fixtures. `supabase/seed.sql` est volontairement neutre pour éviter l'insertion accidentelle d'identifiants partagés.

Si une initialisation est interrompue, relancer `npm run seed:demo` avec le même `DEMO_GAME_NAME` (par défaut `[DÉMO] ENTRACTE`). Le script complète les éléments manquants sans remplacer les fiches existantes ni régénérer les codes. Il sauvegarde chaque nouveau code immédiatement. Si un ancien code n'a jamais été enregistré localement, le régénérer individuellement dans l'espace MJ. Les correspondances ambiguës arrêtent la reprise avec un message explicatif.

## Architecture

| Module                                  | Responsabilité                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/App.svelte`                        | Session, navigation, partie sélectionnée, rafraîchissement et abonnements             |
| `src/components/Login.svelte`           | Code joueur, connexion MJ et entrée de démonstration explicite                        |
| `src/components/CharacterSheet.svelte`  | Modèle unique de fiche, portrait et sections responsive                               |
| `src/components/RichText.svelte`        | Markdown limité et assainissement DOMPurify                                           |
| `src/components/Chat.svelte`            | Lecture, pagination, pièces jointes, non-lus, réessais et agrandissement              |
| `src/components/Admin.svelte`           | Gestion des parties, participants, codes et boîte de réception                        |
| `src/components/CharacterEditor.svelte` | Éditeur structuré, ordre des entrées, upload et aperçu                                |
| `src/lib/types.ts`                      | Contrats métier et interface commune des dépôts de données                            |
| `src/lib/repository.ts`                 | Sélection explicite du backend réel ou de la démo                                     |
| `src/lib/supabase.ts`                   | Auth, accès SQL/RPC, Storage signé, Realtime et resynchronisation                     |
| `src/lib/demo.ts`                       | Fixtures fictives, persistance locale et échanges entre onglets                       |
| `src/lib/images.ts`                     | Validation, redimensionnement et compression des images                               |
| `supabase/migrations/`                  | Schéma, contraintes, index, transactions, RLS, buckets et publication                 |
| `supabase/functions/`                   | Échange sécurisé des codes, administration et upload anonyme sans propriétaire joueur |
| `scripts/seed-backend.mjs`              | Création du premier MJ et fixtures de développement facultatives                      |
| `scripts/test-db.mjs`                   | Exécution locale des tests de politiques PostgreSQL avec PGlite                       |
| `scripts/test-backend.mjs`              | Tests d'intégration sur un véritable projet Supabase                                  |
| `.github/workflows/pages.yml`           | Vérification, compilation et publication GitHub Pages                                 |

La base sépare `games`, `game_masters`, `participants`, `characters`, `character_relations`, `character_secrets`, `character_objectives`, `conversations`, `conversation_members`, `messages`, `message_attachments` et `message_reads`. Les identités sont dans Supabase Auth. Les empreintes des codes, autorisations de session, compteurs de tentatives, correspondances auteur/message et réservations d'upload anonyme restent dans le schéma privé `app_private`, non exposé.

Un participant est lié à une identité Auth et à une partie. Les clés étrangères composées interdisent les affectations entre parties. Le propriétaire MJ est provisionné côté serveur. Les messages ordinaires dérivent l'identité et le vrai prénom de l'expéditeur côté SQL. Un message anonyme porte réellement `sender_id=NULL` et `sender_name='Anonyme'` dans les données publiques et Realtime. `own_message_ids` indique uniquement quels messages appartiennent à la session courante, pour les bulles sortantes, les réessais et les non-lus. Les fonctions de sauvegarde sont transactionnelles ; un client ne peut pas fabriquer un autre expéditeur ou une nouvelle conversation privée.

L'anonymat est assuré dans l'application, ses API utilisateur et ses événements Realtime, y compris pour le compte MJ. Ce n'est pas un dispositif d'anonymat vis-à-vis de l'opérateur du projet Supabase : un accès administrateur direct à la base peut lire la correspondance privée des auteurs. Les images et le texte peuvent aussi contenir des informations que leur auteur choisit de révéler.

Les codes personnels contiennent 10 caractères aléatoires, choisis parmi 32 lettres majuscules et chiffres sans `0`, `O`, `1` ni `I` (50 bits d'entropie). Ils sont vérifiés côté serveur avec limitation des tentatives, puis échangés contre une vraie session Supabase, persistée et renouvelée. Les anciens codes longs restent acceptés ; les nouveaux codes et les régénérations utilisent le format court. Le mot de passe interne de l'identité Auth est distinct et n'est jamais demandé au joueur. Une autorisation liée au `session_id` signé et à la génération du code empêche les anciennes sessions de retrouver leurs droits après une régénération. La suppression des données déjà téléchargées, captures ou copies sur le téléphone d'un joueur n'est pas possible. Les URL d'images déjà signées expirent après cinq minutes.

Le frontend est statique, sans serveur applicatif à maintenir. Les appels Supabase et les contenus privés sont séparés des composants ; une évolution PWA pourra ajouter manifeste et service worker pour les ressources publiques. **Aucun cache hors ligne des fiches ou messages privés, ni installabilité PWA, n'est activé dans cette version.**

## Organiser une partie

1. Se connecter avec le compte MJ, puis créer une partie.
2. Créer les personnages, remplir les champs et téléverser les portraits. Cocher **Membre de la presse** dans l'éditeur pour les personnages destinataires des informations Presse. Vérifier l'aperçu.
3. Sur la carte du personnage, cliquer sur **Attribuer un joueur**, renseigner le vrai prénom et créer l'accès. **Gérer l'accès** permet ensuite de modifier le prénom ou l'affectation, générer un nouveau code, révoquer ou retirer l'accès. Les comptes existants non attribués restent disponibles dans **Accès sans personnage**.
4. Copier son code personnel immédiatement après génération et le lui transmettre en privé. Le code original n'est pas récupérable ensuite ; le régénérer si nécessaire.
5. Le participant ouvre le site et colle son code. Il ne fournit ni nom, ni adresse email, ni mot de passe.
6. Utiliser la messagerie MJ pour le groupe et les conversations individuelles. Les joueurs peuvent choisir un envoi anonyme dans le groupe. Dans **La presse**, les autres joueurs envoient des informations anonymes ; les personnages de presse les consultent sans répondre. Le MJ ne voit pas cette boîte.
7. Révoquer un accès si nécessaire. Régénérer un code invalide toutes les autorisations de session antérieures. Retirer un participant supprime aussi sa conversation privée et désactive son identité Auth ; celle-ci est conservée pour préserver la propriété de ses anciennes images de groupe.

Le champ **Rôle** se modifie dans **Administration → Personnages → Modifier la fiche**. Ce texte facultatif accepte plusieurs lignes et jusqu'à 2 000 caractères ; il remplace les champs fictifs affichés **Sexe**, **Âge** et **Prénom**. Il est distinct du vrai prénom du participant utilisé en messagerie et de la case **Membre de la presse**. Les anciennes données restent conservées en base. La migration 004 ne nécessite aucun nouveau déploiement de fonction Edge.

Le droit de lire la Presse suit l'affectation actuelle à une fiche cochée **Membre de la presse**, avec une session active. Modifier la case ou l'affectation modifie les droits en base sans redéploiement. Chaque destinataire Presse dispose de son propre état de lecture. Les nouvelles parties possèdent une boîte Presse même si aucun personnage n'a encore ce rôle.

Pour préparer les règles, ouvrir **Règles du jeu → Modifier les règles** dans la navigation du compte MJ. Les trois rubriques sont initialement vides. Enregistrer pour rendre le contenu disponible aux participants de la partie, y compris les membres de la presse. Les autres comptes peuvent lire les règles mais ne peuvent pas les modifier. Le texte accepte paragraphes, gras, italique et listes. Supprimer toutes les sections laisse la page vide ; elles ne sont pas recréées automatiquement. Chaque partie conserve ses propres règles.

L'administration s'ouvre directement sur les personnages ; les accès des joueurs se gèrent depuis les cartes, sans page Participants séparée. Pour les joueurs, **Règles du jeu** est le dernier onglet, après les conversations. Cette page affiche directement les sections, sans sommaire.

## Déployer sur GitHub Pages

1. Créer un dépôt, y pousser ces sources sur la branche `main` et garder les fichiers secrets ignorés.
2. Dans **Settings → Pages**, sélectionner **GitHub Actions** comme source.
3. Dans **Settings → Secrets and variables → Actions → Variables**, définir `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Ces deux valeurs sont publiques par conception.
4. Pour un dépôt projet, le workflow utilise automatiquement `/<nom-du-depot>/`. Pour un domaine personnalisé ou un dépôt `<compte>.github.io`, définir la variable `BASE_PATH=/`.
5. Ajouter l'origine exacte `https://<compte>.github.io` aux secrets `ALLOWED_ORIGINS` des Edge Functions et régler la Site URL Supabase sur l'adresse complète de l'application.
6. Lancer le workflow ou pousser sur `main`. Il refuse de compiler la production sans configuration Supabase et n'active pas la démo.

L'application n'utilise pas de routes serveur ; un accès direct à la racine du dépôt suffit et ne nécessite pas de réécriture GitHub Pages. `BASE_PATH` adapte les imports, portraits et polices. Une compilation autonome de démonstration exige explicitement `VITE_DEMO_MODE=true` ; ne pas utiliser cette option pour une soirée réelle.

## Vérification

```sh
npm run check
npm test
npm run test:db
npx playwright install chromium
npm run test:e2e
npm run build
```

Les tests navigateur couvrent les parcours joueur et MJ, l'affichage sur téléphone, les échanges de démonstration entre onglets, les non-lus, le partage d'image, l'édition, l'envoi anonyme et la boîte Presse. `test:db` exécute toutes les migrations et les contrôles RLS sur un véritable moteur PostgreSQL embarqué, avec des tables Auth/Storage de test ; il ne remplace pas les services Supabase.

Sur un projet Supabase de test, après application des quatre migrations, déploiement des trois fonctions et configuration de `.env.backend-test`, exécuter `npm run test:backend`. Le scénario vérifie Auth, renouvellement, Realtime, accès interdits, images privées, révocation, anonymat des données reçues et droits de la Presse, puis nettoie ses données temporaires. Le rapport de validation précise quelle version a été exécutée. Le test et le frontend attendent que l'abonnement PostgreSQL soit prêt avant de considérer Realtime comme connecté.

Avant la soirée, vérifier sur deux navigateurs et deux téléphones : authentification par code, fermeture/réouverture, fiche correcte, absence d'accès aux autres fiches ou discussions, messages groupe/privés, non-lus, images, modification d'une fiche par le MJ, coupure réseau puis reprise, révocation et nouveau code. Tester aussi un envoi anonyme avec image, la réception par les deux personnages Presse, l'absence de réponse dans leur boîte et l'absence d'accès du MJ. Vérifier les règles avec des requêtes API directes, pas seulement avec la navigation.

## Limites d'exploitation

- Publication GitHub Pages et essais sur appareils réels restant à vérifier ; consulter le rapport pour l'état des contrôles d'intégration de la version courante.
- La démo locale est limitée au stockage du navigateur et n'offre aucune garantie de confidentialité.
- Les messages en échec restent disponibles pour réessai tant que la conversation reste ouverte ; une boîte d'envoi durable hors ligne n'est pas implémentée.
- Les portraits remplacés et les fichiers uploadés avant un échec peuvent rester dans Storage. Nettoyer les objets non référencés après l'événement ; aucune suppression automatique d'archive n'est prévue.
- Dimensionnement prévu pour un petit événement privé. Contrôler les quotas et l'état du projet Supabase avant la soirée ; une offre gratuite peut suspendre les projets inactifs et ses limites peuvent évoluer.
- Pas de cache PWA privé, notifications push, appels, audio ni calcul de score, conformément au périmètre initial.

Les photographies de démonstration et la police sont servies localement ; voir [ASSETS.md](ASSETS.md). Aucun contenu narratif propre à une intrigue n'est inclus.

Détails complémentaires : [rapport de validation](docs/VALIDATION.md), [données et synchronisation](docs/DATA.md), [configuration et sécurité Supabase](supabase/README.md). La commande `npm run format` reformate les sources avec Prettier et son support Svelte.
