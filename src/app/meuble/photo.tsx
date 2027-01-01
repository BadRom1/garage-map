import { useLocalSearchParams } from 'expo-router';
import { PhotoScreen } from '../../ui/screens/PhotoScreen';

export default function PhotoRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PhotoScreen furnitureId={id} />;
}
