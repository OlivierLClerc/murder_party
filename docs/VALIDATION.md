# Validation de livraison — 6 décembre 2026

Le projet a été vérifié localement sous Windows, Node.js 24 et Chromium, puis connecté au projet Supabase de développement. Les deux fonctions ont été déployées et les contrôles d'intégration réels ont réussi. La publication GitHub Pages reste à vérifier.

| Vérification | Résultat |
|---|---|
| TypeScript et Svelte | Aucun défaut ni avertissement |
| Tests unitaires, configuration, codes et reprise du seed | 35 tests réussis |
| Auth, Realtime et Storage réels | Assertions d'intégration réussies avec deux joueurs et un MJ |
| Initialisation Supabase reprise après interruption | 9 personnages, 9 participants, 10 conversations et 10 messages ; 9 codes de 10 caractères sauvegardés |
| Deuxième initialisation | Aucun nouveau personnage ni participant ; fichier de codes inchangé |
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

Les tests vérifient également qu'une régénération de code n'autorise pas de nouveau un ancien JWT, ni un ancien `session_id` après renouvellement du jeton Auth. Le test d'intégration a aussi validé ce comportement avec les vrais jetons du service Supabase.

Les fonctions Edge ont été vérifiées en TypeScript strict contre le SDK Supabase installé, puis exécutées sur Supabase : création de participants, connexion par code court, révocation, régénération et suppression. Une erreur de longueur du mot de passe interne Auth a été corrigée en séparant ce mot de passe du code joueur. Le test Realtime et le frontend attendent désormais la disponibilité de l'abonnement PostgreSQL, et pas seulement l'ouverture du canal WebSocket.

## À vérifier avant une soirée

- Réexécuter `npm run test:backend` après toute modification des politiques ou des fonctions sur un projet de développement isolé.
- Vérifier la restauration après fermeture complète du navigateur.
- Valider Realtime entre deux appareils ; les sessions distinctes et les règles de Storage ont été testées via leurs API réelles.
- Tester une coupure Internet sur téléphone, le retour au premier plan et les réessais d'upload.
- Effectuer un premier déploiement GitHub Pages et vérifier ses origines CORS et la configuration du chemin de base.

Les vérifications sur téléphones et sur le site GitHub Pages ne sont pas couvertes par les tests API réalisés depuis le poste local.
