# Validation de livraison — 6 décembre 2026

Le projet a été vérifié localement sous Windows, Node.js 24 et Chromium, puis sur le backend Supabase de développement. Les migrations `202612060002_press_anonymous.sql`, `202612060003_game_rules.sql` et `202612060004_character_role.sql`, ainsi que la fonction `upload-anonymous-image`, sont déployées en complément du socle initial. Les contrôles réels Auth, Realtime, Storage, anonymat, Presse, règles partagées et rôle libre des personnages ont réussi. La fiche remplace Sexe, Âge et Prénom par un champ Rôle multiligne, éditable par le MJ. Le frontend n'a pas été poussé ni publié sur GitHub Pages lors de cette livraison.

| Vérification                                                     | Résultat                                                                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| TypeScript et Svelte                                             | Aucun défaut ni avertissement                                                                                                   |
| Tests unitaires, configuration, codes, reprise du seed et Presse | 60 tests réussis dans 8 fichiers                                                                                                |
| Auth, Realtime et Storage réels                                  | Assertions réussies, dont images anonymes, réessais, Presse, changements de rôle et révocation                                  |
| Initialisation Supabase                                          | 11 personnages, 11 participants actifs avec fiche attribuée, dont PRESS 01 / PRESS 02, 13 conversations et 11 codes sauvegardés |
| Extension du seed de neuf à onze participants                    | Deux personnages Presse ajoutés ; les neuf codes originaux sont vérifiés inchangés                                              |
| Nettoyage des tests distants                                     | Aucune partie TEST restante après le scénario                                                                                   |
| PostgreSQL embarqué / politiques RLS                             | 211 assertions réussies                                                                                                         |
| Parcours navigateur Chromium                                     | 20 scénarios réussis                                                                                                            |
| Fonctions Edge en TypeScript strict                              | Vérification réussie                                                                                                            |
| Compilation Vite de production                                   | Réussie                                                                                                                         |
| Chargement sous `/murder_party/`                                 | Ressources locales HTTP 200, aucune erreur JavaScript                                                                           |
| Écrans de connexion de production                                | Code joueur et connexion email/mot de passe MJ vérifiés visuellement                                                            |
| Largeurs mobiles et bureau                                       | 320, 390, 768 et 1280 pixels pour l'administration ; fiche et chat vérifiés aux dimensions téléphone et bureau                  |
| Audit npm                                                        | Aucune vulnérabilité signalée lors de la vérification initiale                                                                  |
| Exclusion des fixtures en production                             | Aucun module de démonstration ni contenu fictif de partie dans le bundle de production configuré                                |

## Scénarios navigateur

