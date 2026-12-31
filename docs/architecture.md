# Garage Map : architecture

Appli Android (Expo SDK 58, TypeScript) pour retrouver outils et consommables d'un garage.
Deux utilisateurs, un téléphone chacun. Aucun serveur. Tout marche hors ligne.
Maquette de référence : `../garage/project/Main.dc.html` (écrans, textes, couleurs, comportements).

## Modules (un seul domaine, pas de paquets séparés)

| Dossier | Rôle | Dépend de |
|---|---|---|
| `src/domain/` | Règles pures : types, analyse de texte, recherche, emplacements | rien |
| `src/storage/` | SQLite : schéma, migrations, dépôt, export/import | `domain` |
| `src/ui/` | Composants, thème, contexte React | `domain`, interface `Inventory` |
| `src/app/` | Routes Expo Router, minces | `ui` |

`domain` n'importe ni React ni Expo. `storage` ne connaît que l'interface `SqlDb` : expo-sqlite dans l'appli, `node:sqlite` dans les tests.

## Décisions

1. **SQLite est la seule source.** L'inventaire (quelques milliers de lignes au plus) est chargé en mémoire dans un `Snapshot` immuable, rechargé après chaque écriture. La recherche est une fonction pure sur ce `Snapshot` : pas de FTS.
2. **Prêt pour la synchro, sans synchro.** Identifiants UUID, suppressions logiques (`deleted_at`), et chaque écriture ajoute dans la même transaction une ligne par champ modifié dans `change` (horloge logique hybride, appareil, entité, champ, valeur). La synchro à venir échangera ces lignes et gardera, pour chaque champ, l'horloge la plus grande.
3. **Emplacement** : un objet est soit sur une étagère (`furnitureId` + `slot`), soit dans une boîte (`boxId`). Une boîte est toujours sur une étagère. Déplacer la boîte déplace donc son contenu.
4. **Lettres de meuble** : A à Z sauf M (confusion avec les filetages M6, M8). Unique parmi les meubles vivants. Le numéro d'étagère se compte de haut en bas à partir de 1.
5. **Annuler** : chaque écriture renvoie une fonction d'annulation, elle-même enregistrée comme une nouvelle écriture.
6. **Sauvegarde** : export et import d'un fichier JSON versionné. L'import remplace tout, après confirmation.
