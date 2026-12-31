import type { EntityKind } from './rules';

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
}
