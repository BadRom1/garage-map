import type { Undo } from '../../domain/inventory';
import { InventoryError } from '../../domain/inventory';
import { createStore } from './store';

export type Done = { text: string; undo?: Undo; /** Remet l'écran comme avant, après l'annulation. */ restore?: () => void };
export type Toast = Done & { id: number; isError: boolean; shownAt: number };

export const toasts = createStore<{ current: Toast | null }>({ current: null });

let nextToastId = 1;
const show = (toast: Done, isError: boolean) => toasts.set({ current: { ...toast, id: nextToastId++, isError, shownAt: Date.now() } });
export const notify = (text: string) => show({ text }, false);
export const hideToast = () => toasts.set({ current: null });

/** Un message ne suit pas l'utilisateur d'écran en écran, sauf si c'est l'action annoncée qui vient d'en changer. */
export function hideToastOnNavigation() {
  const { current } = toasts.get();
  if (current && Date.now() - current.shownAt > 600) hideToast();
}

const running = new Set<string>();
/** Un second appui peut arriver avant que l'écran ait changé : la clé reste prise un instant. */
const RELEASE_MS = 400;

/** Une seule exécution à la fois par clé. Ne rejette jamais : l'échec s'affiche en message. */
export async function run(key: string, work: () => Promise<Done | void>): Promise<void> {
  if (running.has(key)) return;
  running.add(key);
  try {
    const done = await work();
    if (done) show(done, false);
  } catch (error) {
    if (!(error instanceof InventoryError)) console.error(error);
    show({ text: errorText(error) }, true);
  } finally {
    setTimeout(() => running.delete(key), RELEASE_MS);
  }
}

export function undoToast(toast: Toast) {
  hideToast();
  void run('undo', async () => {
    await toast.undo?.();
    toast.restore?.();
  });
}

export function errorText(error: unknown): string {
  if (error instanceof InventoryError) return error.message;
  return `Ça n’a pas marché : ${error instanceof Error ? error.message : String(error)}`;
}
