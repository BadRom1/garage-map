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

export function useKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setIsOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setIsOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return isOpen;
}
