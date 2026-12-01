/** Formular proiect (creare/editare) într-o foaie de jos. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { createProject, updateProject, validateProject, type ProjectDraft } from '@/domain/projects';
import { addDays, toLocalDate } from '@/domain/time';
import type { Project } from '@/domain/types';
import { Button, T } from './components';
import { BottomSheet, Chip, Chips, DateField, Field, Input } from './kit';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, colors, space } from './theme';

export function ProjectForm({ project, onClose }: { project?: Project; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const categories = [...useCollection('categories')].sort((a, b) => a.order - b.order);
  const today = toLocalDate(new Date(), profile.timezone);
  const [d, setD] = useState<ProjectDraft>(() => ({
    title: project?.title ?? '', purpose: project?.purpose ?? '', description: project?.description ?? '',
    startDate: project?.startDate ?? (project ? null : today), deadline: project?.deadline ?? null, categoryId: project?.categoryId,
    budgetEnabled: project?.budgetEnabled ?? false, budgetMinor: project?.budgetMinor, currency: project?.currency ?? 'RON',
  }));
  const [budgetText, setBudgetText] = useState(project?.budgetMinor != null ? String(project.budgetMinor / 100) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ProjectDraft>) => setD((x) => ({ ...x, ...p }));

  const save = async () => {
    const budget = budgetText.trim() ? Math.round(Number(budgetText.replace(',', '.')) * 100) : undefined;
    if (d.budgetEnabled && budget !== undefined && (!Number.isFinite(budget) || budget < 0)) return setError('Bugetul nu e valid.');
    const draft = { ...d, budgetMinor: d.budgetEnabled ? budget : undefined };
    const err = validateProject(draft);
    if (err) return setError(err);
    setBusy(true);
    try {
      if (project) {
        const e = await updateProject(store, project, {
          title: draft.title.trim(), purpose: draft.purpose?.trim() || undefined, description: draft.description?.trim() || undefined,
          startDate: draft.startDate ?? null, deadline: draft.deadline ?? null, categoryId: draft.categoryId,
          budgetEnabled: !!draft.budgetEnabled, budgetMinor: draft.budgetMinor,
        });
        notify('Salvat.', e.id);
        onClose();
      } else {
        const p = await createProject(store, draft);
        notify('Proiect creat.');
        onClose();
        router.push({ pathname: '/projects/[id]', params: { id: p.id } });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet title={project ? 'Editează proiectul' : 'Proiect nou'} onClose={onClose} footer={<Button label={project ? 'Salvează' : 'Creează'} onPress={save} disabled={busy} />}>
      <Field label="Nume" error={error}>
        <Input value={d.title} onChangeText={(title) => set({ title })} placeholder="ex. Pregătire concurs" maxLength={120} autoFocus={!project} accessibilityLabel="Numele proiectului" />
      </Field>
      <Field label="Scop" hint="De ce contează — ce înseamnă „gata”.">
        <Input value={d.purpose} onChangeText={(purpose) => set({ purpose })} placeholder="Opțional" maxLength={300} accessibilityLabel="Scopul proiectului" />
      </Field>
      <Field label="Descriere">
        <Input value={d.description} onChangeText={(description) => set({ description })} placeholder="Opțional" multiline maxLength={2000} accessibilityLabel="Descriere" />
      </Field>
      <Field label="Început">
        <DateField value={d.startDate} onChange={(startDate) => set({ startDate })} label="Data de început" defaultDate={today} />
      </Field>
      <Field label="Termen">
        <DateField value={d.deadline} onChange={(deadline) => set({ deadline })} label="Termenul proiectului" emptyLabel="Fără termen" defaultDate={addDays(today, 30)} />
      </Field>
      <Field label="Categorie">
        <Chips>
          {categories.filter((c) => !c.hidden || c.id === d.categoryId).map((c) => (
            <Chip key={c.id} label={c.name} dot={categoryColor(c.color)} selected={d.categoryId === c.id} onPress={() => set({ categoryId: d.categoryId === c.id ? undefined : c.id })} />
          ))}
        </Chips>
      </Field>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg }}>
        <View style={{ flex: 1 }}>
          <T v="body">Buget</T>
          <T v="label" style={{ fontSize: 13 }}>Doar dacă proiectul are costuri (nuntă, renovare).</T>
        </View>
        <Switch value={!!d.budgetEnabled} onValueChange={(budgetEnabled) => set({ budgetEnabled })} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Buget" />
      </View>
      {d.budgetEnabled ? (
        <Field label="Buget total (RON)">
          <Input value={budgetText} onChangeText={setBudgetText} placeholder="ex. 15000" keyboardType="decimal-pad" accessibilityLabel="Buget total în lei" />
        </Field>
      ) : null}
    </BottomSheet>
  );
}
