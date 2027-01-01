import type { Replica } from '../domain/replica';
import { readName, toName, type Address } from './announcement';
import { failure, stopped } from './errors';
import { exchange, type Outcome } from './exchange';
import { createLink } from './link';
import type { ByteChannel, Discovery, Sealer, SyncCrypto, Transport } from './ports';
import { serve } from './serve';

export type RoleDeps = { replica: Replica; transport: Transport; discovery: Discovery; crypto: SyncCrypto };

export type RoleEvents = {
  onBegin(): void;
  /** L’inventaire est à jour des deux côtés ; restent les photos. */
  onAgreed(outcome: Outcome): void;
  onDone(): void;
  /** L’échange a échoué, mais ce rôle reste en place. */
  onFailed(error: unknown): void;
  /** Ce rôle ne peut plus rien sans repartir de zéro. */
  onBroken(error: unknown): void;
};

/** Un des deux côtés des synchros automatiques. */
export type Role = {
  /** Provoque un échange, si l’autre téléphone est là. */
  poke(): void;
  stop(): void;
};

const NO_DISCOVERY = 'Ce téléphone n’arrive pas à chercher l’autre sur le Wi-Fi. Éteins puis rallume le Wi-Fi.';

/** Écoute et s’annonce. Une nouvelle annonce de la même écoute suffit à faire revenir l’autre : rien n’est coupé. */
export async function openHost(sealer: Sealer, { replica, transport, discovery, crypto }: RoleDeps, on: RoleEvents): Promise<Role> {
  const server = await transport.listen().catch(() => {
    throw failure('Ce téléphone n’est pas connecté à un Wi-Fi.');
  });
  let isStopped = false;
  let withdraw = () => {};

  const announce = async () => {
    const name = await toName(sealer, server);
    if (isStopped) return;
    withdraw();
    withdraw = discovery.announce(name, server.port, () => on.onBroken(failure(NO_DISCOVERY)));
  };
  const serving = serve(server, sealer, replica, crypto, { onTrusted: on.onBegin, onAgreed: on.onAgreed, onDone: on.onDone, onFailed: on.onFailed, onBroken: on.onBroken });
  const role: Role = {
    poke: () => void announce().catch(on.onBroken),
    stop: () => {
      isStopped = true;
      withdraw();
      serving.stop();
    },
  };
  try {
    await announce();
  } catch (error) {
    role.stop();
    throw error;
  }
  return role;
}

/** Cherche l’autre et se connecte, à chaque annonce et à la demande. Une seule connexion à la fois. */
export function openGuest(sealer: Sealer, { replica, transport, discovery, crypto }: RoleDeps, on: RoleEvents): Role {
  /** Les annonces faites avec notre clé, de la plus ancienne à la plus récente ; null le temps de les déchiffrer. */
  const found = new Map<string, Address | null>();
  let channel: ByteChannel | null = null;
  let isStopped = false;
  let isRunning = false;
  let isAgain = false;

  const connect = async ({ host, port }: Address): Promise<void> => {
    channel = await transport.connect(host, port).catch(() => {
      throw failure('L’autre téléphone a été trouvé, mais il ne répond pas. Vérifie que les deux sont sur le même Wi-Fi et qu’aucun VPN n’est actif.');
    });
    try {
      if (isStopped) throw stopped();
      await exchange(createLink(channel, sealer, 'guest'), 'guest', replica, crypto, { onAgreed: on.onAgreed });
    } finally {
      channel.close();
    }
  };

  /** La plus récente d’abord. Celle qui échoue est oubliée : elle peut être périmée, ou répétée par un inconnu. */
  const tryAll = async () => {
    let problem: unknown = null;
    for (;;) {
      const [name, address] = [...found].reverse().find(([, known]) => known) ?? [];
      if (!name || !address || isStopped) break;
      on.onBegin();
      try {
        await connect(address);
        return on.onDone();
      } catch (error) {
        found.delete(name);
        problem = error;
      }
    }
    if (problem) on.onBroken(problem);
  };

  const run = async () => {
    // Une demande pendant un échange en vaut un autre : il a pu passer trop tôt.
    isAgain = true;
    if (isRunning) return;
    isRunning = true;
    while (isAgain && !isStopped) {
      isAgain = false;
      await tryAll();
    }
    isRunning = false;
  };

  const stopBrowsing = discovery.browse({
    async found(name) {
      // Android répète une annonce vue sur plusieurs réseaux.
      if (found.has(name)) return;
      found.set(name, null);
      const address = await readName(sealer, name);
      // Entre-temps, l’annonce a pu être retirée.
      if (!found.delete(name) || !address || isStopped) return;
      found.set(name, address);
      void run();
    },
    lost: (name) => found.delete(name),
    failed: () => on.onBroken(failure(NO_DISCOVERY)),
  });

  return {
    poke: () => void run(),
    stop: () => {
      isStopped = true;
      stopBrowsing();
      channel?.close();
    },
  };
}
