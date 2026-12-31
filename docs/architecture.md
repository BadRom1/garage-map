# Garage Map : architecture

Appli Android (Expo SDK 58, TypeScript) pour retrouver les outils, fournitures et consommables d'un garage.
Deux utilisateurs, un téléphone chacun. Aucun serveur. Tout marche hors ligne.

## Modules (un seul domaine, pas de paquets séparés)

| Dossier | Rôle | Dépend de |
|---|---|---|
| `src/domain/` | Règles pures : types, analyse de texte, recherche, emplacements | rien |
| `src/storage/` | SQLite : schéma, migrations, dépôt, export/import | `domain` |
| `src/ui/` | Composants, thème, contexte React | `domain`, dont l'interface `Inventory` |
| `src/app/` | Routes Expo Router, minces ; ouvre le stockage et l'injecte dans `InventoryProvider` | `ui`, `storage` |

`domain` n'importe ni React ni Expo. `storage` ne connaît que l'interface `SqlDb` : expo-sqlite dans l'appli, `node:sqlite` dans les tests. `src/sources.test.ts` vérifie ces dépendances.

## Décisions

1. **SQLite est la seule source.** L'inventaire (quelques milliers de lignes au plus) est chargé en mémoire dans un `Snapshot` immuable, rechargé après chaque écriture. La recherche est une fonction pure sur ce `Snapshot` : pas de FTS.
2. **Prêt pour la synchro, sans synchro.** Identifiants UUID, suppressions logiques (`deleted_at`), et chaque écriture ajoute dans la même transaction une ligne par champ modifié dans `change` (horloge logique hybride, appareil, entité, champ, valeur). La synchro à venir échangera ces lignes et gardera, pour chaque champ, l'horloge la plus grande. D'un objet, seul le nom est journalisé : catégorie, dimensions et fractions en découlent et sont recalculées.
3. **Emplacement** : un objet est soit sur une étagère (`furnitureId` + `slot`), soit dans une boîte (`boxId`). Une boîte est toujours sur une étagère. Déplacer la boîte déplace donc son contenu.
4. **Lettres de meuble** : A à Z sauf M (confusion avec les filetages M6, M8). Unique parmi les meubles vivants. Le numéro d'étagère se compte de haut en bas à partir de 1, jusqu'à 40.
5. **Annuler** : chaque écriture renvoie une fonction d'annulation, elle-même enregistrée comme une nouvelle écriture.
6. **Sauvegarde** : export et import d'un fichier JSON versionné. L'import remplace tout, après confirmation. Tout inventaire accepté par l'appli se réimporte à l'identique : la lecture applique les mêmes règles que la saisie (`cleanName`, `completeItem`, `checkEntity`). Le fichier contient le plus grand numéro de boîte jamais attribué ; l'import garde le plus grand du fichier et de la base.
7. **Trois types d'objet** (`kind`). Un outil (`tool`) est à sa place ou sorti, sans stock. Une fourniture (`supply`, ce qu'on pose) et un consommable (`consumable`, ce qui s'use ou se vide) ont un état de stock et peuvent être à racheter. Le type est proposé d'après le nom ; s'il n'est pas reconnu, l'utilisateur choisit.
8. **Nombres d'un nom** : un 0 n'est pas une dimension. « a/b » est une fraction de pouce si a < b et si b vaut 2, 4, 8, 16, 32 ou 64 ; sinon ce sont deux dimensions (« 12/13 »).
9. **Clavier** : `Screen` réserve la place du clavier, `Footer` colle le bouton principal juste au-dessus. Le message de confirmation passe alors en haut de l'écran.
10. **Double appui** : tout appui qui change d'écran passe par `useGo`, qui ignore le second.

## À résoudre avec la synchro

- **Doublons entre téléphones** : hors ligne, deux téléphones peuvent donner la même lettre à deux meubles, ou le même numéro à deux boîtes. L'unicité n'est vérifiée que dans l'inventaire local : il faudra détecter ces doublons à la fusion et les faire résoudre, sans changer en silence un numéro déjà écrit sur une étiquette.
- **Association d'un second téléphone** : elle doit copier l'inventaire avec ses horloges, sans passer par une sauvegarde. Une sauvegarde ne contient pas les horloges : les lignes réécrites à l'import paraîtraient plus récentes que celles de l'autre téléphone.
