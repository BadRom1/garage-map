import type { Furniture, ItemKind, Place, ShelfPlace, Snapshot, Stock } from './types';

export type Undo = () => Promise<void>;
export type Created = { id: string; undo: Undo };

export type FurnitureInput = Pick<Furniture, 'letter' | 'name' | 'zone' | 'kind' | 'slots'>;

/** Port implémenté par `src/storage`. Les refus métier sont des `InventoryError`. */
export interface Inventory {
  getSnapshot(): Snapshot;
  /** Prévient après chaque écriture ou fusion ; renvoie le désabonnement. */
  subscribe(listener: () => void): () => void;

  addFurniture(input: FurnitureInput): Promise<Created>;
  /** Seulement les champs donnés. Refuse de réduire `slots` si une étagère supprimée n'est pas vide. */
  updateFurniture(id: string, input: Partial<FurnitureInput>): Promise<Undo>;
  /** Refuse si le meuble contient encore quelque chose. */
  removeFurniture(id: string): Promise<Undo>;

  /** Le numéro est le plus grand jamais attribué + 1. */
  addBox(name: string, place: ShelfPlace): Promise<Created & { number: number }>;
  renameBox(id: string, name: string): Promise<Undo>;
  /** Pour départager deux boîtes de même numéro. Refuse un numéro déjà pris. */
  setBoxNumber(id: string, number: number): Promise<Undo>;
  moveBox(id: string, place: ShelfPlace): Promise<Undo>;
  /** Refuse si la boîte n'est pas vide. */
  removeBox(id: string): Promise<Undo>;

  /** Catégorie, dimensions et fractions sont déduites du nom. */
  addItem(name: string, kind: ItemKind, place: Place): Promise<Created>;
  /** Avec `kind`, nom et type changent en une seule écriture, donc une seule annulation. */
  renameItem(id: string, name: string, kind?: ItemKind): Promise<Undo>;
  /** Devenir un outil efface l’état de stock ; cesser de l’être remet l’objet à sa place. */
  setKind(id: string, kind: ItemKind): Promise<Undo>;
  setStock(id: string, stock: Stock): Promise<Undo>;
  setOut(id: string, isOut: boolean): Promise<Undo>;
  moveItem(id: string, place: Place): Promise<Undo>;
  removeItem(id: string): Promise<Undo>;

  exportJson(): Promise<string>;
  /** Remplace tout. Ne modifie rien si le fichier est invalide. */
  importJson(json: string): Promise<void>;
}

export type InventoryErrorCode =
  | 'letter-taken'
  | 'letter-invalid'
  | 'number-taken'
  | 'number-invalid'
  | 'not-empty'
  | 'slot-invalid'
  | 'name-empty'
  | 'not-found'
  | 'changed-since'
  | 'backup-invalid'
  | 'sync-invalid'
  | 'sync-failed';

export class InventoryError extends Error {
  constructor(readonly code: InventoryErrorCode, message: string) {
    super(message);
    this.name = 'InventoryError';
  }
}
