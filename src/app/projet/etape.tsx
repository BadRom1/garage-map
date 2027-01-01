import { useLocalSearchParams } from 'expo-router';
import { AddStepScreen, EditStepScreen } from '../../ui/screens/StepScreens';

/** `id` : modifier cette étape. Sinon, en ajouter à `projet`, sous l’étape `dans` si elle est donnée. */
export default function StepRoute() {
  const { id, projet, dans } = useLocalSearchParams<{ id?: string; projet?: string; dans?: string }>();
  return id ? <EditStepScreen stepId={id} /> : <AddStepScreen projectId={projet ?? ''} parentId={dans ?? null} />;
}
