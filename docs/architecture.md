# Garage Map : architecture

Appli Android (Expo SDK 58, TypeScript) pour retrouver les outils, fournitures et consommables d'un garage.
Quelques utilisateurs, un appareil chacun : deux le plus souvent, une dizaine au plus. Aucun serveur, aucun appareil principal. Tout marche hors ligne.

## Modules (un seul domaine, pas de paquets séparés)

| Dossier | Rôle | Dépend de |
|---|---|---|
| `src/domain/` | Règles pures : types, analyse de texte, recherche, emplacements | rien |
| `src/storage/` | SQLite et fichiers des photos : schéma, migrations, dépôt, export/import, journal et fusion | `domain` |
| `src/sync/` | Échange entre les appareils d’un groupe : QR code, synchro automatique, trames chiffrées, protocole, adaptateurs réseau et AES | `domain`, dont les interfaces `Replica` et `GroupStore` |
| `src/update/` | Recherche d'une nouvelle version sur GitHub | `domain`, dont l'interface `Updates` |
| `src/ui/` | Composants, thème, contexte React | `domain`, dont les interfaces `Inventory`, `Synchronizer` et `AutoSync` |
| `src/app/` | Routes Expo Router, minces ; ouvre le stockage et la synchro, et les injecte dans `InventoryProvider` | `ui`, `storage`, `sync` |
| `plugins/` | Plugin de configuration Expo : ce qu'Android copie de lui-même | rien |
| `modules/local-socket/` | Module Expo local en Kotlin : sockets TCP sur le Wi-Fi et découverte DNS-SD, rien d'autre | rien |

`domain` n'importe ni React ni Expo. `storage` ne connaît que l'interface `SqlDb` : expo-sqlite dans l'appli, `node:sqlite` dans les tests. De même, le protocole de `sync` ne connaît que `ports.ts` : le module Kotlin et expo-crypto dans l'appli, `node:net` et `node:crypto` dans les tests. `src/sources.test.ts` vérifie ces dépendances.

## Dépendances

Dependabot propose une fois par mois au plus une PR pour npm et une pour les actions GitHub, plus les correctifs de sécurité. Il laisse de côté ce que le SDK Expo fixe : `npx expo install --fix` le met à jour d'un bloc. Ses PR n'ont pas accès à la clé de signature : leur APK est signé en debug, sans comparaison avec la première version, et n'est pas publié.

## Tests d'écran

`scripts/test-screens.sh appli.apk [ancienne.apk]` joue les parcours Maestro de `.maestro/` sur un émulateur ; la CI le fait à chaque changement, et rien n'est publié s'ils échouent. L'APK publiée, arm64 seule, ne démarre pas sur l'émulateur x86_64 de GitHub : ils tournent donc sur une APK x86_64 du même code. La mise à jour est vérifiée en deux fois : les données, en passant de la 1.0.18 recompilée en x86_64 à la version courante ; la signature et le numéro de version, sur les vraies APK (`scripts/check-update.sh`).

## Décisions

