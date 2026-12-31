import { InventoryError } from '../domain/inventory';
import { completeItem } from '../domain/item';
import { cleanName, cleanText } from '../domain/names';
import { checkEntity } from '../domain/rules';
import type { Box, Furniture, Item, Place, ShelfPlace, Snapshot } from '../domain/types';

const APP = 'garage-map';
const VERSION = 1;

/** `lastBoxNumber` : le plus grand numéro de boîte jamais attribué, boîtes supprimées comprises. */
export type Backup = { snapshot: Snapshot; lastBoxNumber: number };

/** Catégorie, dimensions et fractions n’y sont pas : la lecture les déduit du nom. */
export function toBackup({ snapshot, lastBoxNumber }: Backup, now: number): string {
  const { furniture, boxes } = snapshot;
  const items = snapshot.items.map(({ category, dimensions, fractions, ...facts }) => facts);
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: new Date(now).toISOString(), lastBoxNumber, furniture, boxes, items }, null, 2);
}

const invalid = (reason: string) => new InventoryError('backup-invalid', `Sauvegarde illisible : ${reason}`);

type Fields = Record<string, unknown>;

/** Lit les champs d’un objet du fichier en vérifiant leur type ; `label` situe l’erreur pour l’utilisateur. */
function reader(value: unknown, label: string) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(`${label} n’est pas un objet.`);
  const fields = value as Fields;
  const read = <T>(key: string, isValid: (value: unknown) => boolean): T => {
    if (!isValid(fields[key])) throw invalid(`${label}, champ « ${key} » absent ou incorrect.`);
    return fields[key] as T;
  };
  return {
    has: (key: string) => key in fields,
    raw: (key: string) => fields[key],
    text: (key: string) => read<string>(key, (v) => typeof v === 'string'),
    id: (key: string) => read<string>(key, (v) => typeof v === 'string' && v !== ''),
    flag: (key: string) => read<boolean>(key, (v) => typeof v === 'boolean'),
    number: (key: string) => read<number>(key, Number.isFinite),
    count: (key: string, min = 1) => read<number>(key, (v) => Number.isSafeInteger(v) && (v as number) >= min),
    list: (key: string) => read<unknown[]>(key, Array.isArray),
    oneOf: <T extends string>(key: string, values: readonly T[]) => read<T>(key, (v) => values.includes(v as T)),
  };
}

function readShelf(value: unknown, label: string): ShelfPlace {
  const fields = reader(value, `${label}, emplacement`);
  return { furnitureId: fields.id('furnitureId'), slot: fields.count('slot') };
}

function readPlace(value: unknown, label: string): Place {
  const fields = reader(value, `${label}, emplacement`);
  if (!fields.has('boxId')) return readShelf(value, label);
  if (fields.has('furnitureId')) throw invalid(`${label} est à la fois dans une boîte et sur une étagère.`);
  return { boxId: fields.id('boxId') };
}

function readFurniture(value: unknown, index: number): Furniture {
  const fields = reader(value, `meuble n° ${index + 1}`);
  return {
    id: fields.id('id'),
    letter: fields.text('letter'),
    name: cleanName(fields.text('name')),
    zone: cleanText(fields.text('zone')),
    kind: fields.oneOf('kind', ['shelves', 'drawers']),
    slots: fields.count('slots'),
    position: fields.number('position'),
  };
}

function readBox(value: unknown, index: number): Box {
  const label = `boîte n° ${index + 1}`;
  const fields = reader(value, label);
  return { id: fields.id('id'), number: fields.count('number'), name: cleanName(fields.text('name')), place: readShelf(fields.raw('place'), label) };
}

function readItem(value: unknown, index: number): Item {
  const label = `objet n° ${index + 1}`;
  const fields = reader(value, label);
  return completeItem({
    id: fields.id('id'),
    name: cleanName(fields.text('name')),
    kind: fields.oneOf('kind', ['tool', 'supply', 'consumable']),
    stock: fields.oneOf('stock', ['ok', 'low', 'out']),
    isOut: fields.flag('isOut'),
    place: readPlace(fields.raw('place'), label),
  });
}

function checkUnique(values: readonly (string | number)[], what: string): void {
  const seen = new Set<string | number>();
  for (const value of values) {
    if (seen.has(value)) throw invalid(`${what} « ${value} » en double.`);
    seen.add(value);
  }
}

/** Lit et vérifie une sauvegarde entière, sans rien modifier. */
export function fromBackup(json: string): Backup {
  let content: unknown;
  try {
    content = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch {
    throw invalid('ce n’est pas un fichier JSON.');
  }
  const file = reader(content, 'le fichier');
  if (file.raw('app') !== APP) throw invalid('ce fichier ne vient pas de Garage Map.');
  const version = file.count('version');
  if (version > VERSION) throw invalid('elle vient d’une version plus récente de l’appli. Mets l’appli à jour.');

  const lastBoxNumber = file.count('lastBoxNumber', 0);
  const snapshot: Snapshot = {
    furniture: file.list('furniture').map(readFurniture),
    boxes: file.list('boxes').map(readBox),
    items: file.list('items').map(readItem),
  };
  checkUnique(snapshot.furniture.map(({ id }) => id), 'identifiant de meuble');
  checkUnique(snapshot.boxes.map(({ id }) => id), 'identifiant de boîte');
  checkUnique(snapshot.items.map(({ id }) => id), 'identifiant d’objet');
  checkUnique(snapshot.boxes.map(({ number }) => number), 'numéro de boîte');

  try {
    snapshot.furniture.forEach((furniture) => checkEntity(snapshot, 'furniture', furniture));
    snapshot.boxes.forEach((box) => checkEntity(snapshot, 'box', box));
    snapshot.items.forEach((item) => checkEntity(snapshot, 'item', item));
  } catch (error) {
    throw error instanceof InventoryError ? invalid(error.message) : error;
  }
  return { snapshot, lastBoxNumber };
}
