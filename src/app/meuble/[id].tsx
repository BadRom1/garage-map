import { useLocalSearchParams } from 'expo-router';
import { FurnitureScreen } from '../../ui/screens/FurnitureScreen';

export default function FurnitureRoute() {
  const { id, etagere, objet, jeton } = useLocalSearchParams<{ id: string; etagere?: string; objet?: string; jeton?: string }>();
  return <FurnitureScreen furnitureId={id} initialSlot={Math.max(1, Math.trunc(Number(etagere)) || 1)} initialItemId={objet ?? null} token={jeton ?? null} />;
}
