import type { Association, AssociationStore, Replica, VersionVector } from '../domain/replica';
import type { AutoSync, AutoSyncStatus } from '../domain/synchronizer';
import { isSame, type Outcome } from './exchange';
import { fromHex } from './pairing';
import type { Clock, Discovery, SyncCrypto, Transport } from './ports';
import { openGuest, openHost, type Role } from './roles';
import type { Associate } from './synchronizer';

/** Attente avant de réessayer, de plus en plus longue. */
export const RETRY_MS = [5_000, 15_000, 60_000, 300_000];
/** Les modifications faites dans ce délai partent ensemble. */
export const SETTLE_MS = 4_000;
/** Au-delà, `syncNow` dit que l’autre téléphone est introuvable ; la recherche continue. */
export const SEARCH_MS = 20_000;

const NOT_FOUND =
  'L’autre téléphone est introuvable. Ouvre l’appli sur les deux, sur le même Wi-Fi. S’il a oublié celui-ci, ou si le Wi-Fi empêche les appareils de se parler, associe-les à nouveau.';

export type AutoSyncDeps = {
  replica: Replica & AssociationStore & { subscribe(listener: () => void): () => void };
  transport: Transport;
  discovery: Discovery;
  crypto: SyncCrypto;
  clock: Clock;
};

/**
 * Synchronise les deux téléphones associés dès qu’ils se voient, puis après chaque modification.
 * Les rôles sont fixés à l’association : un seul se connecte, donc deux connexions ne se croisent jamais.
 */
export async function openAutoSync({ replica, clock, ...ports }: AutoSyncDeps): Promise<AutoSync & { associate: Associate }> {
  let association = await replica.getAssociation();
  let isActive = false;
  let stopSession = () => {};
  /** Le rôle en cours, une fois ouvert. */
  let role: Role | null = null;
  let failures = 0;
  /** Ce que les deux téléphones connaissaient à la fin du dernier échange. */
  let agreed: VersionVector | null = null;
  let cancelSettle: (() => void) | null = null;

  let isSearching = false;
  let isExchanging = false;
  let cancelSearch = () => {};
  let problem: string | null = null;
  const listeners = new Set<() => void>();
  const readStatus = (): AutoSyncStatus => ({ isPaired: !!association, syncedAt: association?.syncedAt ?? null, isBusy: isSearching || isExchanging, problem });
  let status = readStatus();
  const publish = () => {
    status = readStatus();
    [...listeners].forEach((listener) => listener());
  };

  const endSearch = () => {
    isSearching = false;
    cancelSearch();
  };

  function openSession({ key, side }: Association): () => void {
    let isOpen = true;
    let cancelRetry = () => {};
    const onFailed = (error: unknown) => {
      if (!isOpen) return;
      isExchanging = false;
      endSearch();
      problem = error instanceof Error ? error.message : String(error);
      publish();
    };
    const onBroken = (error: unknown) => {
      if (!isOpen) return;
      onFailed(error);
      cancelRetry();
      cancelRetry = clock.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)], restart);
    };
    const on = {
      onBegin: () => {
        if (!isOpen) return;
        cancelRetry();
        isExchanging = true;
        publish();
      },
      onAgreed: ({ version }: Outcome) => {
        if (!isOpen || !association) return;
        agreed = version;
        endSearch();
        problem = null;
        association = { ...association, syncedAt: clock.now() };
        // Ne sert qu’à l’affichage : un échec n’annule pas la synchro.
        replica.setAssociation(association).catch(() => undefined);
        publish();
      },
      onDone: () => {
        if (!isOpen) return;
        // Seulement ici : si les photos coupent à chaque fois, les essais doivent quand même s’espacer.
        failures = 0;
        isExchanging = false;
        publish();
      },
      onFailed,
      onBroken,
    };
    let stopWatching = () => {};
    const open = async () => {
      // Avant d’écouter : sans Wi-Fi, c’est ce qui préviendra de son retour.
      stopWatching = ports.discovery.watchWifi(refresh);
      const sealer = await ports.crypto.importKey(fromHex(key));
      if (!isOpen) return;
      const opened = side === 'host' ? await openHost(sealer, { replica, ...ports }, on) : openGuest(sealer, { replica, ...ports }, on);
      if (!isOpen) return opened.stop();
      role = opened;
      // Celui qui attend a tout ce qu’il lui faut : ce qui l’en empêchait est réglé.
      if (side === 'host' && problem) {
        problem = null;
        publish();
      }
    };
    open().catch(onBroken);
    return () => {
      isOpen = false;
      cancelRetry();
      stopWatching();
      role?.stop();
      role = null;
      isExchanging = false;
    };
  }

  function restart() {
    stopSession();
    stopSession = association && isActive ? openSession(association) : () => {};
    publish();
  }

  /** Nouvelles conditions : ce qui a échoué avant ne compte plus. */
  function refresh() {
    failures = 0;
    problem = null;
    endSearch();
    restart();
  }

  async function replace(next: Association | null) {
    stopSession();
    stopSession = () => {};
    association = next;
    agreed = null;
    await replica.setAssociation(next);
    refresh();
  }

  replica.subscribe(() => {
    if (!role) return;
    cancelSettle ??= clock.after(SETTLE_MS, async () => {
      cancelSettle = null;
      // Une fusion prévient aussi les abonnés : elle n’a rien à renvoyer.
      const version = await replica.getVersion();
      if (!agreed || !isSame(version, agreed)) role?.poke();
    });
  });

  return {
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setActive(next) {
      if (next === isActive) return;
      isActive = next;
      refresh();
    },
    syncNow() {
      if (!association || !isActive || isExchanging) return;
      refresh();
      isSearching = true;
      cancelSearch = clock.after(SEARCH_MS, () => {
        isSearching = false;
        if (!isExchanging) problem = NOT_FOUND;
        publish();
      });
      publish();
    },
    forget: () => replace(null),
    associate: (next) => replace({ ...next, syncedAt: clock.now() }),
  };
}
