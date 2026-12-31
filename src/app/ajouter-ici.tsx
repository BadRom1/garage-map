import { useRouter } from 'expo-router';
import { AddScreen } from '../ui/screens/AddScreen';
import { useGo } from '../ui/state/navigation';

/** Même écran que l'onglet, posé sur le meuble : Retour ramène à l'étagère. */
export default function AddHereRoute() {
  const router = useRouter();
  const { go } = useGo();
  return <AddScreen onBack={() => go(() => router.back())} />;
}
