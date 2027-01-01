import type { EntityKind } from './rules';

/** Meubles, boîtes, objets et projets créés, modifiés ou supprimés. */
export type SyncCounts = Record<EntityKind, number>;
export type SyncReport = {
  received: SyncCounts;
  sent: SyncCounts;
  /** Cet appareil a quitté son groupe pour rejoindre celui de l’autre. */
  hasLeftGroup: boolean;
};

/** Une synchro en cours. `report` échoue avec une `InventoryError` ; ce qui a déjà été fusionné reste, et recommencer suffit. */
export type SyncRun = { report: Promise<SyncReport>; stop(): void };

/**
 * Port de la synchro par QR code, implémenté par `src/sync`. Chaque réussite met les deux appareils dans le même groupe :
 * celui de l’appareil qui affiche le code, à défaut celui de l’autre, à défaut un nouveau.
 */
export interface Synchronizer {
  /** Écoute sur le Wi-Fi, pour une seule synchro. `code` est à afficher en QR code ; `onConnected` : l’autre appareil l’a scanné. */
  show(onConnected: () => void): Promise<SyncRun & { code: string }>;
  /** `code` : le texte lu par l’appareil photo. */
  scan(code: string): SyncRun;
}

export type AutoSyncStatus = {
  hasGroup: boolean;
  /** Dernière fois où un autre membre avait le même inventaire que nous, en millisecondes. */
  syncedAt: number | null;
  /** On échange, ou on cherche les autres après `syncNow`. */
  isBusy: boolean;
  /** Ce qui empêche la synchro avec un membre présent, ou la réponse à `syncNow`. Un membre absent n’est pas un problème. */
  problem: string | null;
};

/** Port de la synchro sans QR code entre les membres du groupe, implémenté par `src/sync`. */
export interface AutoSync {
  /** Le même objet tant que rien ne change. */
  getStatus(): AutoSyncStatus;
  /** Renvoie le désabonnement. */
  subscribe(listener: () => void): () => void;
  /** L’appli est au premier plan. Sinon rien n’est annoncé, cherché ni écouté. */
  setActive(isActive: boolean): void;
  syncNow(): void;
  /** Les autres ne sont pas prévenus : ils ne trouveront plus cet appareil. */
  leave(): Promise<void>;
  /** Recommence le groupe avec cet appareil seul. Les autres le rejoignent en scannant son code ; d’ici là, ils continuent entre eux. */
  changeKey(): Promise<void>;
}