1. **SQLite est la seule source.** L'inventaire (quelques milliers de lignes au plus) est chargé en mémoire dans un `Snapshot` immuable, rechargé après chaque écriture. La recherche est une fonction pure sur ce `Snapshot` : pas de FTS.
2. **Journal.** Identifiants UUID, suppressions logiques (`deleted_at`), et chaque écriture ajoute dans la même transaction une ligne par champ modifié dans `change` (horloge logique hybride, appareil, entité, champ, valeur). D'un objet, seul le nom est journalisé : catégorie, dimensions et fractions en découlent et sont recalculées.
3. **Emplacement** : un objet est soit sur une étagère (`furnitureId` + `slot`), soit dans une boîte (`boxId`). Une boîte est toujours sur une étagère. Déplacer la boîte déplace donc son contenu.
4. **Lettres de meuble** : A à Z sauf M (confusion avec les filetages M6, M8). On ne peut pas prendre une lettre déjà prise, mais une fusion peut en laisser deux (décision 14). Le numéro d'étagère se compte de haut en bas à partir de 1, jusqu'à 40.
5. **Annuler** : chaque écriture renvoie une fonction d'annulation, elle-même enregistrée comme une nouvelle écriture. Elle ne remet que les champs qui ont encore la valeur écrite : ce qui a changé depuis, ici ou par une fusion, n'est pas écrasé. Elle est refusée si plus rien n'est à remettre.
6. **Sauvegarde** : export et import d'un fichier JSON versionné. L'import remplace tout, après confirmation. Tout inventaire accepté par l'appli se réimporte à l'identique : la lecture applique les mêmes règles que la saisie (`cleanName`, `completeItem`, `checkEntity`). Le fichier contient le plus grand numéro de boîte jamais attribué ; l'import garde le plus grand du fichier et de la base.
7. **Trois types d'objet** (`kind`). Un outil (`tool`) est à sa place, sorti ou prêté (38), sans stock. Une fourniture (`supply`, ce qu'on pose) et un consommable (`consumable`, ce qui s'use ou se vide) ont un état de stock et peuvent être à racheter. Le type est proposé d'après le nom ; s'il n'est pas reconnu, l'utilisateur choisit.
8. **Nombres d'un nom** : un 0 n'est pas une dimension. « a/b » est une fraction de pouce si a < b et si b vaut 2, 4, 8, 16, 32 ou 64 ; sinon ce sont deux dimensions (« 12/13 »).
9. **Clavier** : `Screen` réserve la place du clavier, `Footer` colle le bouton principal juste au-dessus. Le message de confirmation passe alors en haut de l'écran.
10. **Double appui** : tout appui qui change d'écran passe par `useGo`, qui ignore le second.

11. **Fusion** (`Replica`). Pour chaque champ, la ligne au plus grand (horloge, appareil) gagne ; les entités touchées sont recalculées depuis le journal. Associer deux appareils, c'est fusionner leurs journaux, même s'ils ont chacun un inventaire. Une fusion passe dans la file des écritures, en une transaction. Les lignes reçues sont toutes vérifiées avant : une seule ligne invalide, ou un contenant inconnu, et rien ne change.
12. **Échange par vecteur de version** : chaque téléphone donne, par appareil, la plus grande horloge qu'il connaît, et reçoit les lignes suivantes. Une réponse se fusionne d'un seul tenant : après une partie seulement, le vecteur annoncerait des lignes jamais reçues.
13. **Réparations** : après une fusion, une boîte ou un meuble supprimé d'un côté et occupé de l'autre est rétabli, et le nombre d'étagères remonte au plus grand emplacement occupé. Un objet devenu un outil d'un côté perd le stock saisi de l'autre. Ces corrections sont des lignes de journal ordinaires. Elles ne font que rétablir et agrandir les contenants, donc des appareils qui réparent chacun de leur côté finissent d'accord. Un objet supprimé reste supprimé, même modifié ailleurs.
14. **Doublons** : une lettre de meuble ou un numéro de boîte en double après une fusion n'est jamais changé en silence, car il est écrit sur une étiquette. Les deux vivent, la recherche « A1 » montre les deux étagères, la sauvegarde les accepte, et `findDuplicates` les liste. L'utilisateur départage avec `updateFurniture` ou `setBoxNumber` : une carte dans Garage et dans le bilan de la synchro y mène tant qu'il en reste.
15. **QR code** : il sert une fois par appareil à ajouter, ensuite la synchro est automatique (22 à 27). Un appareil affiche un QR code et écoute, l'autre le scanne. Le code contient la version du protocole, l'adresse sur le Wi-Fi, le port et une clé AES-256 tirée au hasard. Il ne sert qu'une fois. L'écoute s'arrête dès que le bon appareil est reconnu, en quittant l'écran ou l'appli, et au bout de 3 minutes. Après un échange interrompu, il faut un nouveau code. Le code fait une synchro complète, puis met les deux appareils dans le même groupe.
16. **Protocole** (`exchange.ts`, `link.ts`) : celui qui se connecte (`guest`) parle le premier, et l'autre (`host`) se tait tant qu'il n'a pas lu un message chiffré avec la clé. Chacun envoie sa version de protocole, un nombre au hasard, son vecteur de version et l'adresse qu'il annonce. Puis, chacun son tour, les lignes manquantes et le vecteur à jour. L'autre fusionne avant de répondre, donc les réparations repartent au tour suivant. L'échange finit quand les vecteurs sont égaux, avec un accusé, ou échoue après 10 tours. Une coupure ne laisse que des fusions entières, et recommencer suffit.
17. **Trames** : 64 Ko au plus, chacune en AES-GCM. Le sens, le numéro de trame et les deux nombres au hasard (une fois échangés) sont authentifiés : une trame rejouée, déplacée, renvoyée à son émetteur ou venue d'une autre connexion est refusée. La longueur est vérifiée avant la lecture, et rien n'est lu d'avance. Tous les membres ont la même clé et jouent les deux rôles : un inconnu pourrait donc, sans rien lire, relier une connexion à un autre membre, ou à celui qui l'a ouverte. Celui qui se connecte vérifie pour cela que l'autre annonce bien l'adresse appelée. Un début d'échange enregistré, rejoué à un autre membre, n'obtient qu'une réponse illisible : le nombre au hasard est nouveau, et rien n'est retenu avant la preuve.
18. **Inconnus sur le Wi-Fi** : une connexion a 10 secondes par message pour prouver qu'elle a la clé. Une seule en attente par adresse, 16 en tout, la plus ancienne cède la place. Un appareil sans la clé n'apprend donc rien et n'occupe qu'une place. Les membres reconnus ont chacun la leur, et n'attendent pas les uns après les autres.
19. **Module Kotlin plutôt que `react-native-tcp-socket`** : cette bibliothèque (6.4.7) est entretenue, mais reste un module de l'ancienne architecture, qui passe par la couche de compatibilité de React Native. Elle lit le réseau sans attendre que JavaScript suive, accepte les connexions sans limite et apporte du TLS inutile ici. Le module local tient en un fichier, ne lit qu'à la demande et choisit le Wi-Fi même s'il n'a pas Internet. Il porte aussi la découverte. Il donne aussi l'adresse du Wi-Fi, ce qui évite `expo-network`, dont l'adresse est celle du réseau par défaut (mobile ou VPN).
20. **Identifiant d'appareil** : la base retient l'installation (`ANDROID_ID` et date d'installation). Si elle change, la base est une copie ou une restauration par Android : elle prend un nouvel identifiant, garde son journal, quitte son groupe et oublie ses sauvegardes. La date compte autant que le téléphone : une base réinstallée sur le même téléphone peut être en retard sur ce qu'elle avait déjà envoyé, et ne le redemanderait jamais sous son ancien identifiant.
21. **Formulaire de meuble** : seuls les champs modifiés par l'utilisateur sont enregistrés, le reste suit le meuble.

22. **Groupe** (`membership.ts`) : une clé AES-256 commune à tous les membres, et rien d'autre, ni liste ni nom d'appareil. Le groupe est celui de l'appareil qui affiche le code, à défaut celui de l'appareil qui scanne, à défaut un nouveau. `host` donne sa clé ; `guest` enregistre celle qui est retenue, puis la renvoie ; `host` l'enregistre et accuse réception. Celui qui affiche n'abandonne jamais son groupe, et l'autre ne quitte le sien qu'une fois la nouvelle clé enregistrée. Une coupure laisse donc chacun dans un groupe entier, et un nouveau code finit le travail. Aucun protocole ne peut l'éviter tout à fait.
    - **Version précédente** : l'association à deux est relue comme un groupe de deux. L'entrée garde son nom, `association`.
    - **Exclure un appareil** : un membre tire une nouvelle clé, donc un nouveau groupe où il est seul, et les autres scannent son code. Ceux qui ne l'ont pas fait, l'exclu compris, continuent entre eux.
23. **Clé hors de l'inventaire** (`local.ts`) : elle est dans une seconde base, `files/local/local.db`, qu'Android ne copie pas (37). Une base SQLite et non un simple fichier : `expo-file-system` ne sait pas forcer l'écriture sur le disque, et la clé serait perdue si le téléphone s'éteignait au mauvais moment. `expo-secure-store` ajouterait une dépendance native. Si cette base ne s'ouvre pas, l'inventaire s'ouvre sans groupe. La clé n'est ni dans le journal, ni dans la sauvegarde JSON.
    - **Migration** (`moveGroup`) : jusqu'à la version 1.0.18, la clé était dans `meta`. Elle est enregistrée dans `local`, puis l'entrée de `meta` est vidée, puis `VACUUM` réécrit la base sans ses pages libérées et `wal_checkpoint(TRUNCATE)` vide le journal WAL. L'entrée vide n'est supprimée qu'à la fin : tant qu'elle est là, l'ouverture suivante recommence.
24. **Qui se connecte à qui** (`mesh.ts`) : chacun écoute, s'annonce et cherche. Dans une paire, c'est l'appareil dont l'adresse (« hôte:port ») est la plus grande, comparée comme du texte, qui se connecte : pas de connexions croisées, et rien à négocier. Un appareil ignore les adresses qu'il a lui-même annoncées. Sans adresse sur le Wi-Fi, il ne peut ni écouter ni s'annoncer, et se connecte à tous ceux qu'il trouve : c'est le cas de celui qui partage sa connexion.
25. **Découverte** (DNS-SD, `NsdManager`) : le nom annoncé contient l'adresse, le port, une empreinte de ce que l'appareil a et un numéro d'ordre, chiffrés avec la clé du groupe (`announcement.ts`), soit 61 caractères sur 63 permis. Il change à chaque annonce, et n'est que du hasard pour les autres. Il ne prouve rien, la preuve reste l'échange. Comme le nom suffit, on se passe de la résolution de service : `resolveService` est abandonné depuis Android 14 et n'en traite qu'une à la fois avant, son remplaçant n'existe pas avant. Avant Android 14, il faut un `MulticastLock`, donc `CHANGE_WIFI_MULTICAST_STATE`, accordée sans rien demander à l'utilisateur.
26. **Propagation** (`mesh.ts`) : l'empreinte résume le vecteur de version et les images qui manquent. Deux membres n'échangent que si leurs empreintes diffèrent.
    - 4 secondes après un changement (saisie, fusion ou image reçue), l'appareil annonce sa nouvelle empreinte et se connecte aux membres qui ne l'ont pas et dont l'adresse est plus petite ; les autres voient l'annonce et viennent.
    - Si un membre a déjà cette empreinte, la nouvelle vient d'ailleurs : l'appareil attend encore 5 secondes, le temps que chacun l'ait reçue directement. Ensuite, il ne reste à servir que ceux que l'auteur ne voit pas.
    - Un échange rend les empreintes égales, et seul un changement en produit une nouvelle : tout finit par se taire. Une modification coûte un échange par autre membre (2 à trois, 4 à cinq). Si les cinq modifient en même temps, une vingtaine en tout, dont la moitié à vide.
    - Une annonce reçue pendant un échange fait revoir ce membre juste après, au besoin pour rien : elle peut dire du nouveau, arrivé trop tard pour l'échange.
    - Les échanges sont indépendants et simultanés. Aucun n'en attend un autre, donc pas d'interblocage ; ils ne se croisent que dans la file des écritures.
    - Après un échec avec un membre, nouvel essai avec lui seul après 5 s, 15 s, 1 min, puis toutes les 5 min ; sa nouvelle annonce ou un changement à lui donner n'attendent pas. Un changement de Wi-Fi fait tout repartir. En arrière-plan, tout s'arrête.
    - Un membre absent, ou qui ne répond pas, n'est signalé que si on a demandé « Synchroniser maintenant ». Le problème d'un membre présent s'affiche tant qu'il est là.
    - Horloge, réseau et découverte sont injectés : les tests tournent sur de vraies connexions locales.
27. **Fusion pendant qu'on se sert de l'appli** : sous un formulaire ouvert, l'écran garde l'inventaire d'avant (`useFrozen`), donc rien ne ferme ni ne vide la saisie ; à l'enregistrement, on apprend si l'objet n'existe plus. Une fusion automatique attend que le doigt ait quitté l'écran depuis une seconde, dix secondes au plus (`quiet.ts`). Un message ne s'affiche que pour des étiquettes en double qui viennent d'apparaître.
28. **Formulaire d'objet** : seuls le nom ou le type changés sont enregistrés, en une seule écriture.

29. **Photo d'un meuble** : un seul champ journalisé, `photo`, contient l'empreinte SHA-256 de l'image, son poids, ses dimensions et ses cadres (bords en proportions, par numéro d'étagère). « Le dernier gagne » porte donc sur le tout : les cadres d'une photo ne se retrouvent jamais sur une autre. En contrepartie, deux séries de cadres tracées en même temps sur la même photo ne se mélangent pas, la dernière reste. Des cadres manquants, ou d'étagères retirées, sont tolérés.
30. **Images en fichiers**, nommées par leur empreinte, et non dans SQLite : l'écran les affiche sans faire passer les octets par JavaScript, et `Snapshot` reste léger. L'atomicité n'y perd rien, car une image absente doit de toute façon être tolérée (elle arrive après l'inventaire). L'image est écrite sous un nom provisoire, renommée, puis le champ est enregistré : au pire, un fichier de trop.
31. **Nettoyage** : seulement à l'ouverture, donc sans gêner « Annuler », qui ne survit pas à la fermeture. Un fichier est gardé si un meuble l'utilise, ou un meuble supprimé depuis moins de 90 jours, qu'une fusion peut rétablir. Il ne dépend pas de ce que les autres appareils ont reçu.
32. **Import d'une photo** (`ui/state/photo.ts`) : l'appareil photo du téléphone ou le sélecteur d'Android, par `expo-image-picker`, qui recopie les métadonnées. L'image est donc toujours redessinée par `expo-image-manipulator` : décodée en pixels, orientation appliquée, puis compressée dans un nouveau JPEG, sans position GPS. Le plus grand côté fait 1600 pixels, et l'image est réduite par paliers jusqu'à passer sous 500 Ko, sinon refusée. Les fichiers temporaires sont supprimés aussitôt, et à l'ouverture suivante s'il en reste. Si Android ferme l'appli pendant la prise de vue, un petit fichier retient le meuble et la photo est enregistrée au retour (`PhotoRecovery`).
33. **Synchro des images** (`exchangePhotos.ts`) : après l'inventaire et l'accord sur le groupe, sur la même connexion. Chacun son tour demande une à une les images que ses propres fichiers n'ont pas, et vérifie poids et empreinte. Une coupure ne touche ni l'inventaire ni le groupe ; la synchro automatique réessaie avec les mêmes délais croissants. Une image que l'autre n'a pas est passée : l'échange réussit, et elle est redemandée au prochain, à cet appareil ou à un autre. Recevoir une image change l'empreinte (26) : ceux à qui elle manque viennent la chercher.
34. **Sauvegarde, version 2** : les images y sont en base64. Il peut en manquer, si ce téléphone ne les a pas reçues. Une image dont l'empreinte est fausse fait refuser tout le fichier. La version 1 se lit toujours.
35. **Photo à l'écran** : elle remplace le dessin sur la fiche du meuble, avec un bouton par étagère dessous, pour TalkBack et pour les étagères sans cadre. Le choix d'un emplacement garde le dessin, où le contenu se déplie. Pendant le tracé, seuls les cadres touchés sont enregistrés ; si une synchro a changé la photo entre-temps, l'utilisateur choisit laquelle garder.

