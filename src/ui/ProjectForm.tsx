/** Proiect nou (nume, termen, descriere) și editarea lui. Restul se adaugă din pagina proiectului. */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { createProject, updateProject } from '@/domain/projects';
import { addDays, toLocalDate } from '@/domain/time';
import type { Project } from '@/domain/types';
import { Button } from './components';
import { BottomSheet, Chip, Chips, DateField, Field, Input } from './kit';
import { useTaskSheet } from './TaskSheet';
import { categoryColor, space } from './theme';

export function ProjectForm({ project, onClose, onImport }: { project?: Project; onClose: () => void; onImport?: () => void }) {
  const store = useStore();
  const today = toLocalDate(new Date(), useProfile().timezone);
  const { notify } = useTaskSheet();
  const categories = [...useCollection('categories')].sort((a, b) => a.order - b.order).filter((c) => !c.hidden || c.id === project?.categoryId);
  const [title, setTitle] = useState(project?.title ?? '');
  const [deadline, setDeadline] = useState<string | null>(project?.deadline ?? null);
  const [description, setDescription] = useState(project?.description ?? '');
  const [purpose, setPurpose] = useState(project?.purpose ?? '');
  const [categoryId, setCategory] = useState(project?.categoryId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!title.trim()) return setError('Scrie un nume pentru proiect.');
    setBusy(true);
    try {
      if (project) {
        const e = await updateProject(store, store.get('projects', project.id)!, {
          title: title.trim(), deadline, description: description.trim() || undefined, categoryId, ...(project.purpose ? { purpose: purpose.trim() || undefined } : {}),
        });
        notify('Salvat.', e.id);
        onClose();
      } else {
        const p = await createProject(store, { title, description, deadline, startDate: deadline && deadline < today ? null : today });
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
        <Input value={title} onChangeText={(v) => { setTitle(v); setError(null); }} placeholder="ex. Nunta, Vacanță la mare" maxLength={120} autoFocus={!project} returnKeyType="done" onSubmitEditing={save} accessibilityLabel="Numele proiectului" />
      </Field>
      <Field label="Termen-limită">
        <DateField value={deadline} onChange={setDeadline} label="Termenul proiectului" emptyLabel="Fără termen" defaultDate={addDays(today, 30)} />
      </Field>
      <Field label="Descriere">
        <Input value={description} onChangeText={setDescription} placeholder="Opțional" multiline maxLength={2000} accessibilityLabel="Descriere" />
      </Field>
      {project?.purpose ? (
        <Field label="Scop">
          <Input value={purpose} onChangeText={setPurpose} multiline maxLength={300} accessibilityLabel="Scopul proiectului" />
        </Field>
      ) : null}
      {project ? (
        <Field label="Categorie" hint="Culoarea sarcinilor noi în Planner.">
          <Chips>
            {categories.map((c) => <Chip key={c.id} small label={c.name} dot={categoryColor(c.color)} selected={categoryId === c.id} onPress={() => setCategory(categoryId === c.id ? undefined : c.id)} />)}
          </Chips>
        </Field>
      ) : null}
      {onImport ? <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}><Chip small label="Importă dintr-un fișier JSON" selected={false} onPress={onImport} /></View> : null}
    </BottomSheet>
  );
}
