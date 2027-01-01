import { useLocalSearchParams } from 'expo-router';
import { AddNeedScreen, EditNeedScreen } from '../../ui/screens/NeedScreens';

/** `id` : modifier ce besoin. Sinon, en ajouter à `projet`. */
export default function NeedRoute() {
  const { id, projet } = useLocalSearchParams<{ id?: string; projet?: string }>();
  return id ? <EditNeedScreen needId={id} /> : <AddNeedScreen projectId={projet ?? ''} />;
}
