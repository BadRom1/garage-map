import type { Entities, EntityKind } from '../domain/rules';
import type { Place, ShelfPlace } from '../domain/types';
import type { SqlValue } from './db';

export type Row = Record<string, SqlValue>;

type Mapping<T> = {
  /** Champs journalisés. `place` n’en fait qu’un, pour qu’une fusion ne mélange jamais deux emplacements. */
  fields: readonly (keyof T & string)[];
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
    fields: ['letter', 'name', 'zone', 'kind', 'slots', 'position'],
    columns: ['id', 'letter', 'name', 'zone', 'kind', 'slots', 'position'],
    order: 'position, seq',
    toRow: (furniture) => ({ ...furniture }),
    fromRow: (row) => ({
      id: row.id as string,
      letter: row.letter as string,
      name: row.name as string,
      zone: row.zone as string,
      kind: row.kind as Entities['furniture']['kind'],
      slots: row.slots as number,
      position: row.position as number,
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
    fields: ['name', 'category', 'dimensions', 'fractions', 'isTool', 'stock', 'isOut', 'place'],
    columns: ['id', 'name', 'category', 'dimensions', 'fractions', 'is_tool', 'stock', 'is_out', 'furniture_id', 'slot', 'box_id'],
    order: 'seq',
    toRow: ({ id, name, category, dimensions, fractions, isTool, stock, isOut, place }) => ({
      id,
      name,
      category,
      dimensions: JSON.stringify(dimensions),
      fractions: JSON.stringify(fractions),
      is_tool: Number(isTool),
      stock,
      is_out: Number(isOut),
      ...placeToRow(place),
    }),
    fromRow: (row) => ({
      id: row.id as string,
      name: row.name as string,
      category: row.category as string,
      dimensions: JSON.parse(row.dimensions as string),
      fractions: JSON.parse(row.fractions as string),
      isTool: row.is_tool === 1,
      stock: row.stock as Entities['item']['stock'],
      isOut: row.is_out === 1,
      place: row.box_id === null ? shelfFromRow(row) : { boxId: row.box_id as string },
    }),
  },
};
