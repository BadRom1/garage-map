import { NativeModule, requireNativeModule } from 'expo';

import { failure } from './errors';
import type { ByteChannel, Discovery, Transport } from './ports';

/** `id` : ce qu’a renvoyé `announce`, `browse` ou `watchWifi`. */
type Events = {
  onServiceFound(event: { id: number; name: string }): void;
  onServiceLost(event: { id: number; name: string }): void;
  onDiscoveryFailed(event: { id: number }): void;
  onWifiChange(event: { id: number }): void;
};

/** Module Kotlin local : `modules/local-socket`. */
declare class LocalSocket extends NativeModule<Events> {
  /** null sans Wi-Fi. */
  listen(): Promise<{ id: number; host: string; port: number } | null>;
  /** null une fois l’écoute fermée. */
  accept(serverId: number): Promise<{ id: number; from: string } | null>;
  connect(host: string, port: number): Promise<number>;
  /** null si l’autre a fermé. */
  read(id: number): Promise<Uint8Array | null>;
  write(id: number, bytes: Uint8Array): Promise<void>;
  announce(name: string, port: number): number;
  browse(): number;
  watchWifi(): number;
  /** Ferme ou arrête tout ce qui a un `id`. */
  close(id: number): void;
}

const native = requireNativeModule<LocalSocket>('LocalSocket');

const NO_WIFI =
  'Ce téléphone n’est pas connecté à un Wi-Fi. Connecte les deux au même Wi-Fi. Sans Wi-Fi, l’un peut partager sa connexion et l’autre s’y connecter : celui qui partage doit alors scanner, et l’autre afficher le code.';
const UNREACHABLE =
  'L’autre téléphone est injoignable. Vérifie que les deux sont sur le même Wi-Fi, que le code est toujours affiché et qu’aucun VPN n’est actif. Certains Wi-Fi, surtout « invité », empêchent les appareils de se parler : essaie alors un partage de connexion. Celui qui partage scanne, l’autre affiche le code.';

export function createAndroidTransport(): Transport {
  const toChannel = (id: number): ByteChannel => ({
    read: () => native.read(id),
    write: (bytes) => native.write(id, bytes),
    close: () => native.close(id),
  });
  return {
    async listen() {
      const server = await native.listen();
      if (!server) throw failure(NO_WIFI);
      return {
        host: server.host,
        port: server.port,
        async accept() {
          const next = await native.accept(server.id);
          return next && { channel: toChannel(next.id), from: next.from };
        },
        close: () => native.close(server.id),
      };
    },
    async connect(host, port) {
      const id = await native.connect(host, port).catch(() => {
        throw failure(UNREACHABLE);
      });
      return toChannel(id);
    },
  };
}

/** Les événements arrivent après le retour de l’appel natif : `id` est toujours connu avant le premier. */
function follow(id: number, listeners: Partial<Events>): () => void {
  const subscriptions = (Object.keys(listeners) as (keyof Events)[]).map((name) =>
    native.addListener(name, (event: { id: number; name: string }) => {
      if (event.id === id) listeners[name]?.(event);
    }),
  );
  return () => {
    subscriptions.forEach((subscription) => subscription.remove());
    native.close(id);
  };
}

export const androidDiscovery: Discovery = {
  announce: (name, port, onFailed) => follow(native.announce(name, port), { onDiscoveryFailed: onFailed }),
  browse: (on) => follow(native.browse(), { onServiceFound: ({ name }) => on.found(name), onServiceLost: ({ name }) => on.lost(name), onDiscoveryFailed: on.failed }),
  watchWifi: (onChange) => follow(native.watchWifi(), { onWifiChange: onChange }),
};