36. **Rappel de sauvegarde** (`domain/backup.ts`) : une carte dans Garage, sans notification, si l'inventaire a changé et que la dernière sauvegarde a plus de 30 jours, ou n'a jamais été faite et qu'il y a au moins 10 meubles, boîtes et objets. « Plus tard » la cache 7 jours.
    - **Ce qu'on sait** : `expo-sharing` rend la main de la même façon que le fichier soit enregistré, envoyé ou abandonné (le module ignore le résultat d'Android). L'appli demande donc à l'utilisateur, et ne retient la date que s'il dit oui. Les Réglages parlent de sauvegarde « confirmée ».
    - **Ce qui est retenu**, dans `local` : la date de préparation du fichier et la longueur du journal à ce moment. Le journal ne fait que s'allonger : même longueur, même inventaire. Une synchro qui apporte du nouveau compte donc comme un changement.
    - **Après une restauration**, l'inventaire est celui d'un fichier : pas de rappel avant le prochain changement. Mais ce fichier n'a pas été fait ici, ou pas maintenant : la date ne change pas.
37. **Sauvegarde automatique d'Android** (`plugins/withBackupRules.js`) : on la garde pour l'inventaire. Les règles nomment les dossiers à copier ; tout le reste est exclu, dont `files/local`, et ce qu'un module ajouterait un jour.
    - **Nuage** : seulement `files/SQLite`, la base et son journal WAL. Pas les photos : au-delà de 25 Mo, Android ne copie plus rien du tout.
    - **Transfert direct** vers un nouveau téléphone : la base et `files/photos`.
    - **Trois fichiers** : `data_extraction_rules` pour Android 12 et plus, `full_backup_content` avant, en deux versions. `requireFlags`, qui réserve les photos au transfert direct, n'existe que depuis Android 9 ; avant, cet attribut fait échouer toute la sauvegarde.
    - **Base copiée au repos** : Android arrête l'appli avant de copier ses fichiers (mode « restreint »). Depuis Android 16 ce n'est plus garanti, d'où la propriété `PROPERTY_USE_RESTRICTED_BACKUP_MODE` dans le manifeste. Elle pourrait disparaître d'une version future d'Android.

