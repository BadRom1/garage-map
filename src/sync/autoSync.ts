import type { Group, GroupStore } from '../domain/replica';
import type { AutoSync, AutoSyncStatus } from '../domain/synchronizer';
import type { Membership } from './membership';
import { openMesh, RETRY_MS, type Mesh, type MeshDeps } from './mesh';
import { fromHex, KEY_SIZE, toHex } from './pairing';

/** Au-delà, `syncNow` dit que personne ne répond ; la recherche continue. */
export const SEARCH_MS = 20_000;

const NOT_FOUND =
  'Aucun autre appareil trouvé. Ouvre l’appli, à la même version, sur au moins deux appareils du groupe, sur le même Wi-Fi. Si l’un a quitté le groupe ou si la clé a changé, il faut scanner un nouveau code.';
const UNREACHABLE = 'Un autre appareil a été trouvé, mais il ne répond pas. Vérifie qu’ils sont sur le même Wi-Fi et qu’aucun VPN n’est actif.';

export type AutoSyncDeps = Omit<MeshDeps, 'replica'> & { replica: MeshDeps['replica'] & GroupStore };

/** Synchronise les membres du groupe dès qu’ils se voient, puis après chaque modification. */
export async function openAutoSync({ replica, clock, crypto, ...ports }: AutoSyncDeps): Promise<AutoSync & { membership: Membership }> {
  let group = await replica.getGroup();
  let isActive = false;
  let stopSession = () => {};
  let mesh: Mesh | null = null;
  /** Les adresses annoncées par cet appareil. */
  const own = new Set<string>();
  /** Les pannes de cet appareil ; `mesh` compte celles de chaque membre. */
  let failures = 0;

  let isSearching = false;
  let cancelSearch = () => {};
  /** Le nôtre, ou la réponse à `syncNow` ; ceux des échanges sont dans `mesh`. */
  let problem: string | null = null;
  const listeners = new Set<() => void>();
  const readStatus = (): AutoSyncStatus => ({
    hasGroup: !!group,
    syncedAt: group?.syncedAt ?? null,
    isBusy: isSearching || !!mesh?.isExchanging(),
    problem: problem ?? mesh?.getProblem() ?? null,
  });
  let status = readStatus();
  const publish = () => {
    status = readStatus();
    [...listeners].forEach((listener) => listener());
  };

  const endSearch = () => {
    isSearching = false;
    cancelSearch();
  };

  function openSession({ key }: Group): () => void {
    let isOpen = true;
    let cancelRetry = () => {};
    const onBroken = (error: unknown) => {
      if (!isOpen) return;
      endSearch();
      problem = error instanceof Error ? error.message : String(error);
      publish();
      cancelRetry();
      cancelRetry = clock.after(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)], restart);
    };
    const onAgreed = () => {
      if (!isOpen || !group) return;
      endSearch();
      problem = null;
      group = { ...group, syncedAt: clock.now() };
      // Ne sert qu’à l’affichage : un échec n’annule pas la synchro.
      replica.setGroup(group).catch(() => undefined);
      publish();
    };
    let stopWatching = () => {};
    const open = async () => {
      // Avant d’écouter : sans Wi-Fi, c’est ce qui préviendra de son retour.
      stopWatching = ports.discovery.watchWifi(refresh);
      const sealer = await crypto.importKey(fromHex(key));
      if (!isOpen) return;
      const opened = await openMesh(sealer, own, { replica, clock, crypto, ...ports }, { onChange: publish, onAgreed, onBroken });
      if (!isOpen) return opened.stop();
      mesh = opened;
      // Ce qui empêchait d’ouvrir est réglé.
      problem = null;
      publish();
    };
    open().catch(onBroken);
    return () => {
      isOpen = false;
      cancelRetry();
      stopWatching();
      mesh?.stop();
      mesh = null;
    };
  }

  function restart() {
    stopSession();
    stopSession = group && isActive ? openSession(group) : () => {};
    publish();
  }

  /** Nouvelles conditions : ce qui a échoué avant ne compte plus. */
  function refresh() {
    failures = 0;
    problem = null;
    endSearch();
    restart();
  }

  async function replace(next: Group | null) {
    stopSession();
    stopSession = () => {};
    const before = group;
    group = next;
    try {
      await replica.setGroup(next);
    } catch (error) {
      group = before;
      throw error;
    } finally {
      refresh();
    }
  }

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
      if (!group || !isActive || status.isBusy) return;
      refresh();
      isSearching = true;
      cancelSearch = clock.after(SEARCH_MS, () => {
        isSearching = false;
        problem = mesh?.isExchanging() || mesh?.getProblem() ? null : mesh?.isUnreachable() ? UNREACHABLE : NOT_FOUND;
        publish();
      });
      publish();
    },
    leave: () => replace(null),
    async changeKey() {
      if (group) await replace({ ...group, key: toHex(crypto.randomBytes(KEY_SIZE)) });
    },
    membership: {
      getKey: () => group?.key ?? null,
      async join(key) {
        const next = { key, syncedAt: clock.now() };
        if (key !== group?.key) return replace(next);
        group = next;
        await replica.setGroup(next);
        publish();
      },
    },
  };
}
