# Données, sessions et synchronisation

## Sélection du mode

`src/lib/repository.ts` expose une interface commune aux composants. Le mode Supabase utilise `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. Ces deux valeurs sont publiques ; les règles PostgreSQL et Storage constituent la frontière de sécurité.

La démonstration est activée par `VITE_DEMO_MODE=true`, ou pendant `vite dev` si la configuration Supabase est absente. Une compilation de production sans configuration ne bascule jamais automatiquement en démonstration : elle affiche une erreur de configuration. Avec `VITE_DEMO_MODE=false`, le module de données fictives est éliminé du bundle de production. Les neuf portraits de remplacement restent des fichiers publics génériques et ne contiennent aucune donnée de partie.

En démonstration, les données sont conservées dans `localStorage` sous `entracte.demo.v1` et l'identité dans `sessionStorage` sous `entracte.demo.session`. Plusieurs onglets peuvent donc utiliser des rôles différents et partager leurs modifications via `BroadcastChannel` et l'événement `storage`. Il s'agit d'une simulation locale, sans authentification sécurisée ni échanges entre appareils. Le stockage navigateur peut saturer si de nombreuses images sont ajoutées.

## Sessions et confidentialité

La connexion de production échange le code avec une Edge Function, puis installe une véritable session Supabase Auth. Le SDK conserve cette session et renouvelle ses jetons, y compris après fermeture et réouverture du navigateur. Les rôles proviennent des lignes protégées de la base ; aucune permission n'est lue depuis des métadonnées modifiables par le joueur.

La révocation et la régénération d'un code invalident l'accès aux données des anciennes sessions côté base. `load()` lève `AccessExpiredError` dès qu'aucune identité active ne peut être retrouvée ; l'interface peut alors retirer son instantané en mémoire. Un échec réseau temporaire est traité séparément et n'efface pas la session persistante. L'application n'enregistre pas les fiches ni l'historique de production dans un cache hors ligne.

Une information déjà lue, copiée, photographiée ou téléchargée ne peut pas être retirée de l'appareil d'un participant. Les URL signées des images expirent après cinq minutes : une URL émise avant révocation peut rester utilisable jusqu'à son expiration. Les URL ne sont pas des liens publics permanents.

## Historique et reprise de connexion

Les messages sont persistés par la fonction SQL transactionnelle `send_message`. Leur identifiant est créé avant l'envoi et réutilisé lors d'une nouvelle tentative, ce qui évite les doublons en cas de réponse réseau perdue. Le prénom de l'expéditeur est fixé côté serveur.

L'historique est paginé par groupes de 50, avec un curseur composé de l'horodatage exact et de l'UUID du message. Les messages partageant un horodatage ne sont ainsi pas perdus entre deux pages. Lors d'une reconnexion, l'interface parcourt autant de pages que nécessaire pour rejoindre les messages déjà chargés, y compris si plus de 50 messages ont été manqués. Les positions de lecture ne sont avancées qu'après cette réconciliation et lorsque la fin de la conversation est visible.

Supabase Realtime déclenche les mises à jour immédiates. Une réconciliation toutes les 20 secondes au premier plan, ainsi que lors du retour sur l'onglet ou du retour du réseau, récupère les événements manqués et les suppressions. Les pièces jointes plus anciennes déjà chargées voient aussi leurs URL signées renouvelées avant expiration. Aucun service worker ne met en cache les réponses confidentielles.

Les brouillons et les envois échoués restent en mémoire dans la conversation ouverte. Ils ne constituent pas une file d'envoi hors ligne durable et disparaissent si la page est rechargée ou la conversation fermée. L'historique confirmé par le serveur reste conservé.

## Images et stockage

Les originaux JPEG, PNG et WebP sont limités à 15 Mio, décodés dans le navigateur, redimensionnés à 1 600 pixels maximum sur le plus grand côté, puis réencodés en JPEG à qualité 0,8. Cette opération retire les métadonnées des originaux. Les buckets privés acceptent au maximum 5 Mio par fichier final.

Les portraits utilisent `gameId/characterId/random.jpg`. Les pièces jointes utilisent `conversationId/userId/messageId.jpg`, ce qui rend leur chemin stable lors des nouvelles tentatives. Une image envoyée est immuable. Si le transfert réussit mais que la création du message échoue définitivement, le fichier peut rester orphelin. Les anciens portraits remplacés peuvent également rester stockés. Surveillez les quotas Supabase et supprimez ces fichiers inutilisés via les outils d'administration ; aucune suppression périodique automatique n'est exécutée.

## Vérification

`tests/messages.test.ts` couvre les égalités d'horodatage, la validation des curseurs et une coupure de 125 messages. `tests/images.test.ts` vérifie les limites d'import, et `tests/demo.test.ts` couvre la cohérence du parcours local. Ces tests ne remplacent pas les tests d'intégration PostgreSQL/RLS, Storage, Auth et Realtime avec un projet Supabase réel. Le scénario `scripts/test-backend.mjs` permet cette vérification une fois les variables de test renseignées.