1. Fiche joueur, sections, navigation, rechargement et adaptation mobile.
2. Deux onglets de démonstration : messages, non-lus, aperçu d'image, agrandissement et historique rechargé.
3. Création, renommage et sélection de parties avec listes de participants séparées.
4. Édition de personnage : paragraphes et formatage, portrait, ajout/retrait/réordonnancement des sections, aperçu et sauvegarde.
5. Accès depuis les cartes des personnages : affectation, réaffectation d'un joueur existant sans personnage, création et copie de code, régénération, révocation, renommage et retrait. Aucun onglet Participants séparé.
6. Administration et éditeur sans débordement horizontal sur téléphone, tablette et bureau.
7. Échec de persistance simulé : état d'erreur, réessai, une seule copie du message après rechargement.
8. Markdown malveillant : scripts, gestionnaires d'événements et images HTML retirés ; aucune requête indésirable.
9. Révocation depuis l'onglet MJ : retrait de la fiche en mémoire côté joueur et refus après rechargement.
10. Groupe : envoi anonyme, bulles sortantes conservées pour l'auteur, libellé anonyme pour l'autre session et réessai sans révélation ni doublon.
11. Presse : envoi d'information anonyme par un joueur, lecture de ses propres envois uniquement, réception commune par PRESS 01 et PRESS 02, boîte en lecture seule, absence de boîte côté MJ et modification du rôle dans l'éditeur.
12. Règles : le MJ publie les trois sections et le joueur reçoit le texte formaté dans un autre onglet, sans commande d'édition.
13. Ajout, réordre et suppression des sections, conservation d'un tableau vide après rechargement et séparation des règles par partie.
14. Navigation joueur/MJ, boutons et badges visibles aux largeurs 320, 390, 700, 768, 900 et 1280 pixels.
15. Un ancien brouillon ne remplace pas les règles publiées depuis un autre onglet ; le texte saisi reste disponible après le conflit.
16. La même protection fonctionne avec une notification différée : la comparaison atomique de la version de référence bloque l'écrasement.
17. Une mise à jour de l'ancienne partie pendant le chargement d'une nouvelle ne rétablit pas l'ancienne sélection.
18. Depuis une carte personnage, une création d'accès lente bloque les doubles soumissions. Le code retourné reste affiché même si le rafraîchissement échoue ; le joueur n'est créé qu'une fois.
19. Rôle libre : aperçu, sauvegarde, mise à jour dans l'onglet joueur, rechargement et effacement. Le HTML est affiché comme texte, les autres sections et le vrai prénom dans la messagerie sont conservés.
20. Modifier le rôle libre d'un personnage Presse conserve sa permission distincte et sa boîte de réception en lecture seule.

Ces échanges entre onglets utilisent la démonstration locale. Playwright démarre un serveur de démonstration dédié sur le port 5175 et utilise un seul worker ; les parcours ne dépendent pas du serveur de développement connecté à Supabase. Ils vérifient les interfaces et ne sont pas présentés comme une validation de Supabase Realtime.

## Confidentialité PostgreSQL

Les migrations sont exécutées dans l'ordre dans PGlite, avec les rôles PostgreSQL et des tables Auth/Storage de test. Les assertions portent notamment sur deux MJ propriétaires distincts, l'isolation des parties, l'accès à la seule fiche attribuée, les sections confidentielles, les conversations privées, les tentatives d'usurpation d'expéditeur ou de rôle, les images, les appartenances, les non-lus et les transactions.

Les nouveaux contrôles portent sur les champs publics anonymes (`sender_id=NULL`, `sender_name='Anonyme'`), le refus d'accès aux correspondances privées d'auteurs, les réessais réservés au véritable auteur, le filtrage de `own_message_ids` et l'exclusion de ses propres messages des non-lus. Pour les images, ils vérifient le chemin sans identifiant de participant, le nom générique, la réservation privée et l'absence de propriétaire utilisateur.

Pour la Presse, les tests distinguent la visibilité de la destination, le droit de lire un message et le droit d'envoyer. Ils couvrent les envois propres du joueur, les messages d'autrui réservés aux personnages Presse, le refus de réponse et d'upload pour ces destinataires, l'absence d'accès du MJ, le filtrage des résumés/horodatages/non-lus, les images et les changements de rôle ou d'affectation. Ces tests vérifient les politiques directement, indépendamment des contrôles visibles dans l'interface.

Les tests vérifient également qu'une régénération de code n'autorise pas de nouveau un ancien JWT, ni un ancien `session_id` après renouvellement du jeton Auth. Le test d'intégration a aussi validé ce comportement avec les vrais jetons du service Supabase.

Les fonctions d'authentification et d'administration initiales ont été vérifiées en TypeScript strict puis exécutées sur Supabase : création de participants, connexion par code court, révocation, régénération et suppression. La nouvelle fonction `upload-anonymous-image` ajoute une vérification du JWT, une autorisation RPC sous la session du joueur, une limite de taille sur le flux reçu et un upload serveur sans propriétaire joueur. Son scénario d'intégration a réussi avec la migration courante, y compris un réessai conservant le contenu et la taille de l'image d'origine. Les événements Realtime ont également été vérifiés : aucun auteur n'est exposé pour les messages anonymes, les informations Presse ne sont visibles que des sessions autorisées et le MJ n'y a pas accès. Le test Realtime et le frontend attendent la disponibilité de l'abonnement PostgreSQL, et pas seulement l'ouverture du canal WebSocket.

