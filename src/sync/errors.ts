import { InventoryError } from '../domain/inventory';

export const failure = (message: string) => new InventoryError('sync-failed', message);

export const stopped = () => failure('La synchro a été arrêtée. Ce qui était déjà reçu est enregistré.');
