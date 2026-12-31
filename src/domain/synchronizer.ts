import type { EntityKind } from './rules';

/** Meubles, boîtes et objets créés, modifiés ou supprimés. */
export type SyncCounts = Record<EntityKind, number>;
export type SyncReport = { received: SyncCounts; sent: SyncCounts };

/** Une synchro en cours. `report` échoue avec une `InventoryError` ; ce qui a déjà été fusionné reste, et recommencer suffit. */
export type SyncRun = { report: Promise<SyncReport>; stop(): void };

/** Port de l’échange entre deux téléphones, implémenté par `src/sync`. */
export interface Synchronizer {
  /** Écoute sur le Wi-Fi, pour une seule synchro. `code` est à afficher en QR code ; `onConnected` : l’autre téléphone l’a scanné. */
  show(onConnected: () => void): Promise<SyncRun & { code: string }>;
  /** `code` : le texte lu par l’appareil photo. */
  scan(code: string): SyncRun;
}