38. **Prêts** (`domain/loan.ts`) : outils seulement. Une fourniture ou un consommable qu'on donne ne revient pas.
    - **Un seul champ journalisé**, `isOut`, celui d'avant : `false`, ou `{to, since}`, à qui (vide si l'outil est sorti sans être prêté) et depuis quand. « Le dernier gagne » porte sur le tout : jamais le nom de l'un avec la date de l'autre, ni un outil rangé mais encore prêté. Un champ à part aurait permis le second cas, face aux lignes déjà écrites.
    - **Date** : l'heure de l'appareil qui prête. Changer d'emprunteur en donne une nouvelle, redire la même chose la garde.
    - **Outils sortis avant les prêts** : `true` reste valable, dans le journal comme dans la base, et veut dire « date inconnue ». L'heure de la ligne du journal ne la remplace pas : après une restauration, ce serait celle de la restauration.
    - **Noms proposés** : les cinq derniers du journal, car un outil rangé ne dit plus à qui il a été prêté.
    - **Recherche** : un outil trouvé seulement par son emprunteur vient en dernier, dans un groupe à part. Le reste des résultats ne change pas.
    - **Versions d'avant** : elles refuseraient toute synchro contenant un prêt, d'où une nouvelle version du protocole (5). Chacun garde ses changements, et tout se rejoint une fois les appareils à jour. La sauvegarde passe en version 3 ; les versions 1 et 2 se lisent toujours.
