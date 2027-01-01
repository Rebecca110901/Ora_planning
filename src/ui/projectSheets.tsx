/** Foile din Projects: planificare rapidă, editarea sarcinii, grup, notiță/link, cheltuială. */
import { ChevronDown, ChevronUp, Trash2, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import {
  addMilestone, addResource, blockersFor, deleteMilestone, dependencyViolation, expenseView, planTask, projectMilestones, removeExpense, removeResource,
  saveExpense, saveProjectTask, taskToEdit, updateMilestone, updateProject, updateResource, type ProjectTaskEdit,
} from '@/domain/projects';
import { deleteTask } from '@/domain/tasks';
import { addDays, formatDuration, localToInstant, toLocalDate, weekday } from '@/domain/time';
import type { LocalDate, Milestone, Priority, Project, Task } from '@/domain/types';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from './kit';
import { TimeField } from './pickers';
import { count, dayLabel, lei, leiInput, parseLei, useRun } from './projectKit';
import { useTaskSheet } from './TaskSheet';
import { colors, hairline, lining, space } from './theme';

function useToday() {
  return toLocalDate(new Date(), useProfile().timezone);
}

/* ---------- Planificare ---------- */

/** Zi (azi, mâine, sâmbătă sau din calendar) și, opțional, oră. */
function DayPicker({ date, time, onChange, today }: { date: LocalDate | null; time: string | null; onChange: (date: LocalDate | null, time: string | null) => void; today: LocalDate }) {
  const sat = addDays(today, (6 - weekday(today) + 7) % 7 || 7);
  const quick = [{ d: today, l: 'Azi' }, { d: addDays(today, 1), l: 'Mâine' }, ...(sat > addDays(today, 1) ? [{ d: sat, l: 'Sâmbătă' }] : [])];
  return (
    <View style={{ gap: space.md }}>
      <Chips>{quick.map((q) => <Chip key={q.l} label={q.l} selected={date === q.d} onPress={() => onChange(q.d, time)} />)}</Chips>
      <DateField value={date} onChange={(d) => onChange(d, d ? time : null)} label="Ziua planificată" emptyLabel="Fără zi" defaultDate={today} />
      {date ? (
        <View>
          <T v="label" style={{ marginBottom: 6, fontSize: 13 }}>Ora, opțional</T>
          <TimeField value={time} onChange={(v) => onChange(date, v)} label="Ora planificată" />
        </View>
      ) : null}
    </View>
  );
}

export function PlanSheet({ t, onClose }: { t: Task; onClose: () => void }) {
  const store = useStore();
  const tz = useProfile().timezone;
  const today = useToday();
  const { notify, checkOverlaps } = useTaskSheet();
  const was = taskToEdit(t, tz);
  const [date, setDate] = useState<LocalDate | null>(was.date ?? today);
  const [time, setTime] = useState<string | null>(was.time);
  const save = async (d: LocalDate | null) => {
    try {
      const e = await planTask(store, store.get('tasks', t.id)!, { date: d, time: d ? time : null }, tz);
      notify(d ? `Planificat: ${dayLabel(d, today)}${time ? `, ${time}` : ''}.` : 'Scos din Planner. Rămâne în proiect.', e.id);
      onClose();
      if (d && time) checkOverlaps(e);
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <BottomSheet title="Planifică" onClose={onClose} footer={<Button label={date ? 'Pune în Planner' : 'Alege o zi'} disabled={!date} onPress={() => save(date)} />}>
      <T v="body" style={{ marginBottom: space.lg }}>{t.title}</T>
      <DayPicker date={date} time={time} today={today} onChange={(d, h) => { setDate(d); setTime(h); }} />
      {was.date ? <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Button label="Scoate din Planner" variant="ghost" onPress={() => save(null)} /></View> : null}
    </BottomSheet>
  );
}

/* ---------- Sarcină ---------- */

const PRIORITIES: { v: Priority; l: string }[] = [{ v: 'none', l: 'Fără' }, { v: 'low', l: 'Mică' }, { v: 'medium', l: 'Medie' }, { v: 'high', l: 'Mare' }];
const MINUTES = [15, 30, 45, 60, 90, 120, 180];

/** Rând opțional: arată valoarea și se deschide la atingere. */
function Option({ label, value, open, onToggle, children }: { label: string; value: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <View style={{ borderBottomWidth: hairline, borderBottomColor: colors.divider }}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${label}: ${value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 }}>
        <T v="body">{label}</T>
        <T v="label" style={[lining, { flex: 1, textAlign: 'right' }]} numberOfLines={1}>{value}</T>
        {open ? <ChevronUp size={16} color={colors.muted} /> : <ChevronDown size={16} color={colors.muted} />}
      </Pressable>
      {open ? <View style={{ paddingBottom: space.lg }}>{children}</View> : null}
    </View>
  );
}

export function ProjectTaskSheet({ t, p, onClose }: { t: Task; p: Project; onClose: () => void }) {
  const store = useStore();
  const tz = useProfile().timezone;
  const today = useToday();
  const sheet = useTaskSheet();
  const run = useRun();
  const groups = projectMilestones(useCollection('milestones'), p.id);
  const [d, setD] = useState<ProjectTaskEdit>(() => { const e = taskToEdit(t, tz); return groups.some((g) => g.id === e.milestoneId) ? e : { ...e, milestoneId: null }; });
  const [open, setOpen] = useState<string | null>(null);
  const [sub, setSub] = useState('');
  const [dur, setDur] = useState(d.minutes && !MINUTES.includes(d.minutes) ? String(d.minutes) : '');
  const [warn, setWarn] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (x: Partial<ProjectTaskEdit>) => { setD((v) => ({ ...v, ...x })); setWarn(null); setError(null); };
  const opt = (k: string) => ({ open: open === k, onToggle: () => setOpen(open === k ? null : k) });
  const waits = blockersFor({ ...t, dependsOn: d.dependsOn, milestoneId: null }, store.all('tasks'), []);

  const save = async (force = false) => {
    const cur = store.get('tasks', t.id);
    if (!cur || cur.deletedAt) return setError('Sarcina nu mai există.');
    const draft = sub.trim() ? { ...d, checklist: [...d.checklist, { id: newId(), text: sub.trim(), done: false }] } : d;
    const was = taskToEdit(cur, tz);
    if (!force && draft.date && draft.time && (was.date !== draft.date || was.time !== draft.time)) {
      const v = dependencyViolation({ ...cur, dependsOn: draft.dependsOn, milestoneId: draft.milestoneId }, localToInstant(draft.date, draft.time, tz), store.all('tasks'), store.all('milestones'), tz);
      if (v) return setWarn(v);
    }
    try {
      const e = await saveProjectTask(store, cur, draft, tz);
      sheet.notify('Salvat.', e.id);
      onClose();
      if (draft.time) sheet.checkOverlaps(e);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const addSub = () => { if (sub.trim()) { set({ checklist: [...d.checklist, { id: newId(), text: sub.trim(), done: false }] }); setSub(''); } };

  return (
    <BottomSheet title="Sarcină" onClose={onClose} footer={(
      <View style={{ gap: space.sm }}>
        {error ? <T v="label" style={{ color: colors.warning }} accessibilityLiveRegion="polite">{error}</T> : null}
        {warn ? <T v="label" style={{ color: colors.ink }} accessibilityLiveRegion="polite">{warn}</T> : null}
        <Button label={warn ? 'Planifică oricum' : 'Salvează'} onPress={() => save(!!warn)} disabled={!d.title.trim()} />
      </View>
    )}>
      <Input value={d.title} onChangeText={(title) => set({ title })} maxLength={200} accessibilityLabel="Titlul sarcinii" />
      <View style={{ marginTop: space.md }}>
        <Option label="Planificare" value={d.date ? `${dayLabel(d.date, today)}${d.time ? `, ${d.time}` : ''}` : 'neplanificată'} {...opt('plan')}>
          <DayPicker date={d.date} time={d.time} today={today} onChange={(date, time) => set({ date, time })} />
        </Option>
        <Option label="Termen-limită" value={d.deadline ? dayLabel(d.deadline, today) : 'fără'} {...opt('due')}>
          <DateField value={d.deadline} onChange={(deadline) => set({ deadline })} label="Termenul sarcinii" emptyLabel="Fără termen" defaultDate={d.date ?? p.deadline ?? addDays(today, 7)} />
          <T v="label" style={{ fontSize: 13, marginTop: 6 }}>Nu se schimbă când muți ziua planificată.</T>
        </Option>
        {groups.length ? (
          <Option label="Grup" value={groups.find((g) => g.id === d.milestoneId)?.title ?? 'fără grup'} {...opt('group')}>
            <Chips>
              <Chip label="Fără grup" selected={!d.milestoneId} onPress={() => set({ milestoneId: null })} />
              {groups.map((g) => <Chip key={g.id} label={g.title} selected={d.milestoneId === g.id} onPress={() => set({ milestoneId: g.id })} />)}
            </Chips>
          </Option>
        ) : null}
        <Option label="Subtaskuri" value={d.checklist.length ? `${d.checklist.filter((c) => c.done).length} din ${d.checklist.length}` : 'niciunul'} {...opt('subs')}>
          {d.checklist.map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.sm }}>
              <View style={{ flex: 1 }}><Input value={c.text} onChangeText={(text) => set({ checklist: d.checklist.map((x) => (x.id === c.id ? { ...x, text } : x)) })} maxLength={200} accessibilityLabel="Subtask" /></View>
              <Pressable onPress={() => set({ checklist: d.checklist.filter((x) => x.id !== c.id) })} accessibilityRole="button" accessibilityLabel={`Șterge ${c.text}`} style={kitStyles.iconBtn}><X size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
            </View>
          ))}
          <Input value={sub} onChangeText={setSub} placeholder="+ Subtask nou" maxLength={200} onSubmitEditing={addSub} onBlur={addSub} blurOnSubmit={false} returnKeyType="done" accessibilityLabel="Subtask nou" />
        </Option>
        <Option label="Prioritate" value={PRIORITIES.find((x) => x.v === d.priority)!.l.toLowerCase()} {...opt('prio')}>
          <Chips>{PRIORITIES.map((x) => <Chip key={x.v} label={x.l} selected={d.priority === x.v} onPress={() => set({ priority: x.v })} />)}</Chips>
          <T v="label" style={{ fontSize: 13, marginTop: 6 }}>Cele cu prioritate mare intră la „Priorități” în Today.</T>
        </Option>
        <Option label="Durată estimată" value={d.minutes ? formatDuration(d.minutes) : 'fără'} {...opt('dur')}>
          <Chips>
            {MINUTES.map((m) => <Chip key={m} small label={formatDuration(m)} selected={d.minutes === m && !dur} onPress={() => { setDur(''); set({ minutes: d.minutes === m ? null : m }); }} />)}
            <Input value={dur} onChangeText={(v) => { const n = v.replace(/\D/g, '').slice(0, 4); setDur(n); set({ minutes: n ? Number(n) : null }); }} placeholder="alt (min)" keyboardType="number-pad" style={{ width: 104, paddingVertical: 8 }} accessibilityLabel="Durata în minute" />
          </Chips>
        </Option>
        <Option label="Descriere" value={d.description?.trim().split('\n')[0] || 'fără'} {...opt('desc')}>
          <Input value={d.description} onChangeText={(description) => set({ description })} multiline maxLength={4000} accessibilityLabel="Descrierea sarcinii" />
        </Option>
        {d.dependsOn.length ? (
          <Option label="Așteaptă" value={waits.length ? waits.map((w) => w.title).join(', ') : 'nimic deschis'} {...opt('deps')}>
            {d.dependsOn.map((id) => {
              const o = store.get('tasks', id);
              return (
                <View key={id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T v="label" style={{ flex: 1, color: colors.ink }}>{o?.title ?? 'sarcină ștearsă'}</T>
                  <Pressable onPress={() => set({ dependsOn: d.dependsOn.filter((x) => x !== id) })} accessibilityRole="button" accessibilityLabel={`Nu mai așteaptă ${o?.title ?? ''}`} style={kitStyles.iconBtn}><X size={17} color={colors.muted} strokeWidth={1.5} /></Pressable>
                </View>
              );
            })}
          </Option>
        ) : null}
      </View>
      <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}>
        <Button label="Șterge sarcina" variant="danger" onPress={async () => { if (await run(() => deleteTask(store, store.get('tasks', t.id)!), 'Sarcină ștearsă.')) onClose(); }} />
      </View>
    </BottomSheet>
  );
}

