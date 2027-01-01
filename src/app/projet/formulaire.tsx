import { useLocalSearchParams } from 'expo-router';
import { ProjectFormScreen } from '../../ui/screens/ProjectFormScreen';

export default function ProjectFormRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <ProjectFormScreen projectId={id ?? null} />;
}