39. **Partager la liste à racheter** : `Share` de React Native envoie un texte simple (`shoppingText`), sans fichier ni dépendance.
40. **Étiquettes des boîtes** (`domain/boxCode.ts`) : le QR code contient `garagemap://boite/<identifiant de la boîte>`, et rien d'autre. **Ce format est figé** : des étiquettes sont collées pour des années, et toute version future doit le lire. Un test le fixe.
    - **Identifiant seul** : il ne change jamais, et il est le même sur tous les appareils du groupe et après une restauration. Numéro, nom et emplacement sont lus dans l'inventaire au moment du scan. Ce qui est imprimé en clair, lui, peut vieillir.
    - **Pas de numéro de version** : un autre format prendrait un autre mot que `boite`. Une version de l'appli qui ne le connaît pas dit que l'étiquette ne se lit pas et propose de mettre l'appli à jour.
    - **Une adresse, en minuscules** : l'appareil photo d'Android peut ainsi ouvrir l'appli. En majuscules, le QR code serait un peu moins dense, mais Android ne reconnaîtrait pas le schéma.
    - **Lien venu d'une autre appli** (`app/+native-intent.ts`) : seul celui d'une boîte est accepté, et il ne fait qu'afficher. Les autres écrans ne s'ouvrent plus de l'extérieur.
    - **Code sans boîte** : une boîte supprimée reste dans la base, donc l'appli peut le dire, avec son nom. Un identifiant jamais vu vient d'un autre inventaire ou d'un appareil pas encore synchronisé : rien ne permet de les distinguer.
