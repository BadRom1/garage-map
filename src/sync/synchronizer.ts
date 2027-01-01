import type { Association, Replica } from '../domain/replica';
import type { SyncReport, Synchronizer } from '../domain/synchronizer';
import { failure, stopped } from './errors';
import { exchange } from './exchange';
import { createLink } from './link';
import { KEY_SIZE, readCode, toCode } from './pairing';
import type { ByteChannel, SyncCrypto, Transport } from './ports';
import { serve } from './serve';

const LISTEN_MS = 3 * 60_000;

/** `associate` enregistre la clé qui servira aux synchros suivantes, sans QR code. */
export type Associate = (association: Pick<Association, 'key' | 'side'>) => Promise<void>;

export function createSynchronizer(replica: Replica, transport: Transport, crypto: SyncCrypto, associate: Associate, listenMs = LISTEN_MS): Synchronizer {
  return {
    async show(onConnected) {
      // Une clé par code affiché, et un code par synchro.
      const key = crypto.randomBytes(KEY_SIZE);
      const sealer = await crypto.importKey(key);
      const server = await transport.listen();

      let settle!: { resolve(report: SyncReport): void; reject(error: unknown): void };
      const report = new Promise<SyncReport>((resolve, reject) => {
        settle = { resolve, reject };
      });
      // L’appelant l’attend, mais peut-être pas encore quand elle échoue.
      report.catch(() => undefined);

      const serving = serve(server, sealer, replica, crypto, {
        onTrusted: () => {
          clearTimeout(timer);
          serving.stopListening();
          onConnected();
        },
        onDone: (outcome) => settle.resolve(outcome.report),
        onFailed: settle.reject,
        onBroken: (error) => stop(error),
        associate: (associationKey) => associate({ key: associationKey, side: 'host' }),
      });
      const stop = (error: unknown) => {
        clearTimeout(timer);
        settle.reject(error);
        serving.stop();
      };
      const timer = setTimeout(() => stop(failure('Ce code n’est plus valable. Affiche-en un nouveau.')), listenMs);

      return { code: toCode({ host: server.host, port: server.port, key }), report, stop: () => stop(stopped()) };
    },

    scan(code) {
      let channel: ByteChannel | null = null;
      let isStopped = false;
      const connect = async () => {
        const { host, port, key } = readCode(code);
        const sealer = await crypto.importKey(key);
        channel = await transport.connect(host, port);
        try {
          if (isStopped) throw stopped();
          const { report } = await exchange(createLink(channel, sealer, 'guest'), 'guest', replica, crypto, { associate: (associationKey) => associate({ key: associationKey, side: 'guest' }) });
          return report;
        } catch (error) {
          throw isStopped ? stopped() : error;
        } finally {
          channel.close();
        }
      };
      const report = connect();
      report.catch(() => undefined);
      return {
        report,
        stop: () => {
          isStopped = true;
          channel?.close();
        },
      };
    },
  };
}
