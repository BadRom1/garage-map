/** Mur, ou toute autre zone du garage. Texte libre, sert à regrouper les meubles. */
export type Furniture = {
  id: string;
  /** Une lettre majuscule, jamais M. */
  letter: string;
  name: string;
  zone: string;
  kind: 'shelves' | 'drawers';
  /** Nombre d'étagères ou de tiroirs, numérotés de haut en bas à partir de 1. */
  slots: number;
  position: number;
};

export type ShelfPlace = { furnitureId: string; slot: number };
export type Place = ShelfPlace | { boxId: string };

export type Box = { id: string; number: number; name: string; place: ShelfPlace };

/** Outil : on l’utilise et on le range. Fourniture : on la pose, elle reste en place. Consommable : il s’use ou se vide. */
export type ItemKind = 'tool' | 'supply' | 'consumable';
export type Stock = 'ok' | 'low' | 'out';
export type Unit = 'mm' | 'cm' | 'm' | 'M';
export type Dimension = { value: number; unit: Unit };

/** Clé d'une catégorie de `src/domain/categories.ts`. */
export type CategoryKey = string;

export type Item = {
  id: string;
  name: string;
  category: CategoryKey;
  dimensions: Dimension[];
  /** Fractions telles quelles, par exemple "1/2". */
  fractions: string[];
  kind: ItemKind;
  /** Toujours 'ok' pour un outil. */
  stock: Stock;
  /** Outils seulement : sorti de son rangement. */
  isOut: boolean;
  place: Place;
};

export type Snapshot = {
  furniture: readonly Furniture[];
  boxes: readonly Box[];
  items: readonly Item[];
};
