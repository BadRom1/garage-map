import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { cleanName } from '../../domain/names';
import { findProject } from '../../domain/project';
import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Footer, Header, Screen } from '../components/Screen';
import { run } from '../state/actions';
import { useFrozen, useUnsaved } from '../state/hooks';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';

export function ProjectFormScreen({ projectId }: { projectId: string | null }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const found = projectId ? findProject(snapshot, projectId) : null;
  // Supprimé sur un autre appareil, il reste à l’écran : enregistrer dira qu’il n’existe plus.
  const existing = useFrozen(found, !found);

  /** Seulement ce qui a été touché ici : le reste suit le projet, que la synchro peut changer entre-temps. */
  const [edits, setEdits] = useState<{ name?: string; notes?: string }>({});
  const initial = { name: existing?.name ?? '', notes: existing?.notes ?? '' };
  const input = { ...initial, ...edits };
  const [submitted, setSubmitted] = useState(false);
  const changed = (['name', 'notes'] as const).filter((key) => input[key] !== initial[key]);
  const leave = useUnsaved(changed.length > 0, 'Abandonner ta saisie ?', 'Continuer la saisie');

  const save = () => {
    setSubmitted(true);
    const name = cleanName(input.name);
    if (!name) return;
    void run('save-project', async () => {
      if (existing) {
        const undo = await inventory.updateProject(existing.id, Object.fromEntries(changed.map((key) => [key, input[key]])));
        leave(() => router.back());
        return { text: `${name} : modifié`, undo };
      }
      const { id } = await inventory.addProject(name);
      if (input.notes) await inventory.updateProject(id, { notes: input.notes });
      leave(() => router.replace({ pathname: '/projet/[id]', params: { id } }));
      return { text: `${name} : créé` };
    });
  };

  const remove = (id: string, name: string) =>
    void run('remove-project', async () => {
      const undo = await inventory.removeProject(id);
      leave(() => router.dismissTo('/projets'));
      return { text: `${name} : supprimé`, undo };
    });

  return (
    <Screen>
      <Header title={existing ? 'Modifier le projet' : 'Nouveau projet'} onBack={() => go(() => router.back())} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Field
          label="Nom du projet"
          placeholder="Étagère du salon"
          value={input.name}
          onChangeText={(name) => setEdits((now) => ({ ...now, name }))}
          autoFocus={!projectId}
          error={submitted && !cleanName(input.name) ? 'Donne un nom à ce projet.' : null}
        />
        <Field label="Notes" placeholder="1,20 m du sol" value={input.notes} onChangeText={(notes) => setEdits((now) => ({ ...now, notes }))} multiline textAlignVertical="top" style={styles.notes} />
        {existing && <Button label="Supprimer le projet" variant="outline" onPress={() => remove(existing.id, existing.name)} />}
      </ScrollView>
      <Footer atBottom>
        <Button label={existing ? 'Enregistrer' : 'Créer le projet'} big onPress={save} />
      </Footer>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { gap: 20, padding: 16 },
  notes: { minHeight: 120 },
});
