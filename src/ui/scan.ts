import type { BoxCode } from '../domain/boxCode';
import type { Box } from '../domain/types';
import { boxTitle, lowerFirst } from './labels';

/** Pourquoi ce code ne mène à aucune boîte. `removed` : la boîte supprimée qu’il désigne, si cet appareil l’a connue. */
export function scanProblem({ type }: BoxCode, removed: Box | null): { title: string; text: string } {
  switch (type) {
    case 'box':
      return removed
        ? { title: 'Cette boîte a été supprimée', text: `C’était la ${lowerFirst(boxTitle(removed))}. Son étiquette ne sert plus : tu peux la décoller.` }
        : {
            title: 'Cette boîte n’est pas dans ton inventaire',
            text: 'Son étiquette vient d’un autre inventaire, ou d’un appareil avec lequel celui-ci ne s’est pas encore synchronisé.',
          };
    case 'sync':
      return { title: 'C’est un code de synchro', text: 'Il sert à associer deux appareils. Pour t’en servir, ouvre « Synchro entre appareils » dans les réglages.' };
    case 'unreadable':
      return { title: 'Cette étiquette ne se lit pas', text: 'Elle est abîmée, ou vient d’une version plus récente de l’appli. Mets l’appli à jour, ou imprime une nouvelle étiquette.' };
    case 'other':
      return { title: 'Ce n’est pas une étiquette de boîte', text: 'Vise un QR code imprimé avec Garage Map.' };
  }
}
