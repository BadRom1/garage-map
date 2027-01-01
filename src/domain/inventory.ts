import type { FrameEdits, NewImage } from './photo';
import type { Box, Furniture, ItemKind, Photo, Place, ShelfPlace, Snapshot, Stock } from './types';

export type Undo = () => Promise<void>;
export type Created = { id: string; undo: Undo };

export type FurnitureInput = Pick<Furniture, 'letter' | 'name' | 'zone' | 'kind' | 'slots'>;

/** Propre à cet appareil : ni journalisé, ni synchronisé, ni dans le fichier, et oublié si la base est une copie. */
export type BackupStatus = {
  /** Date du dernier fichier dont l’utilisateur a confirmé l’enregistrement, en millisecondes. */
  savedAt: number | null;
  /** L’inventaire n’est plus celui de ce fichier, ni celui de la dernière restauration. */
  hasChanged: boolean;
  /** Date du dernier report du rappel. */
  snoozedAt: number | null;
};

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

  /** Met cette image sur le meuble, sans cadre, à la place de l’ancienne. */
  setPhoto(furnitureId: string, image: NewImage): Promise<Undo>;
  removePhoto(furnitureId: string): Promise<Undo>;
  /** Change les cadres donnés de `photo`, celle qu’on a tracée. Si le meuble en a reçu une autre entre-temps, `photo` la remplace. */
  setFrames(furnitureId: string, photo: Photo, edits: FrameEdits): Promise<Undo>;
  /** L’adresse de l’image, ou null si elle n’est pas (encore) sur ce téléphone. Quand elle arrive, les abonnés sont prévenus. */
  getPhotoUri(photo: Photo): string | null;

  /** Le numéro est le plus grand jamais attribué + 1. */
  addBox(name: string, place: ShelfPlace): Promise<Created & { number: number }>;
  renameBox(id: string, name: string): Promise<Undo>;
  /** Pour départager deux boîtes de même numéro. Refuse un numéro déjà pris. */
  setBoxNumber(id: string, number: number): Promise<Undo>;
  moveBox(id: string, place: ShelfPlace): Promise<Undo>;
  /** Refuse si la boîte n'est pas vide. */
  removeBox(id: string): Promise<Undo>;
  /** Une boîte supprimée que cet appareil a connue, sinon null : son étiquette peut être encore collée. */
  getRemovedBox(id: string): Promise<Box | null>;

  /** Catégorie, dimensions et fractions sont déduites du nom. */
  addItem(name: string, kind: ItemKind, place: Place): Promise<Created>;
  /** Avec `kind`, nom et type changent en une seule écriture, donc une seule annulation. */
  renameItem(id: string, name: string, kind?: ItemKind): Promise<Undo>;
  /** Devenir un outil efface l’état de stock ; cesser de l’être remet l’objet à sa place. */
  setKind(id: string, kind: ItemKind): Promise<Undo>;
  setStock(id: string, stock: Stock): Promise<Undo>;
  /** `to` : à qui l’outil est prêté. La date est celle du moment, sauf si rien ne change. */
  setOut(id: string, isOut: boolean, to?: string): Promise<Undo>;
  /** Les derniers emprunteurs, le plus récent d’abord, outils rendus compris. */
  getBorrowers(): Promise<string[]>;
  moveItem(id: string, place: Place): Promise<Undo>;
  removeItem(id: string): Promise<Undo>;

  /** Photos comprises. */
  exportJson(): Promise<string>;
  /** Remplace tout. Ne modifie rien si le fichier est invalide. */
  importJson(json: string): Promise<void>;
  /** Le même objet tant que rien ne change ; les abonnés sont prévenus. */
  getBackupStatus(): BackupStatus;
  /** Le fichier du dernier `exportJson` est bien enregistré. À ne dire que si l’utilisateur l’a confirmé. */
  confirmBackup(): Promise<void>;
  snoozeBackup(): Promise<void>;

  /** Objets consultés sur cet appareil, le dernier d’abord. Certains ont pu être supprimés. La même liste tant que rien ne change. */
  getRecentIds(): readonly string[];
  /** Ne rejette jamais : au pire, cet objet est oublié à la fermeture. */
  rememberItem(id: string): Promise<void>;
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
  | 'photo-invalid'
  | 'backup-invalid'
  | 'sync-invalid'
  | 'sync-failed';

export class InventoryError extends Error {
  constructor(readonly code: InventoryErrorCode, message: string) {
    super(message);
    this.name = 'InventoryError';
  }
}
