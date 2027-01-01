import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { itemCode } from '../../domain/places';
import { findProject, progressOf, projectNeeds, projectSteps, type NeedStatus } from '../../domain/project';
import type { Project, Step } from '../../domain/types';
import { Button, ripple } from '../components/Button';
import { Icon } from '../components/Icon';
import { ActionRow, blockEdge, Card, EmptyCard, PlaceRow } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { TabBar } from '../components/TabBar';
import { SectionTitle, Txt } from '../components/Txt';
import { needAction, needText, progressText, readyText } from '../labels';
import { run } from '../state/actions';
import { useInventory, useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors, TOUCH } from '../theme';

export function ProjectScreen({ projectId }: { projectId: string }) {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const project = findProject(snapshot, projectId);
  const back = () => go(() => router.back());

  return (
    <Screen>
      {project ? (
        <Content project={project} onBack={back} />
      ) : (
        <>
          <Header title="Projet" onBack={back} />
          <View style={[styles.fill, styles.content]}>
            <EmptyCard title="Ce projet n’existe plus" text="Il a été supprimé, ou l’inventaire a été remplacé." action="Voir les projets" onPress={() => go(() => router.dismissTo('/projets'))} />
          </View>
        </>
      )}
      <TabBar active="projets" stacked />
    </Screen>
  );
}

function Content({ project, onBack }: { project: Project; onBack: () => void }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { id, name, notes, doneAt } = project;
  const steps = projectSteps(snapshot, id).flatMap(({ step, children }) => [step, ...children]);
  const progress = progressOf(snapshot, id);
  const { missing, tools, supplies } = projectNeeds(snapshot, id);
  const ready = readyText({ missing: missing.length, needs: missing.length + tools.length + supplies.length, done: progress.done });
  const edit = () => go(() => router.push({ pathname: '/projet/formulaire', params: { id } }));

  const finish = (isDone: boolean) =>
    void run(`done:${id}`, async () => ({ undo: await inventory.setProjectDone(id, isDone), text: `${name} : ${isDone ? 'terminé' : 'en cours'}` }));

  return (
    <>
      <Header
        title={name}
        sub={doneAt === null ? [progressText(progress), ready].filter(Boolean).join(' · ') : 'Terminé'}
        onBack={onBack}
        right={<Button label="Modifier" variant="light" accessibilityLabel="Modifier le projet" onPress={edit} />}
      />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content}>
        <View>
          <SectionTitle>Étapes</SectionTitle>
          {steps.map((step, i) => (
            <StepRow key={step.id} step={step} first={i === 0} last={i === steps.length - 1} />
          ))}
          <Button
            label="Ajouter une étape"
            variant="outline"
            big
            style={steps.length > 0 && styles.add}
            onPress={() => go(() => router.push({ pathname: '/projet/etape', params: { projet: id } }))}
          />
        </View>
        {!!notes && (
          <View>
            <SectionTitle>Notes</SectionTitle>
            <Card>
              <Txt selectable>{notes}</Txt>
            </Card>
          </View>
        )}
        <Needs title="Il manque" needs={missing} />
        <Needs title="Outils" needs={tools} />
        <Needs title="Matériel" needs={supplies} />
        <View style={styles.group}>
          {missing.length + tools.length + supplies.length === 0 && <SectionTitle>Ce qu’il faut</SectionTitle>}
          <Button label="Ajouter un besoin" variant="outline" big onPress={() => go(() => router.push({ pathname: '/projet/besoin', params: { projet: id } }))} />
          <Button label={doneAt === null ? 'Projet terminé' : 'Reprendre ce projet'} variant="light" big onPress={() => finish(doneAt === null)} />
        </View>
      </ScrollView>
    </>
  );
}

function StepRow({ step, first, last }: { step: Step; first: boolean; last: boolean }) {
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  const { id, name, note, isDone, parentId } = step;
  // L’annulation se fait d’un second appui : un message à chaque case serait de trop.
  const toggle = () =>
    void run(`step:${id}`, async () => {
      await inventory.setStepDone(id, !isDone);
    });
  return (
    <View style={[styles.step, parentId !== null && styles.child, blockEdge(first, last)]}>
      <Pressable onPress={toggle} accessibilityRole="checkbox" accessibilityState={{ checked: isDone }} accessibilityLabel={name} android_ripple={{ ...ripple, borderless: true, radius: 24 }} style={styles.check}>
        <View style={[styles.box, isDone && styles.boxOn]}>{isDone && <Icon name="check" size={18} width={3} color={colors.white} />}</View>
      </Pressable>
      <Pressable onPress={() => go(() => router.push({ pathname: '/projet/etape', params: { id } }))} accessibilityRole="button" accessibilityLabel={`Modifier : ${[name, note].filter(Boolean).join(', ')}`} android_ripple={ripple} style={styles.stepText}>
        <Txt weight="semibold" color={isDone ? colors.muted : colors.ink} style={isDone && styles.struck}>
          {name}
        </Txt>
        {!!note && (
          <Txt size={14} color={colors.muted}>
            {note}
          </Txt>
        )}
      </Pressable>
    </View>
  );
}

function Needs({ title, needs }: { title: string; needs: readonly NeedStatus[] }) {
  const snapshot = useSnapshot();
  const inventory = useInventory();
  const router = useRouter();
  const { go } = useGo();
  if (!needs.length) return null;

  const act = ({ need, item }: NeedStatus, { does }: NonNullable<ReturnType<typeof needAction>>) => {
    const name = item?.name ?? need.name;
    void run(`need:${need.id}`, async () => {
      if (does === 'putBack') return { undo: await inventory.setOut(item!.id, false), text: `${name} : à sa place` };
      const undo = item ? await inventory.setStock(item.id, does === 'buy' ? 'out' : 'ok') : await inventory.setNeedState(need.id, does === 'buy' ? 'toBuy' : 'here');
      return { undo, text: `${name} : ${does === 'buy' ? 'ajouté à tes courses' : 'racheté'}` };
    });
  };

  return (
    <View>
      <SectionTitle>{title}</SectionTitle>
      {needs.map((status, i) => {
        const { need, item } = status;
        const action = needAction(status);
        const row = {
          name: item?.name ?? need.name,
          sub: needText(snapshot, status),
          onPress: () => go(() => router.push({ pathname: '/projet/besoin', params: { id: need.id } })),
          first: i === 0,
          last: i === needs.length - 1,
        };
        return action ? (
          <ActionRow key={need.id} {...row} action={action.label} onAction={() => act(status, action)} />
        ) : (
          <PlaceRow key={need.id} {...row} code={item ? itemCode(snapshot, item) : undefined} />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { gap: 22, padding: 16, paddingBottom: 108 },
  group: { gap: 12 },
  add: { marginTop: 12 },
  step: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white },
  child: { paddingLeft: 32 },
  check: { width: TOUCH + 4, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  box: { width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: colors.teal, backgroundColor: colors.teal },
  stepText: { flex: 1, minHeight: 56, justifyContent: 'center', paddingVertical: 8, paddingRight: 14 },
  struck: { textDecorationLine: 'line-through' },
});
