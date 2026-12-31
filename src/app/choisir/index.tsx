import { useLocalSearchParams } from 'expo-router';
import { ChooseFurnitureScreen, type ChoiceParams } from '../../ui/screens/ChooseScreens';

export default function ChooseFurnitureRoute() {
  const { objet, boite } = useLocalSearchParams<ChoiceParams>();
  return <ChooseFurnitureScreen params={{ ...(objet && { objet }), ...(boite && { boite }) }} />;
}
