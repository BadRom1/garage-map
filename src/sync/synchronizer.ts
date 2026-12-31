import type { Association, Replica } from '../domain/replica';
import type { SyncReport, Synchronizer } from '../domain/synchronizer';
import { failure, stopped } from './errors';
import { exchange, type Outcome } from './exchange';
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

      let agreed: Outcome | null = null;
      const serving = serve(server, sealer, replica, crypto, {
        onTrusted: () => {
          clearTimeout(timer);
          serving.stopListening();
          onConnected();
        },
        onAgreed: (outcome) => {
          agreed = outcome;
        },
        onDone: () => settle.resolve(agreed!.report),
        // Seules des photos manquent : elles suivront à la prochaine synchro.
        onFailed: (error) => (agreed ? settle.resolve(agreed.report) : settle.reject(error)),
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
      let agreed: Outcome | null = null;
      const connect = async (): Promise<SyncReport> => {
        const { host, port, key } = readCode(code);
        const sealer = await crypto.importKey(key);
        channel = await transport.connect(host, port);
        try {
          if (isStopped) throw stopped();
          await exchange(createLink(channel, sealer, 'guest'), 'guest', replica, crypto, {
            onAgreed: (outcome) => {
              agreed = outcome;
            },
            associate: (associationKey) => associate({ key: associationKey, side: 'guest' }),
          });
          return agreed!.report;
        } catch (error) {
          if (isStopped) throw stopped();
          // Seules des photos manquent : elles suivront à la prochaine synchro.
          if (agreed) return agreed.report;
          throw error;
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
