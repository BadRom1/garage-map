import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { dragFrame, fitInside, grabFrame, mergeFrames, slotAt, type FrameEdits, type Grab } from '../../domain/photo';
import { findFurniture } from '../../domain/places';
import type { Frame, Furniture, Photo } from '../../domain/types';
import { Button, IconButton } from '../components/Button';
import { Frames } from '../components/FurniturePhoto';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { run, type Done } from '../state/actions';
import { useFrozen, useUnsaved } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

type Props = { furnitureId: string; initialSlot: number };

export function TraceScreen({ furnitureId, initialSlot }: Props) {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const found = findFurniture(useSnapshot(), furnitureId);
  // Supprimé sur un autre appareil, il reste à l’écran : enregistrer dira qu’il n’existe plus.
  const furniture = useFrozen(found, !found);
  const [photo] = useState(furniture?.photo ?? null);
  const uri = photo && inventory.getPhotoUri(photo);
  if (furniture && photo && uri) return <Tracer furniture={furniture} photo={photo} uri={uri} initialSlot={Math.min(initialSlot, furniture.slots)} />;
  return (
    <Screen>
      <Header title="Pas de photo à tracer" onBack={() => go(() => router.back())} />
      <Txt style={styles.missing}>Ce meuble n’a pas de photo, ou elle n’est pas encore sur ce téléphone.</Txt>
    </Screen>
  );
}

/** Le bord de l’écran appartient au geste Retour d’Android. */
const EDGE = 28;
/** Un doigt qui bouge moins que ça touche, il ne trace pas. */
const TAP = 8;

type Drag = { grab: Grab; pageX: number; pageY: number };

/** `photo` : celle affichée ici, même si une synchro la remplace pendant ce temps. */
function Tracer({ furniture, photo, uri, initialSlot }: { furniture: Furniture; photo: Photo; uri: string; initialSlot: number }) {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const [pickedSlot, setSlot] = useState(initialSlot);
  // Une synchro a pu retirer des étagères.
  const slot = Math.min(pickedSlot, furniture.slots);
  /** Seulement ce qui a été touché ici : les autres cadres suivent la photo. */
  const [edits, setEdits] = useState<FrameEdits>({});
  /** Le cadre sous le doigt ; undefined quand rien ne bouge. */
  const [draft, setDraft] = useState<Frame | null | undefined>(undefined);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const drag = useRef<Drag | null>(null);
  const leave = useUnsaved(Object.keys(edits).length > 0, 'Abandonner tes cadres ?', 'Continuer');

  const isReplaced = furniture.photo?.id !== photo.id;
  const frames = mergeFrames((isReplaced ? photo : furniture.photo!).frames, edits);
  const size = fitInside(photo, room);
  const word = furniture.kind === 'drawers' ? 'le tiroir' : 'l’étagère';
  const code = `${furniture.letter}${slot}`;

  const travel = ({ pageX, pageY }: { pageX: number; pageY: number }, from: Drag) => ({ x: from.grab.touch.x + pageX - from.pageX, y: from.grab.touch.y + pageY - from.pageY });
  const start = ({ nativeEvent: { locationX: x, locationY: y, pageX, pageY } }: GestureResponderEvent) => {
    drag.current = { grab: grabFrame(frames[slot], { x, y }, size), pageX, pageY };
  };
  const move = ({ nativeEvent }: GestureResponderEvent) => {
    // Un second doigt ferait sauter le cadre.
    if (drag.current && nativeEvent.touches.length < 2) setDraft(dragFrame(drag.current.grab, travel(nativeEvent, drag.current), size));
  };
  const cancel = () => {
    drag.current = null;
    setDraft(undefined);
  };
  const end = ({ nativeEvent }: GestureResponderEvent) => {
    const from = drag.current;
    cancel();
    if (!from) return;
    const point = travel(nativeEvent, from);
    const { touch } = from.grab;
    if (Math.hypot(point.x - touch.x, point.y - touch.y) < TAP) {
      const touched = slotAt(frames, furniture.slots, touch, size);
      if (touched) setSlot(touched);
      return;
    }
    const frame = dragFrame(from.grab, point, size);
    if (frame) setEdits((now) => ({ ...now, [slot]: frame }));
  };

  const write = async (): Promise<Done> => {
    const undo = await inventory.setFrames(furniture.id, photo, edits);
    leave(() => router.back());
    return { text: `Meuble ${furniture.letter} : cadres enregistrés`, undo };
  };
  const save = () => {
    if (!Object.keys(edits).length) return go(() => router.back());
    const { photo: current } = findFurniture(inventory.getSnapshot(), furniture.id) ?? { photo };
    if (current?.id === photo.id) return void run('save-frames', write);
    Alert.alert('La photo a changé', `Elle a été ${current ? 'remplacée' : 'supprimée'} sur un autre appareil pendant que tu traçais. Garder la tienne, avec tes cadres ?`, [
      { text: 'Continuer', style: 'cancel' },
      { text: 'Abandonner la mienne', style: 'destructive', onPress: () => leave(() => router.back()) },
      { text: 'Garder la mienne', onPress: () => void run('save-frames', write) },
    ]);
  };

  const shown = draft === undefined ? frames : mergeFrames(frames, { [slot]: draft });
  const isLast = slot === furniture.slots;
  return (
    <View style={styles.screen}>
      <Header title={`Trace ${word} ${code}`} sub={`${slot} sur ${furniture.slots}`} onBack={() => go(() => router.back())} />
      <Txt color={colors.white} style={styles.help}>
        {frames[slot] ? 'Glisse un coin du cadre pour le corriger, ou retrace-le ailleurs.' : 'Glisse ton doigt d’un coin à l’autre.'}
      </Txt>
      <View style={styles.room} onLayout={({ nativeEvent: { layout } }) => setRoom({ width: layout.width, height: layout.height })}>
        <View
          style={size}
          accessible
          accessibilityLabel={`Photo du meuble ${furniture.letter}. ${frames[slot] ? 'Cette zone a un cadre' : 'Cette zone n’a pas de cadre'}. Il se trace au doigt.`}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={start}
          onResponderMove={move}
          onResponderRelease={end}
          onResponderTerminate={cancel}>
          <Frames uri={uri} frames={shown} furniture={furniture} litSlot={slot} />
        </View>
      </View>
      <View style={[styles.controls, { paddingBottom: bottom + 8 }]}>
        <View style={styles.steps}>
          <IconButton icon="up" label="Zone précédente" color={colors.white} disabled={slot === 1} onPress={() => setSlot(slot - 1)} />
          <Button label="Effacer" variant="light" accessibilityLabel={`Effacer le cadre ${code}`} style={styles.step} onPress={() => frames[slot] && setEdits((now) => ({ ...now, [slot]: null }))} />
          {!isLast && <Button label={frames[slot] ? 'Suivant' : 'Passer'} variant={frames[slot] ? 'primary' : 'light'} style={styles.step} onPress={() => setSlot(slot + 1)} />}
        </View>
        <Button label="Enregistrer" variant={isLast ? 'primary' : 'light'} big onPress={save} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.ink },
  // Deux lignes : sinon la photo bouge quand le texte change.
  help: { minHeight: 56, paddingHorizontal: 16, paddingTop: 10, textAlign: 'center' },
  room: { flex: 1, marginHorizontal: EDGE, marginVertical: 12, alignItems: 'center', justifyContent: 'center' },
  controls: { gap: 8, paddingHorizontal: 16 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  step: { flexGrow: 1 },
  missing: { padding: 16 },
});
