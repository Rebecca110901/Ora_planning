/**
 * Wellness. — Feel good, at your own pace.
 * Doar două taburi: Movement și Daily Dose (fără pagină intermediară).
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
import { Segmented, useDoseData, useMovementData } from '@/ui/wellnessUi';

export default function Wellness() {
  const store = useStore();
  const p = useLocalSearchParams<{ tab?: string; date?: string; time?: string; confirm?: string; snooze?: string }>();
  const [tab, setTab] = useState<'move' | 'dose'>(p.tab === 'dose' ? 'dose' : 'move');
  const md = useMovementData();
  const dd = useDoseData();
  useEffect(() => { void ensureWellnessSettings(store); }, [store]);
  useEffect(() => { if (p.tab === 'dose' || p.tab === 'move') setTab(p.tab); }, [p.tab]);
  return (
    <Screen>
      <BackButton fallback="/life" />
      <EditorialHeader title="Wellness." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Feel good, at your own pace.</T>
      <Segmented value={tab} onChange={setTab} options={[{ value: 'move', label: 'Movement' }, { value: 'dose', label: 'Daily Dose' }]} />
      {tab === 'move' ? <MovementTab d={md} /> : <DoseTab d={dd} focus={{ date: p.date, time: p.time, confirm: p.confirm === '1', snooze: p.snooze === '1' }} />}
    </Screen>
  );
}
