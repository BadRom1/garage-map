import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { BackHandler, Keyboard } from 'react-native';

/** Détourne le bouton Retour d'Android tant que `active`, si l'écran est au premier plan. */
export function useBack(active: boolean, onBack: () => void) {
  const handle = useEffectEvent(onBack);
  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        handle();
        return true;
      });
      return () => subscription.remove();
    }, [active]),
  );
}

/** Ordonnée du haut du clavier à l'écran, null s'il est fermé. */
export function useKeyboardTop(): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setTop(e.endCoordinates.screenY));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setTop(null));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return top;
}

export function useKeyboardShown(onShown: () => void) {
  const handle = useEffectEvent(onShown);
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidShow', () => handle());
    return () => subscription.remove();
  }, []);
}
