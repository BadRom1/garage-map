import type { Replica } from '../domain/replica';
import { stopped } from './errors';
import { exchange, type Outcome } from './exchange';
import { createLink } from './link';
import type { ByteChannel, ByteServer, Sealer, SyncCrypto } from './ports';

/** Connexions qui n’ont pas encore prouvé qu’elles ont la clé. */
const MAX_WAITING = 16;

type Handlers = {
  /** L’autre téléphone a fait ses preuves. */
  onTrusted(): void;
  onAgreed(outcome: Outcome): void;
  /** Tout est échangé, photos comprises. */
  onDone(): void;
  /** L’échange avec lui a échoué. Un inconnu, ou un téléphone coupé avant d’avoir fait ses preuves, ne compte pas : on attend toujours le bon. */
  onFailed(error: unknown): void;
  /** L’écoute s’est arrêtée toute seule. */
  onBroken(error: unknown): void;
  associate?: (key: string) => Promise<void>;
};

export type Serving = {
  /** N’accepte plus personne ; l’échange en cours continue. */
  stopListening(): void;
  stop(): void;
};

/** Attend l’autre téléphone parmi tous ceux qui se connectent. */
export function serve(server: ByteServer, sealer: Sealer, replica: Replica, crypto: SyncCrypto, on: Handlers): Serving {
  /** Par adresse : un appareil qui se reconnecte sans fin ne remplace que lui-même. */
  const waiting = new Map<string, ByteChannel>();
  let trusted: ByteChannel | null = null;
  let isListening = true;

  const stopListening = () => {
    isListening = false;
    server.close();
    waiting.forEach((channel) => channel.close());
    waiting.clear();
  };

  const talk = async (channel: ByteChannel, from: string) => {
    waiting.get(from)?.close();
    waiting.delete(from);
    const [oldest] = waiting;
    if (oldest && waiting.size >= MAX_WAITING) {
      oldest[1].close();
      waiting.delete(oldest[0]);
    }
    waiting.set(from, channel);
    let isTrusted = false;
    const onTrusted = () => {
      if (isTrusted) return;
      if (!isListening) throw stopped();
      isTrusted = true;
      waiting.delete(from);
      // Il n’ouvre qu’une connexion à la fois : s’il revient, la précédente est morte.
      trusted?.close();
      trusted = channel;
      on.onTrusted();
    };
    try {
      await exchange(createLink(channel, sealer, 'host'), 'host', replica, crypto, {
        onTrusted,
        onAgreed: (outcome) => {
          if (trusted === channel) on.onAgreed(outcome);
        },
        associate: on.associate,
      });
      if (trusted === channel) on.onDone();
    } catch (error) {
      if (trusted === channel) on.onFailed(error);
    } finally {
      channel.close();
      if (waiting.get(from) === channel) waiting.delete(from);
      if (trusted === channel) trusted = null;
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
    if (isListening) on.onBroken(error);
  });

  return {
    stopListening,
    stop: () => {
      stopListening();
      trusted?.close();
    },
  };
}
