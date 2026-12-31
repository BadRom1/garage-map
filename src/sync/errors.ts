import { InventoryError } from '../domain/inventory';

export const failure = (message: string) => new InventoryError('sync-failed', message);
