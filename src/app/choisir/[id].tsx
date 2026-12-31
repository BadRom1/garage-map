import { useLocalSearchParams } from 'expo-router';
import { ChooseShelfScreen, type ChoiceParams } from '../../ui/screens/ChooseScreens';

export default function ChooseShelfRoute() {
  const { id, objet, boite } = useLocalSearchParams<{ id: string } & ChoiceParams>();
  return <ChooseShelfScreen furnitureId={id} params={{ objet, boite }} />;
}