La garantie d'anonymat porte sur l'application, les API utilisateur et Realtime, y compris le compte MJ. Les tests ne prétendent pas empêcher un opérateur doté d'un accès administrateur direct à Supabase de lire la correspondance privée des auteurs. Les données de démonstration dans le navigateur ne constituent pas une frontière de confidentialité.

## Règles et nouvelle présentation

La migration des règles a aussi été testée directement : propriétaires distincts, joueurs ordinaires et Presse, comptes anonymes ou révoqués, validation des données, écriture SQL directe et conservation des autres colonnes de la partie. Le scénario réel vérifie les événements UPDATE de `games` pour les membres autorisés et deux sauvegardes concurrentes depuis la même version : une seule réussit, l'autre reçoit un conflit sans écrasement. Les parties temporaires sont nettoyées. La partie de démonstration existante conserve onze participants et reçoit les trois rubriques vides attendues.

La compilation de production configurée a été servie sous `/murder_party/`. Le logo est affiché seul au-dessus des formulaires joueur et MJ, sans titre supplémentaire. Aucun module de stockage de démonstration ni identifiant serveur privé n'est inclus dans le bundle.

Le défaut `(message_attachments || []).map is not a function` a été reproduit par son contrat PostgREST objet/null, puis corrigé dans l'adaptateur. Huit tests utilisent le véritable SDK et le dépôt Supabase avec des réponses HTTP interceptées : objet, absence, tableau compatible, signature des URL, auteurs et erreurs. Un parcours du frontend de production connecté à Supabase a ensuite envoyé une image dans une partie temporaire, chargé son URL signée, ouvert la vue agrandie puis retrouvé l'image après rechargement. L'image et la partie de test ont été supprimées à la fin ; les conversations existantes ne sont pas modifiées.

La migration du rôle libre est validée dans PostgreSQL embarqué et sur Supabase : texte multiligne, limite de 2 000 caractères Unicode, champ vide, rejet des types invalides, préservation du rôle quand un ancien client l'omet et des anciens champs d'identité quand le nouveau client les omet. Les vérifications couvrent aussi l'isolation des fiches, les droits du MJ, le prénom réel du participant, l'accès Presse et l'annulation transactionnelle d'une sauvegarde invalide.

## À vérifier avant une soirée

- Réexécuter `npm run test:backend` après toute modification des politiques ou des fonctions sur un projet de développement isolé.
- Vérifier que les quatre migrations et les trois fonctions sont déployées avec les mêmes origines CORS autorisées.
- Vérifier la restauration après fermeture complète du navigateur.
- Valider Realtime entre deux appareils ; les sessions distinctes et les règles de Storage ont été testées via leurs API réelles.
- Tester une coupure Internet sur téléphone, le retour au premier plan et les réessais d'upload.
- Envoyer une image anonyme dans le groupe et une information à la Presse ; vérifier les données API et les événements Realtime avec des sessions distinctes, pas seulement les libellés de l'écran.
- Vérifier que PRESS 01 et PRESS 02 peuvent lire les envois mais ne disposent d'aucune réponse, que les autres joueurs ne voient que leurs propres envois et que le compte MJ ne reçoit aucun contenu Presse.
- Décocher **Membre de la presse**, réaffecter une fiche puis révoquer un accès pour vérifier l'application des nouvelles permissions. Les contenus déjà lus et les URL signées encore valides ne peuvent pas être retirés des appareils.
- Effectuer un premier déploiement GitHub Pages et vérifier ses origines CORS et la configuration du chemin de base.

Les vérifications sur téléphones et sur le site GitHub Pages ne sont pas couvertes par les tests API réalisés depuis le poste local.
