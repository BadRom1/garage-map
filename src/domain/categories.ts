import type { CategoryKey } from './types';

export type Category = {
  /** Clé enregistrée en base et dans les sauvegardes : ne jamais la renommer. */
  key: CategoryKey;
  singular: string;
  plural: string;
  /** Mots normalisés qui font deviner la catégorie à l’ajout. */
  words: readonly string[];
  isToolByDefault: boolean;
};

export const CATEGORIES: readonly Category[] = [
  { key: 'wrench', singular: 'Clé', plural: 'Clés', words: ['cle', 'cles', 'plate', 'pipe'], isToolByDefault: true },
  { key: 'socket', singular: 'Douille', plural: 'Douilles', words: ['douille', 'douilles'], isToolByDefault: true },
  { key: 'extension', singular: 'Rallonge de cliquet', plural: 'Rallonges de cliquet', words: ['rallonge', 'rallonges', 'cliquet'], isToolByDefault: true },
  { key: 'drill-bit', singular: 'Mèche', plural: 'Mèches et forets', words: ['meche', 'meches', 'foret', 'forets'], isToolByDefault: false },
  { key: 'plug', singular: 'Cheville', plural: 'Chevilles', words: ['cheville', 'chevilles'], isToolByDefault: false },
  { key: 'bolt', singular: 'Boulon', plural: 'Boulons et écrous', words: ['boulon', 'boulons', 'ecrou', 'ecrous'], isToolByDefault: false },
  { key: 'screw', singular: 'Vis', plural: 'Vis', words: ['vis', 'visserie'], isToolByDefault: false },
  { key: 'glue', singular: 'Colle', plural: 'Colles et mastics', words: ['colle', 'colles', 'mastic', 'silicone'], isToolByDefault: false },
  { key: 'abrasive', singular: 'Abrasif', plural: 'Abrasifs', words: ['abrasif', 'abrasifs', 'papier', 'disque', 'disques', 'poncage'], isToolByDefault: false },
  { key: 'electrical', singular: 'Électricité', plural: 'Électricité', words: ['electricite', 'cable', 'domino', 'gaine', 'wago'], isToolByDefault: false },
  { key: 'tool', singular: 'Outil', plural: 'Autres outils', words: ['outil', 'perceuse', 'visseuse', 'scie', 'marteau', 'niveau', 'pince', 'tournevis', 'metre'], isToolByDefault: true },
  { key: 'other', singular: 'Autre', plural: 'Autres', words: ['autre'], isToolByDefault: false },
];

const OTHER = CATEGORIES[CATEGORIES.length - 1];
const BY_KEY = new Map(CATEGORIES.map((category) => [category.key, category]));

export const isCategoryKey = (key: unknown): key is CategoryKey => typeof key === 'string' && BY_KEY.has(key);

export const categoryOf = (key: CategoryKey): Category => BY_KEY.get(key) ?? OTHER;
