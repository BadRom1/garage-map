import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { progressOf, projectNeeds } from '../../domain/project';
import type { Project } from '../../domain/types';
import { Button, ripple } from '../components/Button';
import { EmptyCard } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { progressText, readyText } from '../labels';
import { useSnapshot } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

export function ProjectsScreen() {
  const { projects } = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const [isDoneShown, setIsDoneShown] = useState(false);
  const ongoing = projects.filter(({ doneAt }) => doneAt === null);
  const done = projects.filter(({ doneAt }) => doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!);
  const create = () => go(() => router.push('/projet/formulaire'));
  const doneText = done.length > 1 ? `les ${done.length} projets terminés` : 'le projet terminé';

  return (
    <Screen>
      <Header title="Projets" sub={ongoing.length ? `${ongoing.length} en cours` : 'Aucun en cours'} />
      <ScrollView contentContainerStyle={styles.content}>
        {projects.length === 0 ? (
          <EmptyCard
            title="Aucun projet pour l’instant"
            text="Note ses étapes et ce qu’il te faut : l’appli te dit ce qui manque dans ton garage avant de commencer."
            action="Nouveau projet"
            onPress={create}
          />
        ) : (
          <>
            {ongoing.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
            <Button label="Nouveau projet" variant="outline" big onPress={create} />
          </>
        )}
        {done.length > 0 && <Button label={`${isDoneShown ? 'Cacher' : 'Voir'} ${doneText}`} variant="link" color={colors.teal} onPress={() => setIsDoneShown(!isDoneShown)} />}
        {isDoneShown && done.map((project) => <ProjectCard key={project.id} project={project} />)}
      </ScrollView>
    </Screen>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const snapshot = useSnapshot();
  const router = useRouter();
  const { go } = useGo();
  const progress = progressOf(snapshot, project.id);
  const { missing, tools, supplies } = projectNeeds(snapshot, project.id);
  const ready = project.doneAt === null ? readyText({ missing: missing.length, needs: missing.length + tools.length + supplies.length, done: progress.done }) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[project.name, progressText(progress), ready].filter(Boolean).join(', ')}
      android_ripple={ripple}
      onPress={() => go(() => router.push({ pathname: '/projet/[id]', params: { id: project.id } }))}
      style={styles.card}>
      <Txt size={20} weight="bold">
        {project.name}
      </Txt>
      <Txt size={15} color={colors.muted}>
        {progressText(progress)}
      </Txt>
      {progress.total > 0 && (
        <View style={styles.track}>
          <View style={[styles.bar, { width: `${(100 * progress.done) / progress.total}%` }]} />
        </View>
      )}
      {!!ready && (
        <Txt size={15} weight="semibold" color={missing.length ? colors.danger : colors.teal}>
          {ready}
        </Txt>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, padding: 16, paddingBottom: 108 },
  card: { gap: 4, padding: 16, borderRadius: 14, backgroundColor: colors.white, overflow: 'hidden' },
  track: { height: 7, marginVertical: 6, borderRadius: 4, backgroundColor: colors.soft, overflow: 'hidden' },
  bar: { height: 7, borderRadius: 4, backgroundColor: colors.teal },
});
