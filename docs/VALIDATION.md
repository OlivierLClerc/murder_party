# Validation de livraison — 6 décembre 2026

Le projet a été vérifié localement sous Windows, Node.js 24 et Chromium. Aucun projet Supabase ni dépôt GitHub n'a été connecté ; aucune publication n'a été effectuée.

| Vérification | Résultat |
|---|---|
| TypeScript et Svelte | Aucun défaut ni avertissement |
| Tests unitaires de données | 11 tests réussis |
| PostgreSQL embarqué / politiques RLS | 76 assertions réussies |
| Parcours navigateur Chromium | 9 scénarios réussis |
| Compilation Vite de production | Réussie |
| Chargement sous `/MP/` | Ressources locales HTTP 200, aucune erreur JavaScript |
| Écrans de connexion de production | Code joueur et connexion email/mot de passe MJ vérifiés visuellement |
| Largeurs mobiles et bureau | 320, 390, 768 et 1280 pixels pour l'administration ; fiche et chat vérifiés sur téléphone et bureau |
| Audit npm | Aucune vulnérabilité signalée au moment de la livraison |
| Exclusion des fixtures en production | Aucun module de démonstration ni contenu fictif de partie dans le bundle de production configuré |

## Scénarios navigateur

1. Fiche joueur, sections, navigation, rechargement et adaptation mobile.
2. Deux onglets de démonstration : messages, non-lus, aperçu d'image, agrandissement et historique rechargé.
3. Création, renommage et sélection de parties avec listes de participants séparées.
4. Édition de personnage : paragraphes et formatage, portrait, ajout/retrait/réordonnancement des sections, aperçu et sauvegarde.
5. Participants : affectation, création et copie de code, régénération, révocation, renommage et retrait.
6. Administration et éditeur sans débordement horizontal sur téléphone, tablette et bureau.
7. Échec de persistance simulé : état d'erreur, réessai, une seule copie du message après rechargement.
8. Markdown malveillant : scripts, gestionnaires d'événements et images HTML retirés ; aucune requête indésirable.
9. Révocation depuis l'onglet MJ : retrait de la fiche en mémoire côté joueur et refus après rechargement.

Ces échanges entre onglets utilisent la démonstration locale. Ils vérifient les interfaces et ne sont pas présentés comme une validation de Supabase Realtime.

## Confidentialité PostgreSQL

La migration est exécutée dans PGlite, avec les rôles PostgreSQL et des tables Auth/Storage de test. Les assertions portent notamment sur deux MJ propriétaires distincts, l'isolation des parties, l'accès à la seule fiche attribuée, les sections confidentielles, les conversations privées, les tentatives d'usurpation d'expéditeur ou de rôle, les images, les appartenances, les non-lus et les transactions.

Les tests vérifient également qu'une régénération de code n'autorise pas de nouveau un ancien JWT, ni un ancien `session_id` après renouvellement du jeton Auth. L'émission réelle de ces jetons reste à vérifier via le service Supabase.

Les fonctions Edge ont été vérifiées en TypeScript strict contre le SDK Supabase installé, avec une déclaration locale des API Deno. Ce contrôle ne remplace pas leur exécution sur Deno/Supabase.

## À vérifier après configuration Supabase

- Exécuter `npm run test:backend` sur un projet de développement isolé, avec les deux fonctions déployées.
- Valider l'échange réel code → Auth, le renouvellement des jetons et la restauration après fermeture complète du navigateur.
- Valider Realtime entre deux appareils, les règles de Storage via son API HTTP, les URL signées et la révocation en conditions réelles.
- Tester une coupure Internet sur téléphone, le retour au premier plan et les réessais d'upload.
- Effectuer un premier déploiement GitHub Pages et vérifier ses origines CORS et la configuration du chemin de base.

Les fichiers et commandes nécessaires sont livrés. Ces vérifications externes n'ont pas été exécutées, car l'utilisateur a confirmé vouloir préparer le projet local sans compte Supabase ni dépôt GitHub pour le moment.
