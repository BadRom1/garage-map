import { InventoryError } from '../domain/inventory';
import { completeItem } from '../domain/item';
import { readLoan } from '../domain/loan';
import { cleanName, cleanNotes, cleanText } from '../domain/names';
import { readPhoto } from '../domain/photo';
import { checkEntity } from '../domain/rules';
import type { Box, Furniture, Item, Need, Photo, Place, Project, ShelfPlace, Snapshot, Step } from '../domain/types';

const APP = 'garage-map';
/** 2 : les photos. 3 : les prêts. 4 : les projets. */
const VERSION = 4;

export type Backup = {
  snapshot: Snapshot;
  /** Le plus grand numéro de boîte jamais attribué, boîtes supprimées comprises. */
  lastBoxNumber: number;
  /** Les images en base64, par empreinte. Il peut en manquer : celles que ce téléphone n’avait pas encore reçues. */
  images: Readonly<Record<string, string>>;
};

/** Catégorie, dimensions et fractions n’y sont pas : la lecture les déduit du nom. */
export function toBackup({ snapshot, lastBoxNumber, images }: Backup, now: number): string {
  const { furniture, boxes, projects, steps, needs } = snapshot;
  const items = snapshot.items.map(({ category, dimensions, fractions, ...facts }) => facts);
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: new Date(now).toISOString(), lastBoxNumber, furniture, boxes, items, projects, steps, needs, images }, null, 2);
}

export const invalid = (reason: string) => new InventoryError('backup-invalid', `Sauvegarde illisible : ${reason}`);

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
    number: (key: string) => read<number>(key, Number.isFinite),
    count: (key: string, min = 1) => read<number>(key, (v) => Number.isSafeInteger(v) && (v as number) >= min),
    list: (key: string) => read<unknown[]>(key, Array.isArray),
    flag: (key: string) => read<boolean>(key, (v) => typeof v === 'boolean'),
    orNull: <T>(key: string, readKey: (key: string) => T) => (fields[key] === null ? null : readKey(key)),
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

function readBackupPhoto(value: unknown, label: string): Photo | null {
  // Absente des sauvegardes de la version 1.
  if (value === undefined || value === null) return null;
  const photo = readPhoto(value);
  if (!photo) throw invalid(`${label}, photo incorrecte.`);
  return photo;
}

function readFurniture(value: unknown, index: number): Furniture {
  const label = `meuble n° ${index + 1}`;
  const fields = reader(value, label);
  return {
    id: fields.id('id'),
    letter: fields.text('letter'),
    name: cleanName(fields.text('name')),
    zone: cleanText(fields.text('zone')),
    kind: fields.oneOf('kind', ['shelves', 'drawers']),
    slots: fields.count('slots'),
    position: fields.number('position'),
    photo: readBackupPhoto(fields.raw('photo'), label),
  };
}

function readBox(value: unknown, index: number): Box {
  const label = `boîte n° ${index + 1}`;
  const fields = reader(value, label);
  return { id: fields.id('id'), number: fields.count('number'), name: cleanName(fields.text('name')), place: readShelf(fields.raw('place'), label) };
}

/** Seulement vrai ou faux jusqu’à la version 2. */
function readOut(value: unknown, label: string): Item['isOut'] {
  const isOut = typeof value === 'boolean' ? value : readLoan(value);
  if (isOut === null) throw invalid(`${label}, prêt incorrect.`);
  return isOut;
}

function readItem(value: unknown, index: number): Item {
  const label = `objet n° ${index + 1}`;
  const fields = reader(value, label);
  return completeItem({
    id: fields.id('id'),
    name: cleanName(fields.text('name')),
    kind: fields.oneOf('kind', ['tool', 'supply', 'consumable']),
    stock: fields.oneOf('stock', ['ok', 'low', 'out']),
    isOut: readOut(fields.raw('isOut'), label),
    place: readPlace(fields.raw('place'), label),
  });
}

function readProject(value: unknown, index: number): Project {
  const fields = reader(value, `projet n° ${index + 1}`);
  return { id: fields.id('id'), name: cleanName(fields.text('name')), notes: cleanNotes(fields.text('notes')), doneAt: fields.orNull('doneAt', (key) => fields.count(key, 0)) };
}

function readStep(value: unknown, index: number): Step {
  const fields = reader(value, `étape n° ${index + 1}`);
  return {
    id: fields.id('id'),
    projectId: fields.id('projectId'),
    parentId: fields.orNull('parentId', fields.id),
    name: cleanName(fields.text('name')),
    note: cleanText(fields.text('note')),
    isDone: fields.flag('isDone'),
    position: fields.number('position'),
  };
}

function readNeed(value: unknown, index: number): Need {
  const fields = reader(value, `besoin n° ${index + 1}`);
  return {
    id: fields.id('id'),
    projectId: fields.id('projectId'),
    name: cleanName(fields.text('name')),
    itemId: fields.orNull('itemId', fields.id),
    quantity: cleanText(fields.text('quantity')),
    state: fields.oneOf('state', ['missing', 'toBuy', 'here']),
  };
}

function checkUnique(values: readonly string[], what: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw invalid(`${what} « ${value} » en double.`);
    seen.add(value);
  }
}

/** Lit et vérifie une sauvegarde entière, sans rien modifier ; reste à vérifier l’empreinte des images. Lettres et numéros de boîte en double sont admis : une fusion peut en laisser. */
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
    projects: version < 4 ? [] : file.list('projects').map(readProject),
    steps: version < 4 ? [] : file.list('steps').map(readStep),
    needs: version < 4 ? [] : file.list('needs').map(readNeed),
  };
  checkUnique(snapshot.furniture.map(({ id }) => id), 'identifiant de meuble');
  checkUnique(snapshot.boxes.map(({ id }) => id), 'identifiant de boîte');
  checkUnique(snapshot.items.map(({ id }) => id), 'identifiant d’objet');
  checkUnique(snapshot.projects.map(({ id }) => id), 'identifiant de projet');
  checkUnique(snapshot.steps.map(({ id }) => id), 'identifiant d’étape');
  checkUnique(snapshot.needs.map(({ id }) => id), 'identifiant de besoin');

  try {
    snapshot.furniture.forEach((furniture) => checkEntity(snapshot, 'furniture', furniture));
    snapshot.boxes.forEach((box) => checkEntity(snapshot, 'box', box));
    snapshot.items.forEach((item) => checkEntity(snapshot, 'item', item));
    snapshot.projects.forEach((project) => checkEntity(snapshot, 'project', project));
    snapshot.steps.forEach((step) => checkEntity(snapshot, 'step', step));
    snapshot.needs.forEach((need) => checkEntity(snapshot, 'need', need));
  } catch (error) {
    throw error instanceof InventoryError ? invalid(error.message) : error;
  }
  const images: Record<string, string> = {};
  const known = version < 2 ? null : reader(file.raw('images'), 'la liste des images');
  for (const { photo } of snapshot.furniture) {
    if (photo && known?.has(photo.id)) images[photo.id] = known.text(photo.id);
  }
  return { snapshot, lastBoxNumber, images };
}
