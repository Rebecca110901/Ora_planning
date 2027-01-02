/** Movement. — A little stronger every day. Today · Plan · Challenges · Progress. */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useStore } from '@/data/StoreProvider';
import { ensureWellnessSettings } from '@/domain/movement';
import { ensureMovement } from '@/domain/movementLibrary';
import { ensureWorkouts } from '@/domain/workoutLibrary';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { BackButton } from '@/ui/kit';
import { ChallengesTab } from '@/ui/movementChallengesUi';
import { useMovement } from '@/ui/movementKit';
import { PlanTab } from '@/ui/movementPlan';
import { ProgressTab } from '@/ui/movementProgress';
import { TodayTab } from '@/ui/movementToday';
import { colors, fonts, space } from '@/ui/theme';
import { Segmented } from '@/ui/wellnessUi';

type Tab = 'today' | 'plan' | 'challenges' | 'progress';
const TABS: { value: Tab; label: string }[] = [{ value: 'today', label: 'Today' }, { value: 'plan', label: 'Plan' }, { value: 'challenges', label: 'Challenges' }, { value: 'progress', label: 'Progress' }];

export default function MovementScreen() {
  const store = useStore();
  const p = useLocalSearchParams<{ tab?: string }>();
  const pick = (x?: string): Tab => TABS.find((t) => t.value === x)?.value ?? 'today';
  const [tab, setTab] = useState<Tab>(pick(p.tab));
  const [err, setErr] = useState<string | null>(null);
  const m = useMovement();
  const prepare = async () => { setErr(null); try { await ensureWellnessSettings(store); await ensureMovement(store); await ensureWorkouts(store); } catch (e) { setErr((e as Error).message); } };
  useEffect(() => { void prepare(); }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.tab) setTab(pick(p.tab)); }, [p.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Movement." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>A little stronger every day.</T>
      <Segmented value={tab} onChange={setTab} options={TABS} />
      {err ? <EmptyState title="Movement nu s-a putut pregăti." body={`Datele tale sunt neatinse. ${err}`} action={<Button label="Încearcă din nou" onPress={prepare} />} />
        : !m.list.length ? <T v="label">Se pregătește biblioteca…</T>
        : tab === 'plan' ? <PlanTab m={m} /> : tab === 'challenges' ? <ChallengesTab m={m} /> : tab === 'progress' ? <ProgressTab m={m} /> : <TodayTab m={m} onTab={setTab} />}
    </Screen>
  );
}
