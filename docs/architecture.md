# Garage Map : architecture

Appli Android (Expo SDK 58, TypeScript) pour retrouver les outils, fournitures et consommables d'un garage.
Deux utilisateurs, un téléphone chacun. Aucun serveur. Tout marche hors ligne.

## Modules (un seul domaine, pas de paquets séparés)

| Dossier | Rôle | Dépend de |
|---|---|---|
| `src/domain/` | Règles pures : types, analyse de texte, recherche, emplacements | rien |
| `src/storage/` | SQLite : schéma, migrations, dépôt, export/import, journal et fusion | `domain` |
| `src/sync/` | Échange entre deux téléphones : QR code, synchro automatique, trames chiffrées, protocole, adaptateurs réseau et AES | `domain`, dont les interfaces `Replica` et `AssociationStore` |
| `src/ui/` | Composants, thème, contexte React | `domain`, dont les interfaces `Inventory`, `Synchronizer` et `AutoSync` |
| `src/app/` | Routes Expo Router, minces ; ouvre le stockage et la synchro, et les injecte dans `InventoryProvider` | `ui`, `storage`, `sync` |
| `modules/local-socket/` | Module Expo local en Kotlin : sockets TCP sur le Wi-Fi et découverte DNS-SD, rien d'autre | rien |

`domain` n'importe ni React ni Expo. `storage` ne connaît que l'interface `SqlDb` : expo-sqlite dans l'appli, `node:sqlite` dans les tests. De même, le protocole de `sync` ne connaît que `ports.ts` : le module Kotlin et expo-crypto dans l'appli, `node:net` et `node:crypto` dans les tests. `src/sources.test.ts` vérifie ces dépendances.

## Décisions

