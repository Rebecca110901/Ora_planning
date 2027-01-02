import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Corinthia_400Regular } from '@expo-google-fonts/corinthia';
import {
  CormorantGaramond_500Medium,
  CormorantGaramond_500Medium_Italic,
  CormorantGaramond_600SemiBold_Italic,
} from '@expo-google-fonts/cormorant-garamond';
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold } from '@expo-google-fonts/dm-sans';
import { StoreProvider } from '@/data/StoreProvider';
import { TaskSheetProvider } from '@/ui/TaskSheet';
import { UpdateBanner } from '@/ui/UpdateBanner';
import { usePushSync } from '@/data/usePushSync';
import { requestPersistentStorage, startCloudBackup } from '@/data/backup';
import { ensureDefaults } from '@/data/defaults';
import { movementData, syncPlanner } from '@/domain/movement';
import { toLocalDate } from '@/domain/time';
import { useStore } from '@/data/StoreProvider';

function PushSync() {
  usePushSync();
  return null;
}

/** Antrenamentele alese pentru planner rămân sincronizate (fără duplicate), inclusiv la schimbarea zilei. */
function WellnessPlannerSync() {
  const store = useStore();
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        const profile = store.all('profile')[0];
        if (!profile) return;
        const d = movementData((k) => store.all(k));
        const today = toLocalDate(new Date(), profile.timezone);
        if (d.settings?.plan.some((p) => p.showInPlanner) || d.settings?.planPhases?.length || store.all('tasks').some((x) => x.workoutKey && !x.deletedAt)) await syncPlanner(store, d, today, profile.timezone);
        if (store.all('plannedSessions').length || store.all('tasks').some((x) => x.movementSessionId)) await syncSessions(store, today, profile.timezone);
        await syncWellnessPlanner(store, today, profile.timezone);
      } catch { /* se reîncearcă la următoarea schimbare */ } finally { running = false; }
    };
    const schedule = () => { if (t) clearTimeout(t); t = setTimeout(run, 1500); };
    void run();
    const unsub = store.subscribe((ch) => { if (['wellnessSettings', 'planOverrides', 'workoutRoutines', 'supplements', 'doseLogs', 'healthItems', 'tasks', 'workouts', 'habits', 'plannedSessions', 'trainingPrograms', 'skinDayLogs', 'skinSchedules'].some((k) => ch.has(k as never))) schedule(); });
    const daily = setInterval(run, 30 * 60 * 1000);
    return () => { unsub(); clearInterval(daily); if (t) clearTimeout(t); };
  }, [store]);
  return null;
}

function CloudBackup() {
  const store = useStore();
  useEffect(() => {
    void requestPersistentStorage();
    const c = startCloudBackup(store, () => ensureDefaults(store));
    return () => c.stop();
  }, [store]);
  return null;
}
import { Button, EmptyState } from '@/ui/components';
import { Logo } from '@/ui/brand';
import { MenuGrocerySync } from '@/ui/menuUi';
import { syncSessions } from '@/domain/movementProgram';
import { syncWellnessPlanner } from '@/domain/wellnessPlanner';
import { colors } from '@/ui/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Corinthia_400Regular,
    CormorantGaramond_500Medium,
    CormorantGaramond_500Medium_Italic,
    CormorantGaramond_600SemiBold_Italic,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
  });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded, error]);

  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: colors.surface }} />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <StatusBar style="dark" />
      <StoreProvider
        fallback={
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, gap: 16 }}>
            <Logo size={48} descriptor />
            <ActivityIndicator color={colors.primary} accessibilityLabel="Se încarcă datele" />
          </View>
        }
        errorView={(message, retry) => (
          <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.surface }}>
            <EmptyState
              title="Datele nu au putut fi deschise."
              body={`Nimic nu a fost șters. Detalii: ${message}`}
              action={<Button label="Încearcă din nou" onPress={retry} />}
            />
          </View>
        )}
      >
        <TaskSheetProvider>
        <PushSync />
        <CloudBackup />
        <WellnessPlannerSync />
        <MenuGrocerySync />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
          <Stack.Screen name="module/[id]" />
          <Stack.Screen name="categories" />
          <Stack.Screen name="memory" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="projects/index" />
          <Stack.Screen name="projects/[id]" />
          <Stack.Screen name="goals/index" />
          <Stack.Screen name="goals/[id]" />
          <Stack.Screen name="habits/index" />
          <Stack.Screen name="habits/[id]" />
          <Stack.Screen name="notes/index" />
          <Stack.Screen name="notes/[id]" />
          <Stack.Screen name="inbox" />
          <Stack.Screen name="search" />
          <Stack.Screen name="finance" />
          <Stack.Screen name="shopping" />
          <Stack.Screen name="kitchen/index" />
          <Stack.Screen name="kitchen/[id]" />
          <Stack.Screen name="cycle" />
          <Stack.Screen name="report" />
          <Stack.Screen name="skin/index" />
          <Stack.Screen name="skin/product/[id]" />
          <Stack.Screen name="wellness/index" />
          <Stack.Screen name="movement/index" />
          <Stack.Screen name="movement/workout" options={{ gestureEnabled: false }} />
          <Stack.Screen name="movement/exercise/[id]" />
          <Stack.Screen name="movement/session/[id]" />
          <Stack.Screen name="movement/library" />
          <Stack.Screen name="movement/workouts" />
          <Stack.Screen name="wellness/workout" />
          <Stack.Screen name="wellness/history" />
          <Stack.Screen name="wellness/health" />
          <Stack.Screen name="wellness/progress" />
          <Stack.Screen name="reading/index" />
          <Stack.Screen name="reading/book/[id]" />
          <Stack.Screen name="reading/year/[year]" />
        </Stack>
        </TaskSheetProvider>
        <UpdateBanner />
      </StoreProvider>
    </View>
  );
}
