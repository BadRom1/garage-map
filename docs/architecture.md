# Garage Map : architecture

Appli Android (Expo SDK 58, TypeScript) pour retrouver les outils, fournitures et consommables d'un garage.
Deux utilisateurs, un téléphone chacun. Aucun serveur. Tout marche hors ligne.

## Modules (un seul domaine, pas de paquets séparés)

| Dossier | Rôle | Dépend de |
|---|---|---|
| `src/domain/` | Règles pures : types, analyse de texte, recherche, emplacements | rien |
| `src/storage/` | SQLite : schéma, migrations, dépôt, export/import, journal et fusion | `domain` |
| `src/ui/` | Composants, thème, contexte React | `domain`, dont l'interface `Inventory` (la synchro aura `Replica`) |
| `src/app/` | Routes Expo Router, minces ; ouvre le stockage et l'injecte dans `InventoryProvider` | `ui`, `storage` |

`domain` n'importe ni React ni Expo. `storage` ne connaît que l'interface `SqlDb` : expo-sqlite dans l'appli, `node:sqlite` dans les tests. `src/sources.test.ts` vérifie ces dépendances.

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

11. **Fusion** (`Replica`, sans réseau pour l'instant). Pour chaque champ, la ligne au plus grand (horloge, appareil) gagne ; les entités touchées sont recalculées depuis le journal. Associer deux téléphones, c'est fusionner leurs journaux, même s'ils ont chacun un inventaire. Une fusion passe dans la file des écritures, en une transaction. Les lignes reçues sont toutes vérifiées avant : une seule ligne invalide, ou un contenant inconnu, et rien ne change.
12. **Échange par vecteur de version** : chaque téléphone donne, par appareil, la plus grande horloge qu'il connaît, et reçoit les lignes suivantes. Une réponse se fusionne d'un seul tenant : après une partie seulement, le vecteur annoncerait des lignes jamais reçues.
13. **Réparations** : après une fusion, une boîte ou un meuble supprimé d'un côté et occupé de l'autre est rétabli, et le nombre d'étagères remonte au plus grand emplacement occupé. Un objet devenu un outil d'un côté perd le stock saisi de l'autre. Ces corrections sont des lignes de journal ordinaires. Elles ne font que rétablir et agrandir les contenants, donc deux téléphones qui réparent chacun de leur côté finissent d'accord. Un objet supprimé reste supprimé, même modifié ailleurs.
14. **Doublons** : une lettre de meuble ou un numéro de boîte en double après une fusion n'est jamais changé en silence, car il est écrit sur une étiquette. Les deux vivent, la recherche « A1 » montre les deux étagères, la sauvegarde les accepte, et `findDuplicates` les liste. L'utilisateur départage avec `updateFurniture` ou `setBoxNumber`.

## Limites de la fusion

- **Téléphone réglé dans le futur** : ses changements gagnent sur ceux faits en parallèle, même plus tard, jusqu'à la synchro. Ensuite l'horloge de l'autre repart après la sienne, et le dernier changement gagne à nouveau. En contrepartie, l'heure des deux journaux reste dans le futur : entre deux synchros, un conflit se joue au nombre d'écritures, plus à l'heure. Seule une horloge au-delà de l'an 5138 est refusée.
- **Import d'une sauvegarde** : ses lignes sont des écritures comme les autres. À la synchro, l'autre téléphone revient lui aussi à la sauvegarde, sauf pour ce que le premier ne connaissait pas encore à l'import et pour les champs modifiés ailleurs avec une horloge plus grande.
- **Réparation de trop** : si une synchro a lieu entre deux changements liés, une boîte peut être rétablie puis se retrouver vide. Rien n'est perdu, elle se supprime à la main.
- **Annuler une suppression ou un changement de lettre ou de numéro** est refusé si un autre meuble ou une autre boîte porte la même étiquette, même si le doublon existait avant.

## À résoudre avec la synchro

- **Transport et association** : réseau local, QR code, confiance entre les deux téléphones.
- **Interface des doublons** : les montrer et proposer une autre lettre ou un autre numéro.
- **Formulaire ouvert pendant une fusion** : l'enregistrer réécrit tous ses champs, donc aussi ceux que l'autre téléphone vient de changer.
- **Base copiée sur un autre téléphone** (sauvegarde du système, clonage) : deux téléphones auraient le même identifiant d'appareil. Seules deux valeurs différentes pour la même écriture sont détectées ; des lignes peuvent sinon manquer sans avertissement. Il faudra exclure la base de ces copies ou donner un nouvel identifiant.
- **Dernier numéro de boîte d'une sauvegarde** : le numéro d'une boîte supprimée, connu seulement par le fichier importé, n'est pas transmis à l'autre téléphone.