1. **SQLite est la seule source.** L'inventaire (quelques milliers de lignes au plus) est chargé en mémoire dans un `Snapshot` immuable, rechargé après chaque écriture. La recherche est une fonction pure sur ce `Snapshot` : pas de FTS.
2. **Journal.** Identifiants UUID, suppressions logiques (`deleted_at`), et chaque écriture ajoute dans la même transaction une ligne par champ modifié dans `change` (horloge logique hybride, appareil, entité, champ, valeur). D'un objet, seul le nom est journalisé : catégorie, dimensions et fractions en découlent et sont recalculées.
3. **Emplacement** : un objet est soit sur une étagère (`furnitureId` + `slot`), soit dans une boîte (`boxId`). Une boîte est toujours sur une étagère. Déplacer la boîte déplace donc son contenu.
4. **Lettres de meuble** : A à Z sauf M (confusion avec les filetages M6, M8). On ne peut pas prendre une lettre déjà prise, mais une fusion peut en laisser deux (décision 14). Le numéro d'étagère se compte de haut en bas à partir de 1, jusqu'à 40.
5. **Annuler** : chaque écriture renvoie une fonction d'annulation, elle-même enregistrée comme une nouvelle écriture. Elle ne remet que les champs qui ont encore la valeur écrite : ce qui a changé depuis, ici ou par une fusion, n'est pas écrasé. Elle est refusée si plus rien n'est à remettre.
6. **Sauvegarde** : export et import d'un fichier JSON versionné. L'import remplace tout, après confirmation. Tout inventaire accepté par l'appli se réimporte à l'identique : la lecture applique les mêmes règles que la saisie (`cleanName`, `completeItem`, `checkEntity`). Le fichier contient le plus grand numéro de boîte jamais attribué ; l'import garde le plus grand du fichier et de la base.
7. **Trois types d'objet** (`kind`). Un outil (`tool`) est à sa place ou sorti, sans stock. Une fourniture (`supply`, ce qu'on pose) et un consommable (`consumable`, ce qui s'use ou se vide) ont un état de stock et peuvent être à racheter. Le type est proposé d'après le nom ; s'il n'est pas reconnu, l'utilisateur choisit.
8. **Nombres d'un nom** : un 0 n'est pas une dimension. « a/b » est une fraction de pouce si a < b et si b vaut 2, 4, 8, 16, 32 ou 64 ; sinon ce sont deux dimensions (« 12/13 »).
9. **Clavier** : `Screen` réserve la place du clavier, `Footer` colle le bouton principal juste au-dessus. Le message de confirmation passe alors en haut de l'écran.
10. **Double appui** : tout appui qui change d'écran passe par `useGo`, qui ignore le second.

11. **Fusion** (`Replica`). Pour chaque champ, la ligne au plus grand (horloge, appareil) gagne ; les entités touchées sont recalculées depuis le journal. Associer deux téléphones, c'est fusionner leurs journaux, même s'ils ont chacun un inventaire. Une fusion passe dans la file des écritures, en une transaction. Les lignes reçues sont toutes vérifiées avant : une seule ligne invalide, ou un contenant inconnu, et rien ne change.
12. **Échange par vecteur de version** : chaque téléphone donne, par appareil, la plus grande horloge qu'il connaît, et reçoit les lignes suivantes. Une réponse se fusionne d'un seul tenant : après une partie seulement, le vecteur annoncerait des lignes jamais reçues.
13. **Réparations** : après une fusion, une boîte ou un meuble supprimé d'un côté et occupé de l'autre est rétabli, et le nombre d'étagères remonte au plus grand emplacement occupé. Un objet devenu un outil d'un côté perd le stock saisi de l'autre. Ces corrections sont des lignes de journal ordinaires. Elles ne font que rétablir et agrandir les contenants, donc deux téléphones qui réparent chacun de leur côté finissent d'accord. Un objet supprimé reste supprimé, même modifié ailleurs.
14. **Doublons** : une lettre de meuble ou un numéro de boîte en double après une fusion n'est jamais changé en silence, car il est écrit sur une étiquette. Les deux vivent, la recherche « A1 » montre les deux étagères, la sauvegarde les accepte, et `findDuplicates` les liste. L'utilisateur départage avec `updateFurniture` ou `setBoxNumber` : une carte dans Garage et dans le bilan de la synchro y mène tant qu'il en reste.
15. **Association par QR code** : il sert une fois, ensuite la synchro est automatique (22 à 27). Un téléphone affiche un QR code et écoute, l'autre le scanne. Le code contient la version du protocole, l'adresse sur le Wi-Fi, le port et une clé AES-256 tirée au hasard. Il ne sert qu'une fois. L'écoute s'arrête dès que le bon téléphone est reconnu, en quittant l'écran ou l'appli, et au bout de 3 minutes. Après un échange interrompu, il faut un nouveau code. Le code fait une synchro complète, puis associe les deux téléphones à la place d'une éventuelle association d'avant.
16. **Protocole** (`exchange.ts`, `link.ts`) : celui qui se connecte parle le premier, et l'autre se tait tant qu'il n'a pas lu un message chiffré avec la clé. Chacun envoie sa version de protocole, un nombre au hasard et son vecteur de version. Puis, chacun son tour, les lignes manquantes et le vecteur à jour. L'autre fusionne avant de répondre, donc les réparations repartent au tour suivant. L'échange finit quand les vecteurs sont égaux, avec un accusé, ou échoue après 10 tours. Une coupure ne laisse que des fusions entières, et recommencer suffit.
17. **Trames** : 64 Ko au plus, chacune en AES-GCM. Le sens, le numéro de trame et les deux nombres au hasard (une fois échangés) sont authentifiés : une trame rejouée, déplacée, renvoyée à son émetteur ou venue d'une autre connexion est refusée. La longueur est vérifiée avant la lecture, et rien n'est lu d'avance.
18. **Inconnus sur le Wi-Fi** : une connexion a 10 secondes par message pour prouver qu'elle a la clé. Une seule en attente par adresse, 16 en tout, la plus ancienne cède la place. Un appareil sans la clé n'apprend donc rien et n'occupe qu'une place.
19. **Module Kotlin plutôt que `react-native-tcp-socket`** : cette bibliothèque (6.4.7) est entretenue, mais reste un module de l'ancienne architecture, qui passe par la couche de compatibilité de React Native. Elle lit le réseau sans attendre que JavaScript suive, accepte les connexions sans limite et apporte du TLS inutile ici. Le module local tient en un fichier, ne lit qu'à la demande et choisit le Wi-Fi même s'il n'a pas Internet. Il porte aussi la découverte. Il donne aussi l'adresse du Wi-Fi, ce qui évite `expo-network`, dont l'adresse est celle du réseau par défaut (mobile ou VPN).
20. **Identifiant d'appareil** : la base retient l'installation (`ANDROID_ID` et date d'installation). Si elle change, la base est une copie ou une restauration par Android : elle prend un nouvel identifiant, garde son journal et oublie l'autre téléphone. La date compte autant que le téléphone : une base réinstallée sur le même téléphone peut être en retard sur ce qu'elle avait déjà envoyé, et ne le redemanderait jamais sous son ancien identifiant.
21. **Formulaire de meuble** : seuls les champs modifiés par l'utilisateur sont enregistrés, le reste suit le meuble.

22. **Clé d'association** : à la fin de l'échange lancé par QR code, celui qui a scanné tire une clé AES-256 au hasard, l'enregistre et l'envoie avec son dernier message. L'autre l'enregistre, puis accuse réception. Sans accusé, celui qui a scanné affiche un échec. Une coupure entre les deux peut laisser un seul téléphone associé, et aucun protocole ne peut l'éviter tout à fait ; un nouveau code répare. Il n'y a pas d'identifiant d'association : la clé suffit à se reconnaître.
23. **Clé dans la base, pas dans `expo-secure-store`** : elle est dans la table `meta`, à côté de l'inventaire qu'elle protège ; qui lit l'une lit l'autre. La base sait déjà si elle est une copie (20) et l'oublie alors dans la même transaction. `expo-secure-store` ajouterait une dépendance native et un second stockage à garder d'accord. La clé n'est ni dans le journal, ni dans la sauvegarde JSON.
24. **Rôles fixes** : celui qui avait affiché le code écoute et s'annonce, celui qui l'avait scanné cherche et se connecte. Une seule connexion, sans départage à négocier. Quand celui qui écoute a une modification à envoyer, il renouvelle son annonce, et l'autre revient.
25. **Découverte** (DNS-SD, `NsdManager`) : le nom annoncé est l'adresse et le port, chiffrés avec la clé de l'association (`announcement.ts`). Il change à chaque annonce, et n'est que du hasard pour les autres. Il ne prouve rien, la preuve reste l'échange. Comme le nom suffit, on se passe de la résolution de service : `resolveService` est abandonné depuis Android 14 et n'en traite qu'une à la fois avant, son remplaçant n'existe pas avant. Avant Android 14, il faut un `MulticastLock`, donc `CHANGE_WIFI_MULTICAST_STATE`, accordée sans rien demander à l'utilisateur.
26. **Déclenchement** (`autoSync.ts`) : dès que les deux applis au premier plan se voient, puis 4 secondes après une modification, celles faites entre-temps partant ensemble. Une fusion ne relance rien : on compare le vecteur de version à celui du dernier échange. Après un échec, nouvel essai après 5 s, 15 s, 1 min, puis toutes les 5 min ; un changement de Wi-Fi ou une nouvelle annonce n'attendent pas. En arrière-plan, tout s'arrête. Horloge, réseau et découverte sont injectés : les tests tournent sur de vraies connexions locales.
27. **Fusion pendant qu'on se sert de l'appli** : sous un formulaire ouvert, l'écran garde l'inventaire d'avant (`useFrozen`), donc rien ne ferme ni ne vide la saisie ; à l'enregistrement, on apprend si l'objet n'existe plus. Une fusion automatique attend que le doigt ait quitté l'écran depuis une seconde, dix secondes au plus (`quiet.ts`). Un message ne s'affiche que pour des étiquettes en double qui viennent d'apparaître.
28. **Formulaire d'objet** : seuls le nom ou le type changés sont enregistrés, en une seule écriture.

## Limites de la fusion

- **Téléphone réglé dans le futur** : ses changements gagnent sur ceux faits en parallèle, même plus tard, jusqu'à la synchro. Ensuite l'horloge de l'autre repart après la sienne, et le dernier changement gagne à nouveau. En contrepartie, l'heure des deux journaux reste dans le futur : entre deux synchros, un conflit se joue au nombre d'écritures, plus à l'heure. Seule une horloge au-delà de l'an 5138 est refusée.
- **Import d'une sauvegarde** : ses lignes sont des écritures comme les autres. À la synchro, l'autre téléphone revient lui aussi à la sauvegarde, sauf pour ce que le premier ne connaissait pas encore à l'import et pour les champs modifiés ailleurs avec une horloge plus grande.
- **Réparation de trop** : si une synchro a lieu entre deux changements liés, une boîte peut être rétablie puis se retrouver vide. Rien n'est perdu, elle se supprime à la main.
- **Annuler une suppression ou un changement de lettre ou de numéro** est refusé si un autre meuble ou une autre boîte porte la même étiquette, même si le doublon existait avant.

## Limites de la synchro

- **Essais sur Android** : le protocole est testé avec Node sur de vraies connexions TCP locales. Le module Kotlin, la découverte, l'appareil photo et l'AES d'Android ne peuvent l'être que sur téléphone.
- **Wi-Fi qui isole les appareils** (réseau invité, certains hôtels) : la connexion échoue, avec un message. Repli : un partage de connexion, où celui qui partage scanne et l'autre affiche le code, car un téléphone ne trouve pas son adresse sur son propre partage.
- **Appareil malveillant avec beaucoup d'adresses** sur le Wi-Fi : il peut encore gêner la connexion, sans rien lire ni écrire.
- **Qui voit le QR code a la clé** : il pourrait se synchroniser à la place de l'autre téléphone, pendant 3 minutes et une seule fois.
- **`targetSdkVersion` 37** : il faudra alors demander l'autorisation `ACCESS_LOCAL_NETWORK` pour parler au réseau local. Avec 36, Android l'accorde d'office.
- **Ce qu'un inconnu voit sur le Wi-Fi** : qu'un appareil se sert de Garage Map (`_garagemap._tcp`), à quelle adresse et sur quel port, et quand il se synchronise. Le nom d'hôte de l'annonce est choisi par Android.
- **Découverte bloquée** : certains Wi-Fi laissent passer les connexions mais pas les annonces. La synchro automatique ne trouve alors rien ; le QR code marche encore.
- **Partage de connexion** : celui qui partage doit être celui qui a scanné, car lui ne peut pas s'annoncer. Sinon, il faut associer à nouveau dans l'autre sens.
- **Oubli d'un seul côté** : l'autre téléphone n'est pas prévenu. Il se croit associé, ne trouve personne, et ne le dit que si on demande « Synchroniser maintenant ».
- **Téléphone perdu ou vendu** : il garde la clé. Il faut oublier l'association, ou en faire une nouvelle, sur le téléphone restant.
- **Sauvegarde automatique d'Android** : elle peut copier la base, donc la clé. La base restaurée l'oublie à la première ouverture.
- **Liste qui bouge** : une fusion peut encore décaler une liste qu'on lit sans la toucher, ou qu'on fait défiler longtemps d'un même geste.
- **Base copiée avant cette version** : la première ouverture ne peut pas savoir que c'est une copie.
- **Dernier numéro de boîte d'une sauvegarde** : le numéro d'une boîte supprimée, connu seulement par le fichier importé, n'est pas transmis à l'autre téléphone.
