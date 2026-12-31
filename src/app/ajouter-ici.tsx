import { useRouter } from 'expo-router';
import { AddScreen } from '../ui/screens/AddScreen';

/** Même écran que l'onglet, posé sur le meuble : Retour ramène à l'étagère. */
export default function AddHereRoute() {
  const router = useRouter();
  return <AddScreen onBack={() => router.back()} />;
}
