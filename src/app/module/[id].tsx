import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { MODULES } from '@/domain/modules';
import { EditorialHeader, EmptyState, Screen, StatusNote } from '@/ui/components';
import { colors } from '@/ui/theme';

const EXTRA: Record<string, { title: string; description: string; stage: number }> = {
  notifications: { title: 'Notificări.', description: 'Centrul de notificări: mesaje proactive, citit/necitit, acțiuni rapide.', stage: 2 },
};

export default function ModuleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = MODULES.find((x) => x.id === id);
  const info = m ? { title: `${m.title}.`, description: m.description, stage: m.stage } : EXTRA[id ?? ''];

  return (
    <Screen bottomInset={48}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/life'))} accessibilityRole="button" accessibilityLabel="Înapoi" style={{ width: 44, height: 44, justifyContent: 'center' }}>
        <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      {info ? (
        <>
          <EditorialHeader title={info.title} />
          <EmptyState title={info.description} body={`Acest modul se construiește în etapa ${info.stage}. Modelul lui de date există deja, deci nimic din ce adaugi mai târziu nu va trebui mutat.`} />
          {id === 'cycle' ? <StatusNote>Datele despre ciclu vor fi criptate pe telefon cu o parolă știută doar de tine, înainte de sincronizare. Milo nu le vede fără permisiunea ta separată.</StatusNote> : null}
        </>
      ) : (
        <EmptyState title="Modul necunoscut." />
      )}
    </Screen>
  );
}
