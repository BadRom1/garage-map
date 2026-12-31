import type { Box, Dimension, Furniture, Item, ShelfPlace, Snapshot } from './types';

export type ItemHit = { type: 'item'; item: Item; code: string; box: Box | null };
export type BoxHit = { type: 'box'; box: Box; code: string; itemCount: number };
export type ShelfHit = { type: 'shelf'; furniture: Furniture; place: ShelfPlace; code: string };
export type SearchHit = ItemHit | BoxHit | ShelfHit;
export type SearchGroup = { title: string; hits: SearchHit[] };
export type SearchResult = { groups: SearchGroup[]; itemCount: number; boxCount: number };

export declare function search(snapshot: Snapshot, query: string): SearchResult;
export type Guess = { category: string; categoryLabel: string; isTool: boolean; dimensions: Dimension[]; fractions: string[] };
