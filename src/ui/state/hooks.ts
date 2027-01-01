import { useFocusEffect, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { Alert, BackHandler, Keyboard } from 'react-native';
import { useGo } from './navigation';

/** Détourne le bouton Retour d'Android tant que `active`, si l'écran est au premier plan. */
export function useBack(active: boolean, onBack: () => void) {
  const handle = useEffectEvent(onBack);
  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        // La règle ne connaît que les effets de React ; useFocusEffect en est un aussi.
        // eslint-disable-next-line react-hooks/rules-of-hooks
        handle();
        return true;
      });
      return () => subscription.remove();
    }, [active]),
  );
}

/**
 * Garde la dernière valeur d’avant tant que `isFrozen`. Sous un formulaire ouvert, une fusion ne doit ni retirer la ligne qu’on modifie, ni la déplacer :
 * l’enregistrement, lui, se fait sur l’inventaire à jour et dit si l’objet n’existe plus.
 */
export function useFrozen<T>(value: T, isFrozen: boolean): T {
  const [kept, setKept] = useState(value);
  if (isFrozen) return kept;
  if (kept !== value) setKept(value);
  return value;
}

/** Demande avant de quitter l’écran si `isDirty`. Renvoie de quoi le quitter sans demander, une fois tout enregistré. */
export function useUnsaved(isDirty: boolean, title: string, stay: string): (navigate: () => void) => void {
  const { isHere } = useGo();
  const [left, setLeft] = useState(false);
  const allowLeaving = usePreventRemove(isDirty && !left, ({ repeat }) => {
    Alert.alert(title, 'Ce que tu as changé ne sera pas enregistré.', [
      { text: stay, style: 'cancel' },
      {
        text: 'Abandonner',
        style: 'destructive',
        onPress: () => {
          setLeft(true);
          repeat();
        },
      },
    ]);
  });
  return (navigate) => {
    if (!isHere()) return;
    setLeft(true);
    allowLeaving();
    navigate();
  };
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
