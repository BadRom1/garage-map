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
  /** Les lignes qu’un autre téléphone n’a pas. À fusionner d’un seul tenant : après une partie seulement, son vecteur mentirait sur le reste. */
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

/** `host` attend l’autre téléphone, `guest` se connecte à lui. */
export type Side = 'host' | 'guest';

/** L’autre téléphone, associé une seule fois par QR code. Qui a la clé peut lire et modifier l’inventaire. */
export type Association = {
  /** AES-256 : 64 chiffres hexadécimaux. */
  key: string;
  /** Notre rôle dans toutes les synchros automatiques : celui qui avait affiché le code attend. */
  side: Side;
  /** Dernière synchro réussie, en millisecondes. */
  syncedAt: number;
};

/** Propre à cette installation : ni journalisée, ni sauvegardée, et oubliée si la base est une copie. */
export interface AssociationStore {
  getAssociation(): Promise<Association | null>;
  /** null : oublier l’autre téléphone. */
  setAssociation(association: Association | null): Promise<void>;
}