41. **Planche à imprimer** (`ui/stickers.ts`) : une page HTML confiée à `expo-print`, qui ouvre l'écran d'impression d'Android ; on peut aussi y enregistrer un PDF. Tout se fait hors ligne. `expo-print` n'ajoute rien au manifeste.
    - **Taille** : 12 étiquettes de 94 × 42 mm par feuille A4. Le QR code fait 34 mm avec sa marge, 28 mm sans, et chaque module 0,75 mm : lisible à une trentaine de centimètres, avec de la réserve si l'imprimante réduit un peu. La correction Q tolère un quart de surface abîmée.
    - **Réglages du téléphone** : la taille du texte d'Android agrandirait aussi la planche. `textZoom: 100` l'évite ; le code Android d'`expo-print` le lit, même si le type de `printAsync` ne le dit pas.
42. **Écran d'accueil** : la recherche d'abord, puis trois raccourcis (scanner, ajouter, prêter), ce qui reste à faire et les objets consultés récemment.
    - **Objets récents** : dans la base locale (`storage/local.ts`), donc ni synchronisés, ni copiés par Android, ni dans le fichier de sauvegarde : ce qu'on cherche ne regarde que cet appareil.
    - **Prêter** (`LendScreen`) : ne propose que les outils pas encore prêtés, et la même recherche que l'accueil. Prêter depuis l'étagère reste possible.
43. **Projets** (`project.ts`) : un projet a des étapes (avec un seul niveau de sous-étapes) et des besoins. Ce sont trois entités du journal, et non un seul bloc : deux appareils peuvent cocher chacun une étape sans s'écraser.
    - **Ce qui manque** : pour un objet de l'inventaire, son stock et son prêt font foi, l'état du besoin n'est pas lu. Un outil seulement sorti ne manque pas : il est sans doute déjà sur le chantier. Les quantités sont du texte, car l'inventaire ne compte pas les pièces.
    - **Courses** : un besoin hors inventaire marqué « À racheter » s'ajoute à la liste tant que son projet est en cours. Un objet de l'inventaire y est par son stock, avec le nom des projets qui en ont besoin.
    - **Suppression** : seule la ligne du projet, ou de l'étape, est supprimée, et `load` cache son contenu. L'annuler remet donc tout, même ce qu'un autre appareil a ajouté entre-temps. L'import, lui, supprime aussi ce contenu caché.
    - **Objet supprimé** : le besoin garde son nom et redevient « pas dans le garage ».
    - **Ordre des étapes** : une position à virgule, comme les meubles. À position égale après une fusion, l'identifiant départage de la même façon partout.
    - **Versions** : protocole 6 et sauvegarde 4. Un appareil pas à jour refuse l'échange et le fichier ; les sauvegardes plus anciennes se lisent toujours.
