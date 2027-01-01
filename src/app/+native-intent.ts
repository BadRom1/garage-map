import { readBoxCode } from '../domain/boxCode';

/**
 * Un lien venu d’une autre appli ne peut qu’ouvrir une boîte, ce qui ne modifie rien. Les autres écrans ne s’ouvrent que depuis l’appli.
 * `initial` : l’appli démarre, et il lui faut un écran. Sinon, null la laisse où elle est.
 */
export const redirectSystemPath = ({ path, initial }: { path: string; initial: boolean }): string | null =>
  readBoxCode(path).type === 'box' ? path : initial ? '/' : null;
