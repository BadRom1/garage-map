import type { PhotoRef, Replica, Side } from '../domain/replica';
import { failure } from './errors';
import type { Link } from './link';

/** null : je n’ai plus rien à demander. La réponse est l’image, ou rien si l’autre ne l’a pas. */
type Request = { want: PhotoRef | null };

/** Par trame, le temps que l’autre lise ou enregistre une image. */
const PHOTO_MS = 60_000;

/** Demande une à une les images qui manquent à cet appareil. Une image absente ou incorrecte est passée ; elle sera redemandée au prochain échange, à cet appareil ou à un autre. */
async function fetchPhotos(link: Link, replica: Replica): Promise<void> {
  const asked = new Set<string>();
  for (;;) {
    const missing = (await replica.getMissingPhotos()).filter(({ id }) => !asked.has(id));
    if (!missing.length) break;
    // Au hasard : deux échanges en même temps (QR code et automatique) demandent rarement la même.
    const want = missing[Math.floor(Math.random() * missing.length)];
    asked.add(want.id);
    await link.send({ want } satisfies Request);
    const bytes = await link.receiveBytes(PHOTO_MS, want.size);
    if (!bytes.length) continue;
    await replica.addPhoto(want, bytes).catch(() => {
      throw failure('Une photo reçue n’a pas pu être enregistrée. Vérifie qu’il reste de la place sur cet appareil.');
    });
  }
  await link.send({ want: null } satisfies Request);
}

async function givePhotos(link: Link, replica: Replica): Promise<void> {
  for (;;) {
    const { want } = (await link.receive(PHOTO_MS)) as Request;
    if (!want) return;
    await link.sendBytes((await replica.readPhoto(want)) ?? new Uint8Array(0));
  }
}

export async function exchangePhotos(link: Link, side: Side, replica: Replica): Promise<void> {
  const steps = [fetchPhotos, givePhotos];
  for (const step of side === 'guest' ? steps : steps.reverse()) await step(link, replica);
}