44. **Mise à jour** (`domain/release.ts`, `src/update/`) : l'appli lit la dernière version publiée sur GitHub, à l'ouverture puis au plus toutes les 6 heures. C'est sa seule demande à Internet. Sans connexion, elle ne dit rien.
    - **Installation** : « Télécharger » ouvre l'adresse de l'APK dans le navigateur, et Android propose de l'installer. L'installer depuis l'appli demanderait la permission `REQUEST_INSTALL_PACKAGES`, pour un ou deux appuis de moins.
    - **Confiance** : seule l'adresse de l'APK de ce dépôt est acceptée, et Android refuse une APK signée avec une autre clé.
    - **« Plus tard »** n'est pas enregistré : la carte revient à l'ouverture suivante, car des appareils de versions différentes peuvent ne plus se synchroniser.
    - **Compilation à la main** (version x.y.0) : pas de recherche automatique. Les parcours d'émulateur ne dépendent donc pas du réseau.

## Limites des prêts

- **Nom mal écrit** : le corriger redonne la date du jour. Il reste parmi les noms proposés jusqu'à ce que cinq autres aient servi.
- **Noms gardés** : comme tout le journal, les noms des emprunteurs ne s'effacent pas, et sont donnés aux autres appareils du groupe.
- **Heure fausse** sur l'appareil qui prête : la date affichée l'est aussi.

## Limites des photos

- **Essais sur Android** : prise de vue, galerie, réencodage, fichiers et tracé au doigt ne sont vérifiables que sur téléphone.
- **Restaurer une sauvegarde d'avant les photos** les retire, sur tous les téléphones après la synchro, comme pour le reste de l'inventaire.
- **Taille** : 20 photos font au plus 10 Mo, soit 14 Mo dans la sauvegarde, préparée en mémoire. Les Réglages annoncent ce poids. Elles ne sont pas dans la copie d'Android sur Internet (37) : après une telle restauration, elles reviennent par la synchro ou par un fichier de sauvegarde.
- **Image abîmée sur le disque** : elle n'est repérée, puis redemandée, que lorsqu'on la lit pour l'envoyer ou la sauvegarder. En attendant, le dessin la remplace.
- **Android 9 et avant** : la prise de vue demande aussi l'accès au stockage, exigé par `expo-image-picker`.

## Limites des étiquettes

- **Essais sur Android** : le scan, l'écran d'impression et le rendu de la planche par la WebView ne sont vérifiables que sur téléphone. La planche a été vérifiée avec Chromium.
- **Appareil photo d'Android** : selon le téléphone, il propose d'ouvrir l'appli ou n'affiche que le texte du code. Le scan depuis l'appli ne dépend pas de lui.
- **Nom long** : coupé à trois lignes sur l'étiquette.
- **Feuille entamée** : l'impression commence toujours en haut à gauche.

## Limites de la fusion

- **Téléphone réglé dans le futur** : ses changements gagnent sur ceux faits en parallèle, même plus tard, jusqu'à la synchro. Ensuite l'horloge de l'autre repart après la sienne, et le dernier changement gagne à nouveau. En contrepartie, l'heure des deux journaux reste dans le futur : entre deux synchros, un conflit se joue au nombre d'écritures, plus à l'heure. Seule une horloge au-delà de l'an 5138 est refusée.
- **Import d'une sauvegarde** : ses lignes sont des écritures comme les autres. À la synchro, l'autre téléphone revient lui aussi à la sauvegarde, sauf pour ce que le premier ne connaissait pas encore à l'import et pour les champs modifiés ailleurs avec une horloge plus grande.
- **Réparation de trop** : si une synchro a lieu entre deux changements liés, une boîte peut être rétablie puis se retrouver vide. Rien n'est perdu, elle se supprime à la main.
- **Annuler une suppression ou un changement de lettre ou de numéro** est refusé si un autre meuble ou une autre boîte porte la même étiquette, même si le doublon existait avant.

## Limites de la synchro

