# Données, sessions et synchronisation

## Sélection du mode

`src/lib/repository.ts` expose une interface commune aux composants. Le mode Supabase utilise `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Ces deux valeurs sont publiques ; les règles PostgreSQL et Storage constituent la frontière de sécurité.

La démonstration est activée par `VITE_DEMO_MODE=true`, ou pendant `vite dev` si la configuration Supabase est absente. Une compilation de production sans configuration ne bascule jamais automatiquement en démonstration : elle affiche une erreur de configuration. Avec `VITE_DEMO_MODE=false`, le module de données fictives est éliminé du bundle de production. Les neuf portraits de remplacement restent des fichiers publics génériques et ne contiennent aucune donnée de partie.

En démonstration, les données sont conservées dans `localStorage` sous `entracte.demo.v1` et l'identité dans `sessionStorage` sous `entracte.demo.session`. Plusieurs onglets peuvent donc utiliser des rôles différents et partager leurs modifications via `BroadcastChannel` et l'événement `storage`. Il s'agit d'une simulation locale, sans authentification sécurisée ni échanges entre appareils. Le stockage navigateur peut saturer si de nombreuses images sont ajoutées.

La démonstration comprend onze participants et onze fiches, dont **PRESS 01** et **PRESS 02** pour les deux membres de la presse. Son état est mis à niveau pour ajouter ces fixtures et une boîte Presse par partie aux anciennes données locales. La correspondance locale des auteurs anonymes n'est pas secrète : elle est accessible dans le stockage du navigateur, comme toutes les données de démonstration. La confidentialité décrite ci-dessous est appliquée par le backend Supabase.

## Sessions et confidentialité

La connexion de production échange le code avec une Edge Function, puis installe une véritable session Supabase Auth. Le SDK conserve cette session et renouvelle ses jetons, y compris après fermeture et réouverture du navigateur. Les rôles proviennent des lignes protégées de la base ; aucune permission n'est lue depuis des métadonnées modifiables par le joueur.

La révocation et la régénération d'un code invalident l'accès aux données des anciennes sessions côté base. `load()` lève `AccessExpiredError` dès qu'aucune identité active ne peut être retrouvée ; l'interface peut alors retirer son instantané en mémoire. Un échec réseau temporaire est traité séparément et n'efface pas la session persistante. L'application n'enregistre pas les fiches ni l'historique de production dans un cache hors ligne.

Une information déjà lue, copiée, photographiée ou téléchargée ne peut pas être retirée de l'appareil d'un participant. Les URL signées des images expirent après cinq minutes : une URL émise avant révocation peut rester utilisable jusqu'à son expiration. Les URL ne sont pas des liens publics permanents.

## Historique et reprise de connexion

Les messages sont persistés par la fonction SQL transactionnelle `send_message`. Leur identifiant est créé avant l'envoi et réutilisé lors d'une nouvelle tentative, ce qui évite les doublons en cas de réponse réseau perdue. Le prénom des messages ordinaires est fixé côté serveur. Les messages anonymes ont réellement un auteur public nul et le libellé **Anonyme** ; la correspondance privée garantit les mêmes règles de réessai et de non-lus.

L'historique est paginé par groupes de 50, avec un curseur composé de l'horodatage exact et de l'UUID du message. Les messages partageant un horodatage ne sont ainsi pas perdus entre deux pages. Lors d'une reconnexion, l'interface parcourt autant de pages que nécessaire pour rejoindre les messages déjà chargés, y compris si plus de 50 messages ont été manqués. Les positions de lecture ne sont avancées qu'après cette réconciliation et lorsque la fin de la conversation est visible.

Supabase Realtime déclenche les mises à jour immédiates. Une réconciliation toutes les 20 secondes au premier plan, ainsi que lors du retour sur l'onglet ou du retour du réseau, récupère les événements manqués et les suppressions. Les pièces jointes plus anciennes déjà chargées voient aussi leurs URL signées renouvelées avant expiration. Aucun service worker ne met en cache les réponses confidentielles.

Les brouillons et les envois échoués restent en mémoire dans la conversation ouverte. Ils ne constituent pas une file d'envoi hors ligne durable et disparaissent si la page est rechargée ou la conversation fermée. L'historique confirmé par le serveur reste conservé.

## Messages anonymes et boîte Presse

La migration `202612060002_press_anonymous.sql` ajoute `messages.is_anonymous`, `characters.is_press`, une conversation `kind='press'` par partie et deux tables privées :

| Élément                                             | Rôle                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `app_private.message_authors`                       | Correspondance message/auteur, inaccessible aux clients et absente de Realtime                             |
| `app_private.anonymous_uploads`                     | Réservations d'images anonymes liées à l'auteur autorisé, retirées lorsque le message est validé           |
| `own_message_ids(p_ids)`                            | Renvoie uniquement les identifiants visibles appartenant à la session courante                             |
| `prepare_anonymous_upload(p_id, p_conversation_id)` | Vérifie le droit d'envoi et réserve un chemin sans identifiant de participant                              |
| `send_message(..., p_anonymous)`                    | Enregistre atomiquement le message, son auteur privé et sa pièce jointe ; impose l'anonymat dans la Presse |

Dans le groupe, l'expéditeur choisit l'envoi ordinaire ou anonyme. Un message anonyme porte `sender_id=NULL`, `sender_name='Anonyme'` et `is_anonymous=true` dans les données accessibles aux membres et dans les événements Realtime. `Message.isOwn` est calculé par l'adaptateur à partir de `own_message_ids` ; il permet de présenter les messages sortants sans publier leur auteur. Les compteurs de non-lus utilisent la correspondance privée pour exclure les propres messages de l'utilisateur.

La boîte Presse est commune aux personnages marqués **Membre de la presse** par le MJ. Elle n'est pas un échange entre joueurs : les destinataires consultent les informations reçues sans répondre.

| Accès à la boîte Presse            | Joueur sans rôle Presse | Participant affecté à un personnage Presse      | Compte MJ |
| ---------------------------------- | ----------------------- | ----------------------------------------------- | --------- |
| Voir la destination                | Oui                     | Oui                                             | Non       |
| Envoyer un texte ou une image      | Oui, toujours anonyme   | Non                                             | Non       |
| Lire ses propres envois            | Oui                     | Oui, s'il en avait avant son changement de rôle | Non       |
| Lire les envois des autres joueurs | Non                     | Oui                                             | Non       |
| Identifier un auteur anonyme       | Non                     | Non                                             | Non       |

Les fonctions `can_conversation`, `can_message` et `can_send_conversation` séparent la visibilité d'une destination, la lecture d'un message et le droit d'envoi. Le rôle Presse est calculé à partir de la fiche actuellement attribuée et d'une session active ; aucune appartenance Presse persistante ne peut conserver un ancien droit après réaffectation. Le contrôle porte aussi sur les aperçus, les horodatages récents, les non-lus, les marqueurs de lecture et les objets Storage. Un joueur ne peut donc pas obtenir le contenu ou le décompte des envois d'autrui en interrogeant les résumés.

L'anonymat concerne l'application, les API utilisateur et Realtime, y compris le compte MJ. L'opérateur ayant un accès administrateur direct au projet Supabase peut lire la correspondance dans le schéma privé. Il ne s'agit pas d'une protection contre cet opérateur. Les informations que l'auteur inclut dans le texte ou l'image peuvent aussi l'identifier.

## Rôle du personnage

La migration `202612060004_character_role.sql` ajoute `characters.role_description`, exposé comme `Character.roleDescription` dans le frontend. Ce texte facultatif, vide par défaut, accepte plusieurs lignes et au plus 2 000 caractères Unicode. Le MJ le modifie dans **Administration → Personnages → Modifier la fiche** ; la fiche affiche désormais **Rôle** à la place des champs fictifs **Sexe**, **Âge** et **Prénom**.

Les colonnes historiques `sex`, `age` et `first_name` sont conservées. Une sauvegarde ancienne qui omet `roleDescription` conserve le rôle existant ; une chaîne vide l'efface. Les données de démonstration sans ce champ s'affichent avec un rôle vide, sans réinitialisation. Le prénom réel du participant, utilisé dans les messages, et la case `characters.is_press`, qui accorde les droits Presse, ne dépendent pas de ce texte. Cette évolution utilise `save_character` et ne nécessite aucun nouveau déploiement de fonction Edge.

## Règles communes de la partie

La migration `202612060003_game_rules.sql` ajoute `games.rules`, un tableau JSON ordonné de sections `{id, title, content}`. Les anciennes et nouvelles parties commencent avec **Pitch**, **Corruption** et **Objectifs**, sans contenu inventé. Un tableau vide est conservé tel quel. Les données locales existantes reçoivent uniquement ce champ manquant, sans réinitialisation des fiches, conversations ou permissions.

Les politiques RLS de `games` autorisent la lecture au propriétaire MJ et aux participants actifs de cette partie. Le RPC `save_game_rules` réserve la modification au MJ propriétaire et remplace uniquement les règles dans une transaction. Une contrainte valide aussi les mises à jour directes : au plus 50 sections, identifiants uniques, titres non vides de 120 caractères maximum, contenus de 50 000 caractères maximum et ensemble limité à 1 Mio. Les joueurs, comptes révoqués et autres MJ ne peuvent pas les modifier.

La table `games` est déjà publiée dans Realtime : les participants reçoivent les nouvelles règles après enregistrement, sans redéploiement du frontend. `GameRules.svelte` affiche le texte avec le même assainissement Markdown que les fiches. Le brouillon du MJ reste local au composant jusqu'à son enregistrement ; un changement de partie ouvre un autre brouillon. L'éditeur transmet aussi la version initialement lue à `save_game_rules` : si les règles ont changé entre-temps, la comparaison SQL atomique refuse la sauvegarde avec un conflit, sans effacer le nouveau contenu. Le brouillon reste disponible pour être repris.

## Images et stockage

La relation `message_attachments.message_id` est unique : PostgREST renvoie donc une pièce jointe imbriquée sous forme d'objet, ou `null` si le message n'a pas d'image. L'adaptateur la transforme en tableau pour l'interface et accepte également un tableau déjà constitué. Cette normalisation évite qu'un upload réussi empêche ensuite l'affichage de l'historique. Elle conserve les erreurs API ou de signature des images au lieu de supprimer silencieusement les pièces jointes.

Les originaux JPEG, PNG et WebP sont limités à 15 Mio, décodés dans le navigateur, redimensionnés à 1 600 pixels maximum sur le plus grand côté, puis réencodés en JPEG à qualité 0,8. Cette opération retire les métadonnées des originaux. Les buckets privés acceptent au maximum 5 Mio par fichier final.

Les portraits utilisent `gameId/characterId/random.jpg`. Les pièces jointes ordinaires utilisent `conversationId/userId/messageId.jpg`. Une pièce jointe anonyme utilise `conversationId/anonymous/messageId.jpg` et le nom générique `image.jpg`. La fonction Edge `upload-anonymous-image` reçoit l'image préparée, vérifie le JWT et sa réservation avec les droits du participant, puis transfère les octets avec la clé serveur. Aucun identifiant d'auteur n'est ajouté au chemin, au nom, aux métadonnées utilisateur ou aux colonnes de propriétaire Storage. Le SQL refuse de publier une image anonyme détenue par un utilisateur. Les uploads directs vers la boîte Presse sont refusés.

Ces chemins restent stables lors des nouvelles tentatives. Une image envoyée est immuable ; les uploads utilisent `upsert=false`. La lecture d'un fichier exige le droit de lire le message associé, y compris pour la Presse. Si le transfert réussit mais que la création du message échoue définitivement, le fichier et sa réservation peuvent rester orphelins. Les anciens portraits remplacés peuvent également rester stockés. Surveillez les quotas Supabase et supprimez ces éléments inutilisés via les outils d'administration ; aucune suppression périodique automatique n'est exécutée.

## Vérification

`tests/messages.test.ts` couvre les égalités d'horodatage, la validation des curseurs et une coupure de 125 messages. `tests/images.test.ts` vérifie les limites d'import, et `tests/demo.test.ts` couvre la cohérence du parcours local, l'anonymat de présentation et les règles de la Presse. Les tests PostgreSQL ajoutent les contrôles sur les champs publics, les tables d'auteurs privées, les propriétaires Storage, les changements de rôle et les compteurs filtrés. Ces tests ne remplacent pas les tests d'intégration Storage, Auth et Realtime avec un projet Supabase réel. Le scénario `scripts/test-backend.mjs` permet cette vérification après application des quatre migrations et déploiement des trois Edge Functions.
