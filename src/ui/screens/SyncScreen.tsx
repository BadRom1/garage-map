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
import { useNow } from '../state/clock';
import { useBack } from '../state/hooks';
import { useAutoSync, useSynchronizer, useSyncStatus } from '../state/InventoryProvider';
import { useGo } from '../state/navigation';
import { colors } from '../theme';

type Side = 'show' | 'scan';
type Step =
  | { name: 'status' | 'choice' | 'key' }
  | { name: 'camera' }
  | { name: 'waiting'; text: string }
  | { name: 'code'; code: string }
  | { name: 'done'; report: SyncReport }
  | { name: 'failed'; message: string; side: Side };

const EXCHANGING: Step = { name: 'waiting', text: 'Échange en cours. Garde l’appli ouverte sur les deux appareils. Les photos peuvent prendre un moment.' };

export function SyncScreen() {
  const synchronizer = useSynchronizer();
  const router = useRouter();
  const { go } = useGo();
  const { bottom } = useSafeAreaInsets();
  const autoSync = useAutoSync();
  const { hasGroup } = useSyncStatus();
  const [step, setStep] = useState<Step>({ name: hasGroup ? 'status' : 'choice' });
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
  const changeKey = () =>
    void runOnce('change-key', async () => {
      await autoSync.changeKey();
      show();
    });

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
  const home = hasGroup ? 'status' : 'choice';
  const isOver = step.name === home || step.name === 'done';
  const goTo = (name: 'status' | 'choice' | 'key') => {
    abandon();
    setStep({ name });
  };
  const restart = () => goTo(step.name === 'choice' || step.name === 'key' ? home : 'choice');
  useBack(!isOver, restart);

  return (
    <Screen>
      <Header title="Synchro" onBack={() => (isOver ? go(() => router.back()) : restart())} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        {step.name === 'status' && <Status onAdd={() => goTo('choice')} onExclude={() => goTo('key')} onLeft={() => goTo('choice')} />}
        {step.name === 'choice' && (
          <>
            <Card style={styles.card}>
              <Title>{hasGroup ? 'Ajoute un appareil' : 'Associe deux appareils'}</Title>
              <Txt>
                Connecte-les au même Wi-Fi et ouvre cet écran sur chacun. L’un affiche un code, l’autre le scanne, dans le sens que tu veux. C’est à faire une seule fois : ensuite, ils se
                synchronisent tout seuls. Si l’un des deux fait déjà partie d’un groupe, l’autre le rejoint.
              </Txt>
              {hasGroup && (
                <Txt weight="semibold">Si chacun a déjà un groupe différent, celui qui scanne quitte le sien pour rejoindre celui de l’appareil qui affiche le code.</Txt>
              )}
              <Txt>Les deux inventaires seront réunis : ce qui a été ajouté, modifié ou supprimé sur l’un le sera sur l’autre. Si la même chose a changé des deux côtés, le dernier changement gagne.</Txt>
            </Card>
            <Button label="Afficher le code" big onPress={show} />
            <Button label="Scanner le code" variant="dark" big onPress={openCamera} />
          </>
        )}
        {step.name === 'key' && (
          <>
            <Card style={styles.card}>
              <Title>Exclure un appareil perdu ou vendu</Title>
              <Txt>Cet appareil va changer de clé, puis afficher un code. Fais-le scanner par chaque appareil à garder, avec un nouveau code à chaque fois.</Txt>
              <Txt weight="semibold">Ceux qui n’ont pas encore scanné, l’appareil exclu compris, continuent à se synchroniser entre eux avec l’ancienne clé.</Txt>
              <Txt>L’appareil exclu garde l’inventaire et les photos qu’il a déjà.</Txt>
              <Txt>Ne scanne pas le code d’un appareil qui a encore l’ancienne clé : tu reviendrais dans l’ancien groupe.</Txt>
            </Card>
            <Button label="Changer la clé et afficher le code" big onPress={changeKey} />
          </>
        )}
        {step.name === 'camera' && (
          <>
            {hasGroup && <Txt weight="semibold">Si l’autre appareil a un groupe différent, celui-ci quittera le sien pour le rejoindre.</Txt>}
            <CodeScanner
              hint="Vise le QR code affiché sur l’autre appareil."
              purpose="lire le code de l’autre appareil"
              fallback="Tu peux aussi inverser les rôles : affiche le code ici et scanne-le avec l’autre appareil."
              onCode={scan}
            />
          </>
        )}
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
            <Txt accessibilityLiveRegion="polite">Sur l’autre appareil, choisis « Scanner le code » et vise cet écran.</Txt>
            <QrCode text={step.code} label="QR code à scanner avec l’autre appareil" />
            <Txt size={15} color={colors.muted}>
              Ce code sert une seule fois, pendant 3 minutes. Ne le montre à personne d’autre : il donne accès à ton inventaire, et à la synchro avec tous tes appareils.
            </Txt>
          </Card>
        )}
        {step.name === 'done' && (
          <>
            <Card style={styles.card}>
              <Title>Les deux appareils sont d’accord</Title>
              <Txt>Reçu de l’autre appareil : {countsText(step.report.received)}.</Txt>
              <Txt>Envoyé à l’autre appareil : {countsText(step.report.sent)}.</Txt>
              {step.report.hasLeftGroup && <Txt weight="semibold">Cet appareil a quitté son ancien groupe pour rejoindre celui de l’autre.</Txt>}
              <Txt>La synchro se fera maintenant toute seule quand l’appli sera ouverte sur les deux, sur le même Wi-Fi.</Txt>
            </Card>
            <DuplicatesCard />
            <Button label="Terminé" big onPress={() => go(() => router.back())} />
            <Button label="Ajouter un autre appareil" variant="outline" big onPress={() => goTo('choice')} />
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

function Status({ onAdd, onExclude, onLeft }: { onAdd: () => void; onExclude: () => void; onLeft: () => void }) {
  const autoSync = useAutoSync();
  const { syncedAt, isBusy, problem } = useSyncStatus();
  const now = useNow();

  const leave = () =>
    Alert.alert('Quitter le groupe ?', 'Cet appareil garde son inventaire, mais ne se synchronisera plus. Les autres continuent sans lui. Pour revenir, il faudra scanner un nouveau code.', [
      { text: 'Rester', style: 'cancel' },
      {
        text: 'Quitter',
        style: 'destructive',
        onPress: () =>
          void runOnce('leave-group', async () => {
            await autoSync.leave();
            onLeft();
          }),
      },
    ]);

  return (
    <>
      <Card style={styles.card}>
        <Title>Synchro automatique</Title>
        <Txt>Tes appareils se synchronisent tout seuls dès que l’appli est ouverte sur deux d’entre eux, sur le même Wi-Fi.</Txt>
        {syncedAt !== null && <Txt weight="semibold">Dernière synchro : {dateText(syncedAt, now)}.</Txt>}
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
      <Button label="Ajouter un appareil" variant="outline" big onPress={onAdd} />
      <Button label="Exclure un appareil perdu ou vendu" variant="link" onPress={onExclude} />
      <Button label="Quitter le groupe" variant="link" onPress={leave} />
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
