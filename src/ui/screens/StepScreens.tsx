import { useRouter } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View, type TextInput } from 'react-native';
import { cleanName } from '../../domain/names';
import { findProject, projectSteps, stepPosition } from '../../domain/project';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Card } from '../components/Rows';
import { Footer, Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { run } from '../state/actions';
import { useFrozen, useUnsaved } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

/** Reste ouvert après chaque ajout : on en note plusieurs d’affilée. */
export function AddStepScreen({ projectId, parentId }: { projectId: string; parentId: string | null }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const [text, setText] = useState('');
  const [isEmptyRefused, setIsEmptyRefused] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const groups = projectSteps(snapshot, projectId);
  const parent = groups.find(({ step }) => step.id === parentId);
  const steps = parentId === null ? groups.map(({ step }) => step) : (parent?.children ?? []);
  const word = parentId === null ? 'étape' : 'sous-étape';

  /** `typed` : ce que le champ contient vraiment ; l’état peut être en retard sur une saisie rapide. */
  const add = (typed: string) => {
    const name = cleanName(typed);
    setIsEmptyRefused(!name);
    if (!name) return;
    // Vidé tout de suite : on tape déjà l’étape suivante. Une clé par nom, pour ne pas ignorer deux étapes rapprochées.
    setText('');
    input.current?.focus();
    void run(`add-step:${name}`, async () => {
      try {
        // La liste en dessous le montre : un message couvrirait la flèche de retour.
        await inventory.addStep(projectId, name, parentId);
      } catch (error) {
        setText((now) => now || name);
        throw error;
      }
    });
  };

  return (
    <Screen>
      <Header title={`Ajouter une ${word}`} sub={parentId === null ? findProject(snapshot, projectId)?.name : parent?.step.name} onBack={() => go(() => router.back())} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field
          ref={input}
          label="Que faut-il faire ?"
          placeholder="Couper les planches"
          value={text}
          onChangeText={(next) => {
            setText(next);
            setIsEmptyRefused(false);
          }}
          autoFocus
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={({ nativeEvent }) => add(nativeEvent.text)}
          error={isEmptyRefused ? `Écris cette ${word}.` : null}
        />
        {steps.length > 0 && (
          <Card style={styles.list}>
            {steps.map(({ id, name }) => (
              <Txt key={id}>{name}</Txt>
            ))}
          </Card>
        )}
      </ScrollView>
      <Footer atBottom>
        <Button label={`Ajouter cette ${word}`} big onPress={() => add(text)} />
      </Footer>
    </Screen>
  );
}

export function EditStepScreen({ stepId }: { stepId: string }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const found = snapshot.steps.find(({ id }) => id === stepId);
  // Supprimée sur un autre appareil, elle reste à l’écran : enregistrer dira qu’elle n’existe plus.
  const step = useFrozen(found, !found);
  const [edits, setEdits] = useState<{ name?: string; note?: string }>({});
  const initial = { name: step?.name ?? '', note: step?.note ?? '' };
  const input = { ...initial, ...edits };
  const changed = (['name', 'note'] as const).filter((key) => input[key] !== initial[key]);
  const leave = useUnsaved(changed.length > 0, 'Abandonner ta saisie ?', 'Continuer la saisie');
  const isChild = !!step?.parentId;
  const name = cleanName(input.name);

  const save = () => {
    if (!name) return;
    void run('save-step', async () => {
      const undo = await inventory.updateStep(stepId, Object.fromEntries(changed.map((key) => [key, input[key]])));
      leave(() => router.back());
      return changed.length ? { text: `${name} : modifié`, undo } : undefined;
    });
  };

  const move = (by: -1 | 1) =>
    void run('move-step', async () => ({ undo: await inventory.moveStep(stepId, by), text: `${initial.name} : ${by < 0 ? 'monté' : 'descendu'} d’un rang` }));

  const remove = () =>
    void run('remove-step', async () => {
      const undo = await inventory.removeStep(stepId);
      leave(() => router.back());
      return { text: `${initial.name} : supprimé`, undo };
    });

  return (
    <Screen>
      <Header title={isChild ? 'Modifier la sous-étape' : 'Modifier l’étape'} sub={step && findProject(snapshot, step.projectId)?.name} onBack={() => go(() => router.back())} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field label="Que faut-il faire ?" value={input.name} onChangeText={(text) => setEdits((now) => ({ ...now, name: text }))} error={name ? null : 'Cette étape n’a plus de nom.'} />
        <Field label="Remarque" placeholder="2 couches, 12 h entre les deux" value={input.note} onChangeText={(note) => setEdits((now) => ({ ...now, note }))} />
        {step && !isChild && (
          <Button label="Ajouter une sous-étape" variant="outline" onPress={() => go(() => router.push({ pathname: '/projet/etape', params: { projet: step.projectId, dans: step.id } }))} />
        )}
        <View style={styles.actions}>
          {stepPosition(snapshot, stepId, -1) !== null && <Button label="Monter" variant="outline" style={styles.fill} onPress={() => move(-1)} />}
          {stepPosition(snapshot, stepId, 1) !== null && <Button label="Descendre" variant="outline" style={styles.fill} onPress={() => move(1)} />}
        </View>
        <Button label={isChild ? 'Supprimer la sous-étape' : 'Supprimer l’étape'} variant="outline" color={colors.danger} onPress={remove} />
      </ScrollView>
      <Footer atBottom>
        <Button label="Enregistrer" big onPress={save} />
      </Footer>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { gap: 20, padding: 16 },
  list: { gap: 10 },
  actions: { flexDirection: 'row', gap: 8 },
});
