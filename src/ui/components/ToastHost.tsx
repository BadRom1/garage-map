import { useGlobalSearchParams, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hideToast, hideToastOnNavigation, toasts, undoToast } from '../state/actions';
import { useKeyboardTop } from '../state/hooks';
import { useStore } from '../state/store';
import { colors, TAB_BAR_HEIGHT } from '../theme';
import { Button, IconButton } from './Button';
import { Txt } from './Txt';

const VISIBLE_MS = 10_000;

export function ToastHost() {
  const toast = useStore(toasts, (s) => s.current);
  const { bottom } = useSafeAreaInsets();
  const keyboardTop = useKeyboardTop();
  const [height, setHeight] = useState(0);

  const screen = usePathname() + JSON.stringify(useGlobalSearchParams());
  useEffect(hideToastOnNavigation, [screen]);

  useEffect(() => {
    if (!toast) return;
    AccessibilityInfo.announceForAccessibility(toast.text);
    if (toast.isError) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const hideAfter = (ms: number) => {
      if (active) timer = setTimeout(hideToast, ms);
    };
    // Android allonge ce délai pour qui a besoin de plus de temps (TalkBack, réglages d'accessibilité).
    AccessibilityInfo.getRecommendedTimeoutMillis(VISIBLE_MS).then(hideAfter, () => hideAfter(VISIBLE_MS));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [toast]);

  return (
    <View style={styles.host} pointerEvents="box-none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)}>
      {toast && (
        <View style={[styles.toast, { bottom: keyboardTop === null ? bottom + TAB_BAR_HEIGHT + 12 : Math.max(0, height - keyboardTop) + 12 }]}>
          <Txt color={colors.white} style={styles.text}>
            {toast.text}
          </Txt>
          {toast.undo && <Button label="Annuler" variant="link" color={colors.yellow} accessibilityLabel={`Annuler : ${toast.text}`} onPress={() => undoToast(toast)} />}
          <IconButton icon="close" size={16} color={colors.white} label="Fermer le message" onPress={hideToast} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  toast: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingLeft: 16, paddingRight: 4, borderRadius: 12, backgroundColor: colors.ink },
  text: { flex: 1 },
});
