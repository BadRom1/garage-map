import type { EntityKind } from './rules';

/** Meubles, boîtes et objets créés, modifiés ou supprimés. */
export type SyncCounts = Record<EntityKind, number>;
export type SyncReport = { received: SyncCounts; sent: SyncCounts };

/** Une synchro en cours. `report` échoue avec une `InventoryError` ; ce qui a déjà été fusionné reste, et recommencer suffit. */
export type SyncRun = { report: Promise<SyncReport>; stop(): void };

/** Port de la synchro par QR code, implémenté par `src/sync`. Chaque réussite associe les deux téléphones, à la place d’une éventuelle association d’avant. */
export interface Synchronizer {
  /** Écoute sur le Wi-Fi, pour une seule synchro. `code` est à afficher en QR code ; `onConnected` : l’autre téléphone l’a scanné. */
  show(onConnected: () => void): Promise<SyncRun & { code: string }>;
  /** `code` : le texte lu par l’appareil photo. */
  scan(code: string): SyncRun;
}

export type AutoSyncStatus = {
  isPaired: boolean;
  /** Dernière synchro réussie avec le téléphone associé, en millisecondes. */
  syncedAt: number | null;
  /** On échange, ou on attend l’autre téléphone après `syncNow`. */
  isBusy: boolean;
  /** Ce qui a empêché la dernière synchro ; null dès qu’une réussit. */
  problem: string | null;
};

/** Port de la synchro sans QR code entre deux téléphones associés, implémenté par `src/sync`. */
export interface AutoSync {
  /** Le même objet tant que rien ne change. */
  getStatus(): AutoSyncStatus;
  /** Renvoie le désabonnement. */
  subscribe(listener: () => void): () => void;
  /** L’appli est au premier plan. Sinon rien n’est annoncé, cherché ni écouté. */
  setActive(isActive: boolean): void;
  syncNow(): void;
  /** L’autre téléphone n’est pas prévenu : il ne trouvera plus celui-ci. */
  forget(): Promise<void>;
}
