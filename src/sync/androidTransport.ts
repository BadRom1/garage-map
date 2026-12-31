import { requireNativeModule } from 'expo';

import { failure } from './errors';
import type { ByteChannel, Transport } from './ports';

/** Module Kotlin local : `modules/local-socket`. */
type LocalSocket = {
  /** null sans Wi-Fi. */
  listen(): Promise<{ id: number; host: string; port: number } | null>;
  /** null une fois l’écoute fermée. */
  accept(serverId: number): Promise<{ id: number; from: string } | null>;
  connect(host: string, port: number): Promise<number>;
  /** null si l’autre a fermé. */
  read(id: number): Promise<Uint8Array | null>;
  write(id: number, bytes: Uint8Array): Promise<void>;
  close(id: number): void;
};

const NO_WIFI =
  'Ce téléphone n’est pas connecté à un Wi-Fi. Connecte les deux au même Wi-Fi. Sans Wi-Fi, l’un peut partager sa connexion et l’autre s’y connecter : celui qui partage doit alors scanner, et l’autre afficher le code.';
const UNREACHABLE =
  'L’autre téléphone est injoignable. Vérifie que les deux sont sur le même Wi-Fi, que le code est toujours affiché et qu’aucun VPN n’est actif. Certains Wi-Fi, surtout « invité », empêchent les appareils de se parler : essaie alors un partage de connexion. Celui qui partage scanne, l’autre affiche le code.';

export function createAndroidTransport(): Transport {
  const native = requireNativeModule<LocalSocket>('LocalSocket');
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
