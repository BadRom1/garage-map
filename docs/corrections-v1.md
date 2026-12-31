# Corrections de la première version (document de travail, à supprimer une fois fini)

La relecture indépendante est faite. Ce travail a été interrompu en cours de route : le domaine et le stockage sont en grande partie faits, l'interface non. Repartir du diff avec `main` et vérifier chaque point, un test vitest par règle de domaine ou de stockage. Aucune installation réelle n'existe : la migration initiale peut encore changer.

1. Un 0 n'est pas une dimension (« Tournevis PH0 », « Laine d'acier 000 ») : il rendait la sauvegarde irrestaurable. Test général : tout inventaire accepté s'exporte puis se réimporte, y compris avec des noms bizarres.
2. Fraction seulement si numérateur < dénominateur et dénominateur parmi 2, 4, 8, 16, 32, 64. Sinon deux dimensions : « 12 », « 13 » et « 12/13 » trouvent « Clé plate 12/13 ».
3. Trois types au lieu de `isTool` : `kind: 'tool' | 'supply' | 'consumable'`, avec `addItem(name, kind, place)` et `setKind(id, kind)`.
   - Outil : « À sa place / Sorti », jamais de stock ni de présence dans « À racheter ».
   - Fourniture (ce qu'on pose : vis, chevilles, câble, raccords) et consommable (ce qui s'use ou se vide : colle, abrasifs, mèches, lames, peinture) : état de stock et liste à racheter.
   - Type proposé d'après la catégorie. Nom non reconnu : aucun type présélectionné, choix obligatoire, sans perdre la saisie. Un choix fait à la main ne se reporte pas sur l'ajout suivant.
   - Sélecteur à trois choix dans l'ajout et dans « Modifier », lisible à 360 dp et en texte agrandi. Nom et type modifiés ensemble : une écriture, une annulation.
   - Catégories complétées avec les outils courants (ponceuse, cutter, meuleuse, rabot, lime, serre-joint, agrafeuse, clé à molette…), au singulier, au pluriel et sans accents.
   - Chercher « outils », « fournitures » ou « consommables » ramène les objets de ce type. « À racheter » garde ses deux groupes d'urgence, type en sous-texte.
4. Le journal n'enregistre que `name` ; catégorie, dimensions et fractions en découlent.
5. La sauvegarde contient le plus grand numéro de boîte jamais attribué ; à la restauration, garder le plus grand du fichier et de la base.
6. Jusqu'à 40 étagères ; dessin lisible, cibles d'au moins 48 dp, défilement naturel.
7. Tutoiement partout, messages du domaine et du stockage compris.
8. En ouvrant un meuble depuis la recherche, l'objet visé est visible (défilement, sans animation si elles sont réduites).
9. Un double appui sur la navigation n'ouvre qu'un écran et n'en ferme pas plus que prévu.
10. `src/ui` n'importe plus `src/storage` : la fonction d'ouverture est injectée depuis `src/app` dans `InventoryProvider`.
11. `HomeScreen.tsx`, `search.ts` et `labels.ts` utilisent les fonctions du domaine (boxOf, itemsInBox, isSamePlace, findBox, findFurniture) au lieu de les réécrire.
12. `docs/architecture.md` à jour, avec une section « À résoudre avec la synchro » : lettres et numéros de boîte en double entre téléphones ; l'association copie l'inventaire avec ses horloges, sans passer par une sauvegarde.

Constaté sur un Galaxy S26 (environ 360 x 780 dp) :

13. Ajout, clavier ouvert : « Ranger en A1 » et le choix du type étaient cachés. Bouton collé au-dessus du clavier, type visible sans défiler ; supprimer le sous-titre de l'en-tête, compacter la carte d'emplacement.
14. Ajout en série : clavier ouvert et champ actif après OK comme après le bouton ; le message de confirmation ne masque ni l'un ni l'autre.
15. Les autres formulaires (meuble, boîte, modification) gardent leur bouton atteignable, clavier ouvert.

Déjà vérifié sur ce téléphone, avant corrections : installation, démarrage, base conservée après arrêt forcé, création d'un meuble, ajout, recherche « 12 », étagère allumée, Retour.

Reste à tester sur le téléphone : points 13 à 15, déplacements, boîtes, liste à racheter, sauvegarde puis restauration, plus de 12 étagères.

Fini quand : `npm test`, `npm run typecheck` et la compilation de l'APK en CI réussissent.
