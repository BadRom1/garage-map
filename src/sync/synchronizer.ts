import type { Replica } from '../domain/replica';
import type { SyncReport, Synchronizer } from '../domain/synchronizer';
import { failure } from './errors';
import { exchange } from './exchange';
import { createLink } from './link';
import { readCode, toCode } from './pairing';
import type { ByteChannel, SyncCrypto, Transport } from './ports';

const KEY_SIZE = 32;
const LISTEN_MS = 3 * 60_000;
/** Connexions qui n’ont pas encore prouvé qu’elles ont la clé. */
const MAX_WAITING = 16;

const stopped = () => failure('La synchro a été arrêtée. Ce qui était déjà reçu est enregistré.');

export function createSynchronizer(replica: Replica, transport: Transport, crypto: SyncCrypto, listenMs = LISTEN_MS): Synchronizer {
  return {
    async show(onConnected) {
      // Une clé par code affiché, et un code par synchro.
      const key = crypto.randomBytes(KEY_SIZE);
      const sealer = await crypto.importKey(key);
      const server = await transport.listen();

      /** Par adresse : un appareil qui se reconnecte sans fin ne remplace que lui-même. */
      const waiting = new Map<string, ByteChannel>();
      let trusted: ByteChannel | null = null;
      let isListening = true;
      let settle!: { resolve(report: SyncReport): void; reject(error: unknown): void };
      const report = new Promise<SyncReport>((resolve, reject) => {
        settle = { resolve, reject };
      });
      // L’appelant l’attend, mais peut-être pas encore quand elle échoue.
      report.catch(() => undefined);

      const stopListening = () => {
        isListening = false;
        clearTimeout(timer);
        server.close();
        waiting.forEach((channel) => channel.close());
        waiting.clear();
      };
      const stop = (error: unknown) => {
        settle.reject(error);
        stopListening();
        trusted?.close();
      };
      const timer = setTimeout(() => stop(failure('Ce code n’est plus valable. Affiche-en un nouveau.')), listenMs);

      const talk = async (channel: ByteChannel, from: string) => {
        waiting.get(from)?.close();
        waiting.delete(from);
        const [oldest] = waiting;
        if (oldest && waiting.size >= MAX_WAITING) {
          oldest[1].close();
          waiting.delete(oldest[0]);
        }
        waiting.set(from, channel);
        try {
          settle.resolve(
            await exchange(createLink(channel, sealer, 'host'), 'host', replica, crypto, () => {
              if (trusted === channel) return;
              if (!isListening) throw stopped();
              trusted = channel;
              waiting.delete(from);
              stopListening();
              onConnected();
            }),
          );
        } catch (error) {
          // Un inconnu, ou un téléphone coupé avant d’avoir fait ses preuves : on attend toujours le bon.
          if (trusted === channel) settle.reject(error);
        } finally {
          channel.close();
          if (waiting.get(from) === channel) waiting.delete(from);
        }
      };

      const acceptAll = async () => {
        for (;;) {
          const next = await server.accept();
          if (!next) return;
          if (isListening) void talk(next.channel, next.from);
          else next.channel.close();
        }
      };
      acceptAll().catch((error: unknown) => {
        if (isListening) stop(error);
      });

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
          return await exchange(createLink(channel, sealer, 'guest'), 'guest', replica, crypto);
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
