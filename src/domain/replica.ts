import type { EntityKind } from './rules';
import type { Photo } from './types';

/** Appareil -> sa plus grande horloge connue. Toutes ses lignes jusqu’à celle-ci sont connues aussi. */
export type VersionVector = Readonly<Record<string, string>>;

/** Une ligne du journal : un champ modifié. */
export type ChangeLine = {
  /** Largeur fixe : l’ordre du texte est celui du temps. */
  clock: string;
  deviceId: string;
  entity: EntityKind;
  entityId: string;
  field: string;
  /** Du JSON. */
  value: string;
};

/** Une image, sans ses cadres. */
export type PhotoRef = Pick<Photo, 'id' | 'size'>;

/** Port de la synchro, implémenté par `src/storage`. Les refus sont des `InventoryError`. */
export interface Replica {
  getVersion(): Promise<VersionVector>;
  /** Les lignes qu’un autre appareil n’a pas. À fusionner d’un seul tenant : après une partie seulement, son vecteur mentirait sur le reste. */
  getChangesSince(known: VersionVector): Promise<ChangeLine[]>;
  /**
   * Pour chaque champ, la ligne au plus grand (clock, deviceId) gagne ; ce que la fusion rend incohérent est réparé par de nouvelles lignes.
   * Ne modifie rien si une seule ligne est invalide.
   */
  merge(lines: readonly ChangeLine[]): Promise<void>;

  /** Les images des meubles que cet appareil n’a pas, selon ses propres fichiers. */
  getMissingPhotos(): Promise<PhotoRef[]>;
  /** null si cet appareil n’a pas cette image, ou plus intacte : un autre l’a peut-être. */
  readPhoto(photo: PhotoRef): Promise<Uint8Array | null>;
  /** Faux, et rien n’est gardé, si ce n’est pas exactement cette image. */
  addPhoto(photo: PhotoRef, bytes: Uint8Array): Promise<boolean>;
}

/** Les deux bouts d’une connexion : `guest` l’a ouverte, `host` l’a acceptée. */
export type Side = 'host' | 'guest';

/** Les appareils qui se synchronisent entre eux. Qui a la clé en fait partie : il peut lire et modifier l’inventaire. */
export type Group = {
  /** AES-256 : 64 chiffres hexadécimaux. */
  key: string;
  /** Dernière fois où un autre membre avait le même inventaire que nous, en millisecondes. */
  syncedAt: number;
};

/** Propre à cette installation : ni journalisée, ni sauvegardée, et oubliée si la base est une copie. */
export interface GroupStore {
  getGroup(): Promise<Group | null>;
  /** null : quitter le groupe. */
  setGroup(group: Group | null): Promise<void>;
}
