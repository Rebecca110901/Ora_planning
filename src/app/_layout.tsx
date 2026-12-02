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
import { useStore } from '@/data/StoreProvider';

function PushSync() {
  usePushSync();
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
