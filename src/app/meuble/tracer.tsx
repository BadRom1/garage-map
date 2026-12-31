import { useLocalSearchParams } from 'expo-router';
import { TraceScreen } from '../../ui/screens/TraceScreen';

export default function TraceRoute() {
  const { id, etagere } = useLocalSearchParams<{ id: string; etagere?: string }>();
  return <TraceScreen furnitureId={id} initialSlot={Math.max(1, Math.trunc(Number(etagere)) || 1)} />;
}
