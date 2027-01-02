/** Exercise Library — toate exercițiile, cu căutare și filtre; cele create de tine se editează din fișa lor. */
import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { useStore } from '@/data/StoreProvider';
import { ensureMovement } from '@/domain/movementLibrary';
import { EditorialHeader, Screen, T } from '@/ui/components';
import { BackButton } from '@/ui/kit';
import { ExerciseBrowser, ExerciseForm, LinkBtn, useMovement } from '@/ui/movementKit';
import { colors } from '@/ui/theme';

export default function LibraryScreen() {
  const store = useStore();
  const m = useMovement();
  const [form, setForm] = useState(false);
  useEffect(() => { void ensureMovement(store); }, [store]);
  const open = (id: string) => router.push({ pathname: '/movement/exercise/[id]', params: { id } });
  return (
    <Screen bottomInset={48}>
      <BackButton fallback="/movement" />
      <EditorialHeader compact small title="Exercise Library." />
      <LinkBtn strong label="Creează un exercițiu" icon={<Plus size={16} color={colors.ink} strokeWidth={1.5} />} onPress={() => setForm(true)} />
      {m.list.length ? <ExerciseBrowser m={m} onPick={(e) => open(e.id)} /> : <T v="label">Se pregătește biblioteca…</T>}
      {form ? <ExerciseForm onClose={() => setForm(false)} onSaved={(e) => { setForm(false); open(e.id); }} /> : null}
    </Screen>
  );
}
