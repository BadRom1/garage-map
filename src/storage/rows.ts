import type { Entities, EntityKind } from '../domain/rules';
import type { Place, ShelfPlace } from '../domain/types';
import type { SqlValue } from './db';

export type Row = Record<string, SqlValue>;

type Mapping<T> = {
  /** Champs journalisés ; ceux qui découlent du nom n’y sont pas. `place` n’en fait qu’un, pour qu’une fusion ne mélange jamais deux emplacements. */
  fields: readonly (keyof T & string)[];
  /** Valeur des champs ajoutés par une migration, absents des journaux d’avant. */
  defaults?: Partial<T>;
  columns: readonly string[];
  order: string;
  toRow(entity: T): Row;
  fromRow(row: Row): T;
};

const shelfFromRow = (row: Row): ShelfPlace => ({ furnitureId: row.furniture_id as string, slot: row.slot as number });

const placeToRow = (place: Place): Row =>
  'boxId' in place
    ? { furniture_id: null, slot: null, box_id: place.boxId }
    : { furniture_id: place.furnitureId, slot: place.slot, box_id: null };

export const MAPPINGS: { [K in EntityKind]: Mapping<Entities[K]> } = {
  furniture: {
    fields: ['letter', 'name', 'zone', 'kind', 'slots', 'position', 'photo'],
    defaults: { photo: null },
    columns: ['id', 'letter', 'name', 'zone', 'kind', 'slots', 'position', 'photo'],
    order: 'position, seq',
    toRow: (furniture) => ({ ...furniture, photo: furniture.photo && JSON.stringify(furniture.photo) }),
    fromRow: (row) => ({
      id: row.id as string,
      letter: row.letter as string,
      name: row.name as string,
      zone: row.zone as string,
      kind: row.kind as Entities['furniture']['kind'],
      slots: row.slots as number,
      position: row.position as number,
      photo: row.photo === null ? null : JSON.parse(row.photo as string),
    }),
  },
  box: {
    fields: ['number', 'name', 'place'],
    columns: ['id', 'number', 'name', 'furniture_id', 'slot'],
    order: 'number, seq',
    toRow: ({ id, number, name, place }) => ({ id, number, name, furniture_id: place.furnitureId, slot: place.slot }),
    fromRow: (row) => ({ id: row.id as string, number: row.number as number, name: row.name as string, place: shelfFromRow(row) }),
  },
  item: {
    fields: ['name', 'kind', 'stock', 'isOut', 'place'],
    columns: ['id', 'name', 'category', 'dimensions', 'fractions', 'kind', 'stock', 'is_out', 'loan', 'furniture_id', 'slot', 'box_id'],
    order: 'seq',
    toRow: ({ id, name, category, dimensions, fractions, kind, stock, isOut, place }) => ({
      id,
      name,
      category,
      dimensions: JSON.stringify(dimensions),
      fractions: JSON.stringify(fractions),
      kind,
      stock,
      is_out: Number(!!isOut),
      loan: typeof isOut === 'object' ? JSON.stringify(isOut) : null,
      ...placeToRow(place),
    }),
    fromRow: (row) => ({
      id: row.id as string,
      name: row.name as string,
      category: row.category as string,
      dimensions: JSON.parse(row.dimensions as string),
      fractions: JSON.parse(row.fractions as string),
      kind: row.kind as Entities['item']['kind'],
      stock: row.stock as Entities['item']['stock'],
      isOut: row.loan === null ? row.is_out === 1 : JSON.parse(row.loan as string),
      place: row.box_id === null ? shelfFromRow(row) : { boxId: row.box_id as string },
    }),
  },
  project: {
    fields: ['name', 'notes', 'doneAt'],
    columns: ['id', 'name', 'notes', 'done_at'],
    order: 'seq',
    toRow: ({ id, name, notes, doneAt }) => ({ id, name, notes, done_at: doneAt }),
    fromRow: (row) => ({ id: row.id as string, name: row.name as string, notes: row.notes as string, doneAt: row.done_at as number | null }),
  },
  step: {
    fields: ['projectId', 'parentId', 'name', 'note', 'isDone', 'position'],
    columns: ['id', 'project_id', 'parent_id', 'name', 'note', 'is_done', 'position'],
    // À position égale, `id` donne le même ordre sur tous les appareils.
    order: 'position, id',
    toRow: ({ id, projectId, parentId, name, note, isDone, position }) => ({ id, project_id: projectId, parent_id: parentId, name, note, is_done: Number(isDone), position }),
    fromRow: (row) => ({
      id: row.id as string,
      projectId: row.project_id as string,
      parentId: row.parent_id as string | null,
      name: row.name as string,
      note: row.note as string,
      isDone: row.is_done === 1,
      position: row.position as number,
    }),
  },
  need: {
    fields: ['projectId', 'name', 'itemId', 'quantity', 'state'],
    columns: ['id', 'project_id', 'name', 'item_id', 'quantity', 'state'],
    order: 'seq',
    toRow: ({ id, projectId, name, itemId, quantity, state }) => ({ id, project_id: projectId, name, item_id: itemId, quantity, state }),
    fromRow: (row) => ({
      id: row.id as string,
      projectId: row.project_id as string,
      name: row.name as string,
      itemId: row.item_id as string | null,
      quantity: row.quantity as string,
      state: row.state as Entities['need']['state'],
    }),
  },
};
