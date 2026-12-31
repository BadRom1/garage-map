import type { CategoryKey, ItemKind } from './types';

export type Category = {
  /** Clé enregistrée en base : ne jamais la renommer. */
  key: CategoryKey;
  singular: string;
  plural: string;
  /** Mots normalisés, au singulier, qui font deviner la catégorie à l’ajout. */
  words: readonly string[];
  /** Type proposé à l’ajout ; null : à l’utilisateur de choisir. */
  kind: ItemKind | null;
};

export const CATEGORIES: readonly Category[] = [
  { key: 'wrench', singular: 'Clé', plural: 'Clés', words: ['cle', 'plate', 'pipe', 'molette'], kind: 'tool' },
  { key: 'socket', singular: 'Douille', plural: 'Douilles', words: ['douille'], kind: 'tool' },
  { key: 'extension', singular: 'Rallonge de cliquet', plural: 'Rallonges de cliquet', words: ['rallonge', 'cliquet'], kind: 'tool' },
  { key: 'drill-bit', singular: 'Mèche', plural: 'Mèches et forets', words: ['meche', 'foret'], kind: 'consumable' },
  { key: 'plug', singular: 'Cheville', plural: 'Chevilles', words: ['cheville'], kind: 'supply' },
  { key: 'bolt', singular: 'Boulon', plural: 'Boulons et écrous', words: ['boulon', 'ecrou', 'rondelle'], kind: 'supply' },
  { key: 'screw', singular: 'Vis', plural: 'Vis', words: ['vis', 'visserie'], kind: 'supply' },
  { key: 'hardware', singular: 'Quincaillerie', plural: 'Quincaillerie', words: ['quincaillerie', 'charniere', 'equerre', 'clou', 'rivet', 'crochet', 'collier'], kind: 'supply' },
  { key: 'plumbing', singular: 'Plomberie', plural: 'Plomberie', words: ['plomberie', 'raccord', 'coude', 'joint', 'tuyau', 'manchon', 'siphon'], kind: 'supply' },
  { key: 'glue', singular: 'Colle', plural: 'Colles et mastics', words: ['colle', 'mastic', 'silicone'], kind: 'consumable' },
  { key: 'abrasive', singular: 'Abrasif', plural: 'Abrasifs', words: ['abrasif', 'papier', 'disque', 'poncage'], kind: 'consumable' },
  { key: 'blade', singular: 'Lame', plural: 'Lames', words: ['lame'], kind: 'consumable' },
  { key: 'paint', singular: 'Peinture', plural: 'Peintures et vernis', words: ['peinture', 'vernis', 'lasure', 'solvant'], kind: 'consumable' },
  { key: 'lubricant', singular: 'Lubrifiant', plural: 'Lubrifiants', words: ['lubrifiant', 'graisse', 'huile', 'degrippant'], kind: 'consumable' },
  { key: 'electrical', singular: 'Électricité', plural: 'Électricité', words: ['electricite', 'cable', 'fil', 'domino', 'gaine', 'wago', 'interrupteur', 'ampoule'], kind: 'supply' },
  {
    key: 'tool',
    singular: 'Outil',
    plural: 'Autres outils',
    words: [
      'outil', 'perceuse', 'visseuse', 'scie', 'marteau', 'niveau', 'pince', 'tournevis', 'metre', 'ponceuse', 'cutter', 'meuleuse', 'rabot', 'lime', 'agrafeuse',
      'tenaille', 'maillet', 'massette', 'defonceuse', 'ciseau', 'burin', 'truelle', 'spatule', 'etau', 'multimetre', 'decapeur', 'riveteuse', 'boulonneuse',
      'pistolet', 'pinceau', 'compresseur', 'escabeau', 'cisaille', 'cric',
    ],
    kind: 'tool',
  },
  { key: 'other', singular: 'Autre', plural: 'Autres', words: [], kind: null },
];

const OTHER = CATEGORIES[CATEGORIES.length - 1];
const BY_KEY = new Map(CATEGORIES.map((category) => [category.key, category]));

export const categoryOf = (key: CategoryKey): Category => BY_KEY.get(key) ?? OTHER;