- **Essais sur Android** : le protocole est testé avec Node sur de vraies connexions TCP locales. Le module Kotlin, la découverte, l'appareil photo et l'AES d'Android ne peuvent l'être que sur téléphone.
- **Wi-Fi qui isole les appareils** (réseau invité, certains hôtels) : la connexion échoue, avec un message. Repli : un partage de connexion, où celui qui partage scanne et l'autre affiche le code, car un téléphone ne trouve pas son adresse sur son propre partage.
- **Appareil malveillant avec beaucoup d'adresses** sur le Wi-Fi : il peut encore gêner la connexion, sans rien lire ni écrire.
- **Qui voit le QR code a la clé** : il pourrait se synchroniser à la place de l'autre appareil, pendant 3 minutes et une seule fois. Il entrerait alors dans le groupe.
- **`targetSdkVersion` 37** : avec 36, même sur Android 17, Android accorde d'office `ACCESS_LOCAL_NETWORK` à toute appli qui a `INTERNET`, et [sa documentation](https://developer.android.com/privacy-and-security/local-network-permission) demande de ne pas la déclarer ni la demander avant 37. À partir de 37, sur Android 17 et plus, elle est refusée tant que l'utilisateur ne l'a pas donnée, même après une simple mise à jour. `modules/local-socket/localNetwork.test.ts` échoue si la cible passe à 37 sans elle. Il faudra alors :
    - **La déclarer** dans le manifeste de `modules/local-socket`.
    - **La demander** par `PermissionsAndroid`, seulement si `Platform.Version` est au moins 37, avant d'ouvrir la synchro automatique (`AutoSyncHost`, si l'appareil a un groupe) et avant d'afficher ou de scanner un code. Elle est dans le groupe « Appareils à proximité » : Android ne redemande rien si une autre autorisation du groupe est déjà donnée, et l'appli n'en a aucune.
    - **Dire son refus** par un message qui mène aux réglages d'Android, et la relire à chaque retour dans l'appli, car elle peut être retirée. Sans cela, le refus ressemble à une panne de Wi-Fi : une connexion sortante finit en général par expirer, une connexion entrante n'arrive jamais alors que l'écoute semble ouverte, et `NsdManager` refuse la recherche (`FAILURE_PERMISSION_DENIED`) ; l'annonce exige elle aussi l'autorisation.
    - **Ne pas compter sur le sélecteur d'Android** (`FLAG_SHOW_PICKER`), qui évite l'autorisation : l'utilisateur y choisit un appareil à la main, alors que chaque membre s'annonce, écoute et trouve les autres tout seul.
- **Ce qu'un inconnu voit sur le Wi-Fi** : qu'un appareil se sert de Garage Map (`_garagemap._tcp`), à quelle adresse et sur quel port, et quand il se synchronise. Le nom d'hôte de l'annonce est choisi par Android.
- **Découverte bloquée** : certains Wi-Fi laissent passer les connexions mais pas les annonces. La synchro automatique ne trouve alors rien ; le QR code marche encore.
- **Partage de connexion** : la synchro automatique suppose que celui qui partage reçoit les annonces des autres sur son propre partage, ce qui dépend du téléphone.
- **Membre parti** : les autres ne sont pas prévenus. Il leur paraît seulement absent.
- **Appareil perdu ou vendu** : il garde la clé et l'inventaire qu'il a déjà. Il faut changer la clé, puis faire scanner chaque appareil à garder. Un appareil resté à l'ancienne clé, qui synchronise encore avec l'exclu, apporte ce qu'il en a reçu quand il scanne à son tour.
- **Retour à l'ancienne clé** : après un changement de clé, scanner le code d'un appareil resté à l'ancienne ramène dans l'ancien groupe, puisque celui qui scanne rejoint celui qui affiche. L'écran le dit.
- **« Dernière synchro »** : c'est la dernière fois qu'un membre avait le même inventaire, après un échange ou d'après son annonce. Android peut montrer quelques minutes l'annonce d'un appareil parti sans prévenir.
- **Annonce perdue** par le Wi-Fi : l'appareil qui devait venir ne sait pas qu'il y a du nouveau. La modification suivante, un relais, « Synchroniser maintenant » ou le retour dans l'appli rattrapent.
- **Versions différentes** : un appareil resté à la version 1.0.18 et un plus récent se voient, mais refusent d'échanger et demandent la mise à jour. Il faut tous les mettre à jour.
- **Clé déjà copiée par Android** : jusqu'à la version 1.0.18, la clé était dans la base copiée sur Internet. La copie suivante remplace l'ancienne ; « Changer la clé » rend celle-ci inutile.
- **Clé effacée** : elle l'est des fichiers de SQLite, pas forcément de la mémoire physique du téléphone.
- **Liste qui bouge** : une fusion peut encore décaler une liste qu'on lit sans la toucher, ou qu'on fait défiler longtemps d'un même geste.
- **Photos pas encore reçues** au moment d'une sauvegarde : elles n'y sont pas, et leur arrivée ne compte pas comme un changement pour le rappel.
- **Base copiée avant cette version** : la première ouverture ne peut pas savoir que c'est une copie.
- **Dernier numéro de boîte d'une sauvegarde** : le numéro d'une boîte supprimée, connu seulement par le fichier importé, n'est pas transmis aux autres appareils.
