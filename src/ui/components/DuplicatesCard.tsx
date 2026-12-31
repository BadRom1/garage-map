import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { findDuplicates } from '../../domain/places';
import { duplicatesText } from '../labels';
import { useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';
import { Button } from './Button';
import { Card } from './Rows';
import { Txt } from './Txt';

/** Rien tant qu’il n’y a pas d’étiquette en double. */
export function DuplicatesCard() {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const text = useMemo(() => duplicatesText(findDuplicates(snapshot)), [snapshot]);
  if (!text) return null;
  return (
    <Card style={styles.card}>
      <Txt size={18} weight="bold" accessibilityRole="header">
        Étiquettes en double
      </Txt>
      <Txt>{text}</Txt>
      <Button label="Départager" variant="dark" accessibilityLabel="Départager les étiquettes en double" onPress={() => go(() => router.push('/doublons'))} />
    </Card>
  );
}

const styles = StyleSheet.create({ card: { gap: 12, borderWidth: 2, borderColor: colors.yellow, backgroundColor: colors.highlight } });
