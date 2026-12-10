/**
 * Wellness. — Feel good, at your own pace.
 * Today (Today's Essentials) · Treatment · Movement. Hidratarea și somnul se deschid din Today;
 * Health Journey și My Progress au paginile lor.
 */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useStore } from '@/data/StoreProvider';
import { ensureWellnessSettings } from '@/domain/movement';
import { EditorialHeader, Screen, T } from '@/ui/components';
import { DoseTab } from '@/ui/doseUi';
import { BackButton } from '@/ui/kit';
import { MovementTab } from '@/ui/movementUi';
import { colors, fonts, space } from '@/ui/theme';
import { EssentialsTab } from '@/ui/wellnessEssentials';
import { Segmented, useDoseData, useMovementData } from '@/ui/wellnessUi';

type Tab = 'today' | 'dose' | 'move';

export default function Wellness() {
  const store = useStore();
  const p = useLocalSearchParams<{ tab?: string; date?: string; time?: string; confirm?: string; snooze?: string }>();
  const pick = (x?: string): Tab => (x === 'dose' || x === 'move' ? x : 'today');
  const [tab, setTab] = useState<Tab>(pick(p.tab));
  const md = useMovementData();
  const dd = useDoseData();
  useEffect(() => { void ensureWellnessSettings(store); }, [store]);
  useEffect(() => { if (p.tab) setTab(pick(p.tab)); }, [p.tab]);
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Wellness." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Feel good, at your own pace.</T>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'today', label: 'Today' }, { value: 'dose', label: 'Treatment' }, { value: 'move', label: 'Movement' }]} />
      {tab === 'today' ? <EssentialsTab dd={dd} md={md} onOpen={setTab} /> : tab === 'move' ? <MovementTab d={md} /> : <DoseTab d={dd} focus={{ date: p.date, time: p.time, confirm: p.confirm === '1', snooze: p.snooze === '1' }} />}
    </Screen>
  );
}
