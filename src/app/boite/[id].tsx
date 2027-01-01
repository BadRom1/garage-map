import { useLocalSearchParams } from 'expo-router';
import { toBoxCode } from '../../domain/boxCode';
import { ScanScreen } from '../../ui/screens/ScanScreen';

/** L’étiquette lue par l’appareil photo du téléphone, hors de l’appli. */
export default function BoxRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ScanScreen key={id} initialCode={toBoxCode(id)} />;
}
