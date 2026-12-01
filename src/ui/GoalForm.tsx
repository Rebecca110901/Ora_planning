/** Formular obiectiv (creare/editare). */
import { router } from 'expo-router';
import { useState } from 'react';
import { useProfile, useStore } from '@/data/StoreProvider';
import { createGoal, editGoal, GOAL_CATEGORIES, MEASURE_LABEL, validateGoal, type GoalDraft } from '@/domain/goals';
import { toLocalDate } from '@/domain/time';
import type { Goal, GoalMeasure } from '@/domain/types';
import { Button } from './components';
import { BottomSheet, Chip, Chips, Field, Input } from './kit';
import { useTaskSheet } from './TaskSheet';

const PERIODS: { value: Goal['period']; label: string }[] = [
  { value: 'year', label: 'Anul acesta' }, { value: 'quarter', label: 'Trimestrul acesta' }, { value: 'month', label: 'Luna aceasta' }, { value: 'ongoing', label: 'Continuu' },
];

const MEASURE_HINT: Record<GoalMeasure, string> = {
  percent: 'Calculat din proiectele și sarcinile legate (sau actualizat de tine).',
  savings: 'O sumă de atins, ex. fond de urgență.',
  milestones: 'Pași concreți pe care îi bifezi, ex. A2 → B1 → B2.',
  frequency: 'De câte ori în perioadă, ex. 12 ture de alergare.',
  qualitative: 'Fără procente — îl urmărești prin reflecții și revizuiri.',
};

export function GoalForm({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const today = toLocalDate(new Date(), profile.timezone);
  const [d, setD] = useState<GoalDraft>(() => ({
    title: goal?.title ?? '', description: goal?.description ?? '', category: goal?.category ?? 'Dezvoltare',
    period: goal?.period ?? 'year', measure: goal?.measure ?? 'percent', target: goal?.target ?? null, unit: goal?.unit ?? null,
  }));
  const [targetText, setTargetText] = useState(goal?.target != null ? String(goal.target) : '');
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<GoalDraft>) => setD((x) => ({ ...x, ...p }));
  const needsTarget = d.measure === 'savings' || d.measure === 'frequency';

  const save = async () => {
    const target = needsTarget && targetText.trim() ? Number(targetText.replace(',', '.')) : null;
    const draft = { ...d, target, unit: d.measure === 'savings' ? (d.unit || 'RON') : d.measure === 'frequency' ? (d.unit || 'ori') : null };
    const err = validateGoal(draft);
    if (err) return setError(err);
    try {
      if (goal) {
        const e = await editGoal(store, goal, draft, today);
        notify('Salvat.', e.id);
        onClose();
      } else {
        const g = await createGoal(store, draft, today);
        notify('Obiectiv creat.');
        onClose();
        router.push({ pathname: '/goals/[id]', params: { id: g.id } });
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <BottomSheet title={goal ? 'Editează obiectivul' : 'Obiectiv nou'} onClose={onClose} footer={<Button label={goal ? 'Salvează' : 'Creează'} onPress={save} />}>
      <Field label="Obiectivul" error={error}>
        <Input value={d.title} onChangeText={(title) => set({ title })} placeholder="ex. Să iau postul de auditor" maxLength={160} autoFocus={!goal} accessibilityLabel="Obiectivul" />
      </Field>
      <Field label="Descriere">
        <Input value={d.description} onChangeText={(description) => set({ description })} placeholder="De ce contează (opțional)" multiline maxLength={1000} accessibilityLabel="Descriere" />
      </Field>
      <Field label="Categorie">
        <Chips>{GOAL_CATEGORIES.map((c) => <Chip key={c} label={c} selected={d.category === c} onPress={() => set({ category: c })} />)}</Chips>
      </Field>
      <Field label="Perioadă">
        <Chips>{PERIODS.map((p) => <Chip key={p.value} label={p.label} selected={d.period === p.value} onPress={() => set({ period: p.value })} />)}</Chips>
      </Field>
      <Field label="Cum îl măsori" hint={MEASURE_HINT[d.measure]}>
        <Chips>{(Object.keys(MEASURE_LABEL) as GoalMeasure[]).map((m) => <Chip key={m} label={MEASURE_LABEL[m]} selected={d.measure === m} onPress={() => set({ measure: m })} />)}</Chips>
      </Field>
      {needsTarget ? (
        <Field label={d.measure === 'savings' ? 'Suma țintă (RON)' : 'De câte ori'}>
          <Input value={targetText} onChangeText={setTargetText} keyboardType="decimal-pad" placeholder={d.measure === 'savings' ? 'ex. 10000' : 'ex. 12'} accessibilityLabel="Ținta" />
        </Field>
      ) : null}
    </BottomSheet>
  );
}
