import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, AppState, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SyncReport, SyncRun } from '../../domain/synchronizer';
import { Button } from '../components/Button';
import { CodeScanner } from '../components/CodeScanner';
import { DuplicatesCard } from '../components/DuplicatesCard';
import { QrCode } from '../components/QrCode';
import { Card } from '../components/Rows';
import { Header, Screen } from '../components/Screen';
import { Txt } from '../components/Txt';
import { countsText, dateText } from '../labels';
import { errorText, run as runOnce } from '../state/actions';
import { useBack } from '../state/hooks';
import { useAutoSync, useSynchronizer, useSyncStatus } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

type Side = 'show' | 'scan';
type Step =
  | { name: 'status' | 'choice' }
  | { name: 'camera' }
  | { name: 'waiting'; text: string }
  | { name: 'code'; code: string }
  | { name: 'done'; report: SyncReport }
  | { name: 'failed'; message: string; side: Side };

const EXCHANGING: Step = { name: 'waiting', text: 'Échange en cours. Garde l’appli ouverte sur les deux téléphones. Les photos peuvent prendre un moment.' };

export function SyncScreen() {
  const synchronizer = useSynchronizer();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const { isPaired } = useSyncStatus();
  const [step, setStep] = useState<Step>({ name: isPaired ? 'status' : 'choice' });
  /** La synchro en cours ; une autre valeur dès qu’elle est abandonnée, pour ignorer ce qu’elle dira encore. */
  const current = useRef<{ side: Side; run?: SyncRun } | null>(null);

  const abandon = () => {
    current.current?.run?.stop();
    current.current = null;
  };

  const start = async (side: Side, open: (isCurrent: () => boolean) => Promise<SyncRun>) => {
    abandon();
    const mine: { side: Side; run?: SyncRun } = { side };
    current.current = mine;
    const isCurrent = () => current.current === mine;
    try {
      const run = await open(isCurrent);
      if (!isCurrent()) return run.stop();
      mine.run = run;
      const report = await run.report;
      if (isCurrent()) setStep({ name: 'done', report });
    } catch (error) {
      if (isCurrent()) setStep({ name: 'failed', message: errorText(error), side });
    } finally {
      if (isCurrent()) current.current = null;
    }
  };

  const show = () => {
    setStep({ name: 'waiting', text: 'Préparation du code…' });
    void start('show', async (isCurrent) => {
      const run = await synchronizer.show(() => isCurrent() && setStep(EXCHANGING));
      if (isCurrent()) setStep({ name: 'code', code: run.code });
      return run;
    });
  };
  const scan = (code: string) => {
    setStep(EXCHANGING);
    void start('scan', async () => synchronizer.scan(code));
  };
  const openCamera = () => setStep({ name: 'camera' });

  const leave = useEffectEvent(abandon);
  useEffect(() => () => leave(), []);

  const pause = useEffectEvent(() => {
    if (!current.current) return;
    const { side } = current.current;
    abandon();
    setStep({ name: 'failed', message: 'La synchro s’est arrêtée quand tu as quitté l’appli. Rien n’est abîmé : recommence.', side });
  });
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') pause();
    });
    return () => subscription.remove();
  }, []);

  /** Le début de cet écran, d’où Retour le quitte. */
  const home = isPaired ? 'status' : 'choice';
  const isOver = step.name === home || step.name === 'done';
  const goTo = (name: 'status' | 'choice') => {
    abandon();
    setStep({ name });
  };
  const restart = () => goTo(step.name === 'choice' ? home : 'choice');
  useBack(!isOver, restart);

  return (
    <Screen>
      <Header title="Synchro" onBack={() => (isOver ? go(() => router.back()) : restart())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        {step.name === 'status' && <Status onPairAgain={() => goTo('choice')} onForgotten={() => goTo('choice')} />}
        {step.name === 'choice' && (
          <>
            <Card style={styles.card}>
              <Title>Associe les deux téléphones</Title>
              <Txt>Connecte-les au même Wi-Fi et ouvre cet écran sur chacun. L’un affiche un code, l’autre le scanne. C’est à faire une seule fois : ensuite, ils se synchronisent tout seuls.</Txt>
              <Txt>Les deux inventaires seront réunis : ce qui a été ajouté, modifié ou supprimé sur l’un le sera sur l’autre. Si la même chose a changé des deux côtés, le dernier changement gagne.</Txt>
            </Card>
            <Button label="Afficher le code" big onPress={show} />
            <Button label="Scanner le code" variant="dark" big onPress={openCamera} />
          </>
        )}
        {step.name === 'camera' && <CodeScanner onCode={scan} />}
        {step.name === 'waiting' && (
          <Card style={styles.card}>
            <KeepAwake />
            <ActivityIndicator size="large" color={colors.teal} />
            <Txt accessibilityLiveRegion="polite" style={styles.center}>
              {step.text}
            </Txt>
          </Card>
        )}
        {step.name === 'code' && (
          <Card style={styles.code}>
            <KeepAwake />
            <Txt accessibilityLiveRegion="polite">Sur l’autre téléphone, choisis « Scanner le code » et vise cet écran.</Txt>
            <QrCode text={step.code} label="QR code à scanner avec l’autre téléphone" />
            <Txt size={15} color={colors.muted}>
              Ce code sert une seule fois, pendant 3 minutes. Ne le montre à personne d’autre : il donne accès à ton inventaire.
            </Txt>
          </Card>
        )}
        {step.name === 'done' && (
          <>
            <Card style={styles.card}>
              <Title>Les deux téléphones sont d’accord</Title>
              <Txt>Reçu de l’autre téléphone : {countsText(step.report.received)}.</Txt>
              <Txt>Envoyé à l’autre téléphone : {countsText(step.report.sent)}.</Txt>
              <Txt>Ils sont maintenant associés : la synchro se fera toute seule quand l’appli sera ouverte sur les deux, sur le même Wi-Fi.</Txt>
            </Card>
            <DuplicatesCard />
            <Button label="Terminé" big onPress={() => go(() => router.back())} />
          </>
        )}
        {step.name === 'failed' && (
          <>
            <Card style={styles.card}>
              <Title>La synchro n’est pas terminée</Title>
              <Txt>{step.message}</Txt>
            </Card>
            <Button label={step.side === 'show' ? 'Afficher un nouveau code' : 'Scanner un code'} big onPress={step.side === 'show' ? show : openCamera} />
            <Button label="Revenir au choix" variant="outline" big onPress={restart} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Status({ onPairAgain, onForgotten }: { onPairAgain: () => void; onForgotten: () => void }) {
  const autoSync = useAutoSync();
  const { syncedAt, isBusy, problem } = useSyncStatus();

  const forget = () =>
    Alert.alert('Oublier l’autre téléphone ?', 'Ils ne se synchroniseront plus. Chacun garde son inventaire. Pour recommencer, il faudra scanner un nouveau code.', [
      { text: 'Garder l’association', style: 'cancel' },
      {
        text: 'Oublier',
        style: 'destructive',
        onPress: () =>
          void runOnce('forget', async () => {
            await autoSync.forget();
            onForgotten();
          }),
      },
    ]);

  return (
    <>
      <Card style={styles.card}>
        <Title>Associé à l’autre téléphone</Title>
        <Txt>La synchro se fait toute seule quand l’appli est ouverte sur les deux, sur le même Wi-Fi.</Txt>
        {syncedAt !== null && <Txt weight="semibold">Dernière synchro : {dateText(syncedAt, Date.now())}.</Txt>}
        {!!problem && (
          <Txt color={colors.danger} accessibilityLiveRegion="polite">
            {problem}
          </Txt>
        )}
      </Card>
      {isBusy ? (
        <Card style={styles.busy}>
          <ActivityIndicator color={colors.teal} />
          <Txt accessibilityLiveRegion="polite">Synchro en cours…</Txt>
        </Card>
      ) : (
        <Button label="Synchroniser maintenant" big onPress={() => autoSync.syncNow()} />
      )}
      <DuplicatesCard />
      <Button label="Associer à nouveau" variant="outline" big onPress={onPairAgain} />
      <Button label="Oublier l’autre téléphone" variant="link" onPress={forget} />
    </>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <Txt size={20} weight="bold" accessibilityRole="header" accessibilityLiveRegion="polite">
    {children}
  </Txt>
);

/** L’écran qui s’éteint mettrait l’appli en arrière-plan et arrêterait l’écoute. */
function KeepAwake() {
  useKeepAwake();
  return null;
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 16 },
  card: { gap: 12 },
  code: { gap: 12, paddingHorizontal: 12 },
  busy: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 8 },
  center: { textAlign: 'center' },
});
