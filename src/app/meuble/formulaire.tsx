import { useLocalSearchParams } from 'expo-router';
import { FurnitureFormScreen } from '../../ui/screens/FurnitureFormScreen';

export default function FurnitureFormRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <FurnitureFormScreen furnitureId={id ?? null} />;
}