/* ---------- Grup ---------- */

export function GroupSheet({ p, g, tasksIn, onClose }: { p: Project; g: Milestone | null; tasksIn: number; onClose: () => void }) {
  const store = useStore();
  const today = useToday();
  const run = useRun();
  const all = useCollection('milestones');
  const [title, setTitle] = useState(g?.title ?? '');
  const [due, setDue] = useState<string | null>(g?.dueDate ?? null);
  const [deps, setDeps] = useState(g?.dependsOn ?? []);
  const save = async () => {
    const ok = g
      ? await run(() => updateMilestone(store, store.get('milestones', g.id)!, { title: title.trim(), dueDate: due, dependsOn: deps }), 'Salvat.')
      : await run(() => addMilestone(store, p, { title }), 'Grup adăugat.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={g ? 'Grup' : 'Grup nou'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!title.trim()} />}>
      <Field label="Nume"><Input value={title} onChangeText={setTitle} placeholder="ex. Invitați" maxLength={120} autoFocus={!g} onSubmitEditing={() => title.trim() && save()} returnKeyType="done" accessibilityLabel="Numele grupului" /></Field>
      {g?.dueDate ? <Field label="Dată"><DateField value={due} onChange={setDue} label="Data grupului" defaultDate={g.dueDate ?? today} /></Field> : null}
      {g?.dependsOn.length ? (
        <Field label="Începe după" hint="Atinge ca să renunți la ordinea veche.">
          <Chips>{g.dependsOn.map((id) => <Chip key={id} small label={all.find((m) => m.id === id)?.title ?? 'grup șters'} selected={deps.includes(id)} onPress={() => setDeps(deps.includes(id) ? deps.filter((x) => x !== id) : [...deps, id])} />)}</Chips>
        </Field>
      ) : null}
      {g ? (
        <View style={{ marginTop: space.xl, alignItems: 'flex-start' }}>
          <Button label="Șterge grupul" variant="danger" onPress={async () => { if (await run(() => deleteMilestone(store, store.get('milestones', g.id)!), tasksIn ? 'Grup șters. Sarcinile au rămas în proiect.' : 'Grup șters.')) onClose(); }} />
          {tasksIn ? <T v="label" style={{ marginTop: 6, fontSize: 13 }}>{count(tasksIn, 'sarcină rămâne', 'sarcini rămân')} în proiect, fără grup.</T> : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Notiță / link ---------- */

export function ResourceSheet({ p, kind, item, onClose }: { p: Project; kind: 'note' | 'link'; item?: NonNullable<Project['resources']>[number]; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [title, setTitle] = useState(item?.title ?? '');
  const [value, setValue] = useState((kind === 'link' ? item?.url : item?.text) ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const cur = store.get('projects', p.id)!;
    // „exemplu.ro” e suficient: completăm https://
    const v = kind === 'link' && value.trim() && !/^[a-z][a-z0-9+.-]*:/i.test(value.trim()) ? `https://${value.trim()}` : value;
    const r = kind === 'link' ? { title, url: v } : { title, text: v };
    try {
      await (item ? updateResource(store, cur, item.id, r) : addResource(store, cur, { kind, ...r }));
      onClose();
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <BottomSheet title={kind === 'link' ? 'Link' : 'Notiță'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={kind === 'link' ? !value.trim() : !title.trim() && !value.trim()} />}>
      {kind === 'link' ? <Field label="Adresă" error={error}><Input value={value} onChangeText={setValue} placeholder="https://…" autoCapitalize="none" autoCorrect={false} keyboardType="url" autoFocus={!item} maxLength={2000} accessibilityLabel="Adresa linkului" /></Field> : null}
      <Field label="Titlu"><Input value={title} onChangeText={setTitle} placeholder="Opțional" maxLength={120} accessibilityLabel="Titlu" /></Field>
      {kind === 'note' ? <Field label="Text" error={error}><Input value={value} onChangeText={setValue} multiline autoFocus={!item} style={{ minHeight: 140 }} maxLength={10000} accessibilityLabel="Textul notiței" /></Field> : null}
      {item ? <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}><Button label="Șterge" variant="danger" onPress={async () => { if (await run(() => removeResource(store, store.get('projects', p.id)!, item.id), 'Șters.')) onClose(); }} /></View> : null}
    </BottomSheet>
  );
}

/* ---------- Buget ---------- */

export function BudgetTotalSheet({ p, onClose }: { p: Project; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [v, setV] = useState(leiInput(p.budgetMinor));
  const n = parseLei(v);
  return (
    <BottomSheet title="Buget total estimat" onClose={onClose} footer={<Button label="Salvează" disabled={Number.isNaN(n)} onPress={async () => { if (await run(() => updateProject(store, store.get('projects', p.id)!, { budgetMinor: n ?? undefined }), 'Salvat.')) onClose(); }} />}>
      <Field label="Suma, în lei" error={Number.isNaN(n) ? 'Scrie doar suma, de exemplu 15000.' : null}><Input value={v} onChangeText={setV} keyboardType="decimal-pad" placeholder="ex. 15000" autoFocus accessibilityLabel="Bugetul total în lei" /></Field>
    </BottomSheet>
  );
}

export function ExpenseSheet({ p, id, onClose }: { p: Project; id?: string; onClose: () => void }) {
  const store = useStore();
  const today = useToday();
  const run = useRun();
  const rec = (p.expenses ?? []).find((e) => e.id === id);
  const was = rec ? expenseView(rec) : null;
  const categories = [...new Set((p.expenses ?? []).map((e) => e.category?.trim()).filter((c): c is string => !!c))];
  const [title, setTitle] = useState(was?.title ?? '');
  const [est, setEst] = useState(leiInput(was?.estimateMinor));
  const [category, setCategory] = useState(was?.category ?? '');
  const [payments, setPayments] = useState<{ id: string; amountMinor: number; date: LocalDate }[]>(was?.payments ?? []);
  const [pay, setPay] = useState('');
  const [payDate, setPayDate] = useState<LocalDate>(today);
  const [due, setDue] = useState<string | null>(was?.dueDate ?? null);
  const [notes, setNotes] = useState(was?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const estimate = parseLei(est);
  const extra = parseLei(pay);
  const paid = payments.reduce((n, x) => n + x.amountMinor, 0) + (extra || 0);
  const withExtra = () => (extra ? [...payments, { id: newId(), amountMinor: extra, date: payDate }] : payments);
  const save = async () => {
    if (Number.isNaN(estimate) || Number.isNaN(extra)) return setError('Scrie sumele doar cu cifre, de exemplu 1250,50.');
    try {
      await saveExpense(store, store.get('projects', p.id)!, { title, estimateMinor: estimate, payments: withExtra(), category, dueDate: due, notes }, today, id);
      onClose();
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <BottomSheet title={id ? 'Cheltuială' : 'Cheltuială nouă'} onClose={onClose} footer={(
      <View style={{ gap: space.sm }}>
        {error ? <T v="label" style={{ color: colors.warning }} accessibilityLiveRegion="polite">{error}</T> : null}
        <Button label="Salvează" onPress={save} disabled={!title.trim()} />
      </View>
    )}>
      <Field label="Nume"><Input value={title} onChangeText={setTitle} placeholder="ex. Fotograf" maxLength={120} autoFocus={!id} accessibilityLabel="Numele cheltuielii" /></Field>
      <Field label="Valoare estimată, în lei" hint="Suma întreagă, cu avans cu tot."><Input value={est} onChangeText={setEst} keyboardType="decimal-pad" placeholder="ex. 3000" accessibilityLabel="Valoarea estimată" /></Field>
      <Field label="Plăți">
        {payments.map((x) => (
          <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <T v="body" style={lining}>{lei(x.amountMinor)}</T>
            <T v="label" style={[lining, { flex: 1 }]}>{longDate(x.date)}</T>
            <Pressable onPress={() => setPayments(payments.filter((y) => y.id !== x.id))} accessibilityRole="button" accessibilityLabel={`Șterge plata de ${lei(x.amountMinor)}`} style={kitStyles.iconBtn}><Trash2 size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
          <View style={{ flex: 1 }}><Input value={pay} onChangeText={setPay} keyboardType="decimal-pad" placeholder={payments.length ? 'Încă o plată' : 'Avans sau plată'} accessibilityLabel="Suma plătită" /></View>
          {extra ? <Chip label="Adaugă" selected={false} onPress={() => { setPayments(withExtra()); setPay(''); setPayDate(today); }} /> : null}
        </View>
        {extra ? <View style={{ marginTop: space.sm }}><DateField value={payDate} onChange={(v) => setPayDate(v ?? today)} label="Data plății" emptyLabel="Azi" defaultDate={today} /></View> : null}
        {paid ? <T v="label" style={[lining, { marginTop: space.sm }]}>Achitat {lei(paid)}{estimate ? `, rest de plată ${lei(Math.max(0, estimate - paid))}` : ''}</T> : null}
      </Field>
      <Field label="Termen de plată"><DateField value={due} onChange={setDue} label="Termenul de plată" emptyLabel="Fără termen" defaultDate={addDays(today, 14)} /></Field>
      <Field label="Categorie">
        {categories.length ? <View style={{ marginBottom: space.sm }}><Chips>{categories.map((c) => <Chip key={c} small label={c} selected={category.trim() === c} onPress={() => setCategory(category.trim() === c ? '' : c)} />)}</Chips></View> : null}
        <Input value={category} onChangeText={setCategory} placeholder="Opțional, ex. Furnizori" maxLength={60} accessibilityLabel="Categoria cheltuielii" />
      </Field>
      <Field label="Notițe"><Input value={notes} onChangeText={setNotes} placeholder="Opțional" multiline maxLength={2000} accessibilityLabel="Notițe despre cheltuială" /></Field>
      {id ? <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}><Button label="Șterge cheltuiala" variant="danger" onPress={async () => { if (await run(() => removeExpense(store, store.get('projects', p.id)!, id), 'Cheltuială ștearsă.')) onClose(); }} /></View> : null}
    </BottomSheet>
  );
}
