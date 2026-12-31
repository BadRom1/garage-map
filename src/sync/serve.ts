import type { Replica } from '../domain/replica';
import { stopped } from './errors';
import { exchange, type Outcome } from './exchange';
import { createLink } from './link';
import type { Membership } from './membership';
import type { ByteChannel, ByteServer, Sealer, SyncCrypto } from './ports';

/** Connexions qui n’ont pas encore prouvé qu’elles ont la clé. */
const MAX_WAITING = 16;

/** Un échange avec un appareil qui a fait ses preuves. */
export type Talk = {
  /** L’inventaire est à jour des deux côtés ; restent les photos. */
  onAgreed(outcome: Outcome): void;
  /** Tout est échangé, photos comprises. */
  onDone(): void | Promise<void>;
  onFailed(error: unknown): void;
};

type Options = {
  /** Un appareil a fait ses preuves. `peer` : l’adresse qu’il annonce, ou à défaut celle d’où il vient. Un inconnu, ou un membre coupé avant, ne compte pas. */
  onTrusted(peer: string): Talk;
  /** L’écoute s’est arrêtée toute seule. */
  onBroken(error: unknown): void;
  /** Notre adresse, telle qu’annoncée au groupe. */
  at?: string;
  membership?: Membership;
};

export type Serving = {
  /** N’accepte plus personne ; les échanges en cours continuent. */
  stopListening(): void;
  stop(): void;
};

/** Répond à tous ceux qui se connectent et qui ont la clé, chacun indépendamment des autres. */
export function serve(server: ByteServer, sealer: Sealer, replica: Replica, crypto: SyncCrypto, { onTrusted, onBroken, at, membership }: Options): Serving {
  /** Par adresse : un appareil qui se reconnecte sans fin ne remplace que lui-même. */
  const waiting = new Map<string, ByteChannel>();
  const trusted = new Map<string, ByteChannel>();
  let isListening = true;

  const stopListening = () => {
    isListening = false;
    server.close();
    waiting.forEach((channel) => channel.close());
    waiting.clear();
  };

  const talkTo = async (channel: ByteChannel, from: string) => {
    waiting.get(from)?.close();
    waiting.delete(from);
    const [oldest] = waiting;
    if (oldest && waiting.size >= MAX_WAITING) {
      oldest[1].close();
      waiting.delete(oldest[0]);
    }
    waiting.set(from, channel);
    let peer = from;
    let talk: Talk | null = null;
    const trust = (announced: string | null) => {
      if (talk) return;
      if (!isListening) throw stopped();
      if (waiting.get(from) === channel) waiting.delete(from);
      peer = announced ?? from;
      // Il n’ouvre qu’une connexion à la fois : s’il revient, la précédente est morte.
      trusted.get(peer)?.close();
      trusted.set(peer, channel);
      talk = onTrusted(peer);
    };
    try {
      await exchange(createLink(channel, sealer, 'host'), 'host', replica, crypto, { at, onTrusted: trust, onAgreed: (outcome) => talk!.onAgreed(outcome), membership });
      await talk!.onDone();
    } catch (error) {
      // TypeScript ne voit pas que `trust` l’a rempli.
      (talk as Talk | null)?.onFailed(error);
    } finally {
      channel.close();
      if (waiting.get(from) === channel) waiting.delete(from);
      if (trusted.get(peer) === channel) trusted.delete(peer);
    }
  };

  const acceptAll = async () => {
    for (;;) {
      const next = await server.accept();
      if (!next) return;
      if (isListening) void talkTo(next.channel, next.from);
      else next.channel.close();
    }
  };
  acceptAll().catch((error: unknown) => {
    if (isListening) onBroken(error);
  });

  return {
    stopListening,
    stop: () => {
      stopListening();
      trusted.forEach((channel) => channel.close());
    },
  };
}
