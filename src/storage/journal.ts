import { InventoryError } from '../domain/inventory';
import { readLoan } from '../domain/loan';
import { cleanNotes, cleanText } from '../domain/names';
import { readPhoto } from '../domain/photo';
import { isValidLetter, MAX_SLOTS } from '../domain/places';
import type { ChangeLine, VersionVector } from '../domain/replica';
import type { EntityKind } from '../domain/rules';
import { isClock } from './clock';
import type { SqlDb } from './db';

export const syncError = (reason: string) => new InventoryError('sync-invalid', `Synchro impossible : ${reason}`);

type Check = (value: unknown) => boolean;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isId: Check = (value) => typeof value === 'string' && value !== '';
const isText: Check = (value) => typeof value === 'string' && cleanText(value) === value;
const isNotes: Check = (value) => typeof value === 'string' && cleanNotes(value) === value;
const isName: Check = (value) => isText(value) && value !== '';
const isInteger = (min: number, max = Number.MAX_SAFE_INTEGER): Check => (value) => Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
const isOneOf = (...values: string[]): Check => (value) => values.includes(value as string);
const isSlot = isInteger(1, MAX_SLOTS);
const isShelf: Check = (value) => isRecord(value) && Object.keys(value).length === 2 && isId(value.furnitureId) && isSlot(value.slot);
const isBoxPlace: Check = (value) => isRecord(value) && Object.keys(value).length === 1 && isId(value.boxId);
const isPhoto: Check = (value) => value === null || JSON.stringify(readPhoto(value)) === JSON.stringify(value);
/** Les versions d’avant les prêts n’écrivaient que vrai ou faux, et leurs lignes restent dans le journal. */
const isOut: Check = (value) => typeof value === 'boolean' || (isRecord(value) && JSON.stringify(readLoan(value)) === JSON.stringify(value));
/** null : ce n’est pas arrivé, ou plus. */
const isDate: Check = (value) => value === null || isInteger(0)(value);
const isIdOrNull: Check = (value) => value === null || isId(value);

/** Jamais plus strict que ce qui s’enregistre en local : une ligne refusée bloquerait la synchro. */
const CHECKS = new Map<unknown, Map<unknown, Check>>(
  Object.entries({
    furniture: { letter: (value) => isValidLetter(value as string), name: isName, zone: isText, kind: isOneOf('shelves', 'drawers'), slots: isSlot, position: Number.isFinite, photo: isPhoto, deletedAt: isDate },
    box: { number: isInteger(1), name: isName, place: isShelf, deletedAt: isDate },
    item: {
      name: isName,
      kind: isOneOf('tool', 'supply', 'consumable'),
      stock: isOneOf('ok', 'low', 'out'),
      isOut,
      place: (value) => isShelf(value) || isBoxPlace(value),
      deletedAt: isDate,
    },
    project: { name: isName, notes: isNotes, doneAt: isDate, deletedAt: isDate },
    step: { projectId: isId, parentId: isIdOrNull, name: isName, note: isText, isDone: (value) => typeof value === 'boolean', position: Number.isFinite, deletedAt: isDate },
    need: { projectId: isId, name: isName, itemId: isIdOrNull, quantity: isText, state: isOneOf('missing', 'toBuy', 'here'), deletedAt: isDate },
  } satisfies Record<EntityKind, Record<string, Check>>).map(([entity, checks]) => [entity, new Map<unknown, Check>(Object.entries(checks))]),
);

function isValidValue(check: Check, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const parsed: unknown = JSON.parse(value);
    // SQL relit ce texte : il doit être écrit comme nous l’écririons.
    return JSON.stringify(parsed) === value && check(parsed);
  } catch {
    return false;
  }
}

/** Les lignes viennent d’un autre appareil : rien n’est cru sur parole, quel que soit le type annoncé. */
export function checkLines(lines: readonly ChangeLine[]): ChangeLine[] {
  if (!Array.isArray(lines)) throw syncError('les données reçues sont illisibles.');
  return lines.map((line: unknown) => {
    if (!isRecord(line) || !isClock(line.clock) || !isId(line.deviceId) || !isId(line.entityId)) throw syncError('les données reçues sont illisibles.');
    const { clock, deviceId, entity, entityId, field, value } = line as ChangeLine;
    const check = CHECKS.get(entity)?.get(field);
    if (!check) throw syncError('un autre appareil a une version différente de l’appli. Mets-les tous à jour.');
    if (!isValidValue(check, value)) throw syncError(`valeur incorrecte reçue pour « ${field} ».`);
    return { clock, deviceId, entity, entityId, field, value };
  });
}

export function checkVersion(version: VersionVector): VersionVector {
  if (!isRecord(version) || !Object.values(version).every(isClock)) throw syncError('les données reçues sont illisibles.');
  return version;
}

const KEY = ['clock', 'device_id', 'entity', 'entity_id', 'field'];
const COLUMNS = 'clock, device_id AS deviceId, entity, entity_id AS entityId, field, value';

/** Le journal ne fait que s’allonger : même nombre de lignes, même inventaire. */
export const countLines = async (db: SqlDb): Promise<number> => (await db.all<{ n: number }>('SELECT count(*) AS n FROM change'))[0].n;

/** Ajoute au journal les lignes qu’il n’a pas encore, et renvoie leur nombre. */
export async function addLines(db: SqlDb, lines: readonly ChangeLine[]): Promise<number> {
  if (!lines.length) return 0;
  const json = JSON.stringify(lines.map(({ clock, deviceId, entity, entityId, field, value }) => ({ clock, device_id: deviceId, entity, entity_id: entityId, field, value })));
  const received = (column: string) => `json_extract(received.value, '$.${column}')`;

  const before = await countLines(db);
  await db.run(
    `INSERT INTO change (${KEY.join(', ')}, value)
     SELECT ${[...KEY, 'value'].map(received).join(', ')} FROM json_each(?) AS received WHERE true
     ON CONFLICT DO NOTHING`,
    [json],
  );
  const [conflict] = await db.all(
    `SELECT 1 FROM json_each(?) AS received CROSS JOIN change
     WHERE ${KEY.map((column) => `change.${column} = ${received(column)}`).join(' AND ')} AND change.value <> ${received('value')} LIMIT 1`,
    [json],
  );
  // Deux valeurs pour une même écriture : l’ordre d’arrivée déciderait, et les appareils divergeraient.
  if (conflict) throw syncError('deux appareils ont le même identifiant.');
  return (await countLines(db)) - before;
}

export async function readVersion(db: SqlDb): Promise<VersionVector> {
  const rows = await db.all<{ device_id: string; clock: string }>('SELECT device_id, max(clock) AS clock FROM change GROUP BY device_id');
  return Object.fromEntries(rows.map(({ device_id, clock }) => [device_id, clock]));
}

export const readChangesSince = (db: SqlDb, known: VersionVector): Promise<ChangeLine[]> =>
  db.all<ChangeLine>(
    `SELECT ${COLUMNS} FROM change
     WHERE clock > coalesce((SELECT json_extract(known.value, '$[1]') FROM json_each(?) AS known WHERE json_extract(known.value, '$[0]') = device_id), '')
     ORDER BY clock, device_id`,
    [JSON.stringify(Object.entries(known))],
  );
