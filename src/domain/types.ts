/** Bords en proportions de la photo : 0 en haut et à gauche, 1 en bas et à droite. */
export type Frame = { left: number; top: number; right: number; bottom: number };

/**
 * Une image immuable, désignée par son empreinte SHA-256 (hexadécimal), et ses cadres par numéro d'étagère.
 * Des étagères peuvent manquer, ou ne plus exister.
 */
export type Photo = { id: string; /** En octets. */ size: number; width: number; height: number; frames: Readonly<Record<number, Frame>> };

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
  /** Ses cadres en font partie : une fusion ne les pose jamais sur une autre image. */
  photo: Photo | null;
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

/** Un seul tenant, pour qu’une fusion ne donne jamais le nom de l’un avec la date de l’autre. */
export type Loan = {
  /** À qui ; une chaîne vide si l’outil est sorti sans être prêté. */
  to: string;
  /** En millisecondes. */
  since: number;
};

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
  /** Outils seulement : sorti de son rangement, peut-être prêté. `true` vient d’une version d’avant les prêts : date inconnue. */
  isOut: boolean | Loan;
  place: Place;
};

export type Project = {
  id: string;
  name: string;
  /** Peut avoir plusieurs lignes. */
  notes: string;
  /** En millisecondes ; null s’il est en cours. */
  doneAt: number | null;
};

/** Une étape, ou une sous-étape si elle a un parent : un seul niveau. */
export type Step = { id: string; projectId: string; parentId: string | null; name: string; note: string; isDone: boolean; position: number };

/** Ce qu’il faut pour un projet. */
export type Need = {
  id: string;
  projectId: string;
  /** Le nom de l’objet au moment du choix : il reste si l’objet est supprimé. */
  name: string;
  /** L’objet de l’inventaire, qui a pu être supprimé ; null s’il est écrit à la main. */
  itemId: string | null;
  /** Texte libre : l’inventaire ne compte pas les pièces. */
  quantity: string;
  /** Ne sert que sans objet dans l’inventaire, dont le stock et le prêt font foi sinon. */
  state: 'missing' | 'toBuy' | 'here';
};

export type Snapshot = {
  furniture: readonly Furniture[];
  boxes: readonly Box[];
  items: readonly Item[];
  projects: readonly Project[];
  /** Seulement celles dont le projet et l’étape existent encore. */
  steps: readonly Step[];
  needs: readonly Need[];
};
