/**
 * Detaliul proiectului: Overview · Roadmap · Tasks · Resources · Budget (opțional).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowDown, ArrowUp, Check, Circle, ExternalLink, Lock, MoreHorizontal, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import { useFreeMinutes } from '@/data/useCapacity';
import { goalsForProject, linkToGoal, linksOf, unlinkFromGoal } from '@/domain/goals';
import {
  addExpense, addMilestone, addProjectTask, addResource, blockersFor, budgetSummary, computeProgress, deleteMilestone, deleteProject,
  milestoneComplete, moveMilestone, nextStep, projectHealth, projectMilestones, projectStatusLabel, projectTasks, removeExpense,
  removeResource, setProjectStatus, setTaskDependencies, taskEffort, updateMilestone,
} from '@/domain/projects';
import { addDays, formatDuration, toLocalDate } from '@/domain/time';
import type { Milestone, Project, Task } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { hhmm, longDate } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles, ProgressBar, Stepper, Tabs } from '@/ui/kit';
import { ProjectForm } from '@/ui/ProjectForm';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, radius, space } from '@/ui/theme';

type Tab = 'overview' | 'roadmap' | 'tasks' | 'resources' | 'budget';

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const projects = useCollection('projects');
  const p = projects.find((x) => x.id === id && !x.deletedAt);
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);

  if (!p) {
    return (
      <Screen bottomInset={48}>
        <BackButton fallback="/projects" />
        <EmptyState title="Proiectul nu mai există." body="Poate a fost șters. Îl poți recupera din Setări › Istoric, cu „Anulează”." />
      </Screen>
    );
  }
  const tabs: { value: Tab; label: string }[] = [
    { value: 'overview', label: 'Overview' }, { value: 'roadmap', label: 'Roadmap' }, { value: 'tasks', label: 'Tasks' }, { value: 'resources', label: 'Resources' },
    ...(p.budgetEnabled ? [{ value: 'budget' as Tab, label: 'Budget' }] : []),
  ];

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton fallback="/projects" />
        <EditorialHeader overline={projectStatusLabel(p.status)} title={p.title} compact small />
        {p.purpose ? <T v="label" style={{ marginTop: -space.sm, marginBottom: space.lg }}>{p.purpose}</T> : null}
        <Tabs value={tab} options={tabs} onChange={(v) => setTab(v as Tab)} />
        {tab === 'overview' ? <Overview p={p} onEdit={() => setEditing(true)} /> : null}
        {tab === 'roadmap' ? <Roadmap p={p} /> : null}
        {tab === 'tasks' ? <Tasks p={p} /> : null}
        {tab === 'resources' ? <Resources p={p} /> : null}
        {tab === 'budget' && p.budgetEnabled ? <Budget p={p} /> : null}
      </Screen>
      {editing ? <ProjectForm project={p} onClose={() => setEditing(false)} /> : null}
    </View>
  );
}

/** Rulează o operație și arată mesajul cu „Anulează”. */
function useRun() {
  const { notify } = useTaskSheet();
  return async (fn: () => Promise<ActionLogEntry | unknown>, msg: string) => {
    try {
      const r = await fn();
      notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as ActionLogEntry).id : undefined);
      return true;
    } catch (e) {
      notify((e as Error).message);
      return false;
    }
  };
}

/* ---------- Overview ---------- */

function Overview({ p, onEdit }: { p: Project; onEdit: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const tz = profile.timezone;
  const milestones = useCollection('milestones');
  const tasks = useCollection('tasks');
  const goals = useCollection('goals');
  const links = useCollection('goalLinks');
  const freeOn = useFreeMinutes();
  const sheet = useTaskSheet();
  const run = useRun();
  const [confirm, setConfirm] = useState<null | 'delete' | 'abandon'>(null);
  const [linking, setLinking] = useState(false);
  const [showFormula, setShowFormula] = useState(false);

  const h = projectHealth(p, milestones, tasks, new Date(), tz, p.status === 'active' ? freeOn : undefined);
  const prog = computeProgress(p, milestones, tasks);
  const next = nextStep(p, milestones, tasks);
  const linkedGoals = goalsForProject(p.id, goals, links);
  const tone = h.status === 'behind' || h.status === 'impossible' || h.status === 'overdue' ? colors.warning : colors.ink;

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
        <T v="title">{h.actual != null ? `${Math.round(h.actual * 100)}%` : '—'}</T>
        <T v="label">{prog.tasksDone} din {prog.tasksTotal} sarcini · {formatDuration(prog.effortDone)} din {formatDuration(prog.effortTotal)}</T>
      </View>
      <View style={{ marginTop: space.sm }}>
        <ProgressBar value={h.actual} planned={h.planned} height={8} label="Progres efectiv" />
      </View>
      {h.planned != null ? <T v="label" style={{ fontSize: 13, marginTop: 6 }}>Linia verticală arată unde ar trebui să fii azi după plan ({Math.round(h.planned * 100)}%).</T> : null}
      <T v="body" style={{ marginTop: space.md, color: tone }}>{h.label}</T>

      {p.deadline && h.daysLeft != null && h.daysLeft >= 0 && p.status === 'active' ? (
        <T v="label" style={{ marginTop: 4 }}>
          Termen {longDate(p.deadline)} · {h.daysLeft === 0 ? 'azi' : `${h.daysLeft} zile`}
          {h.minutesPerDay ? ` · ritm necesar ~${formatDuration(h.minutesPerDay)}/zi` : ''}
          {h.capacityMinutes != null ? ` · ai ~${Math.round(h.capacityMinutes / 60)}h libere până atunci` : ''}
        </T>
      ) : null}

      {h.risks.length ? (
        <View style={[kitStyles.box, { backgroundColor: '#F3E6E1' }]}>
          <T v="meta" style={{ color: colors.warning, marginBottom: 4 }}>Riscuri</T>
          {h.risks.map((r) => <T key={r} v="label" style={{ color: colors.ink }}>• {r}</T>)}
          {h.status === 'impossible' ? (
            <T v="label" style={{ marginTop: space.sm }}>Opțiuni: reduce scopul, mută termenul (doar dacă tu decizi), sau eliberează timp din alte activități. Milo te poate ajuta să alegi.</T>
          ) : null}
        </View>
      ) : null}
      {p.risks ? <StatusNote>Notițele tale despre riscuri: {p.risks}</StatusNote> : null}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Ce urmează</T>
      {next ? (
        <Pressable onPress={() => sheet.open({ task: next })} accessibilityRole="button" accessibilityHint="Deschide sarcina ca s-o programezi" style={kitStyles.row}>
          <View style={{ flex: 1 }}>
            <T v="itemTitle" style={{ fontSize: 19 }}>{next.title}</T>
            <T v="label">{next.start ? `Programată ${longDate(toLocalDate(next.start, tz))}, ${hhmm(next.start, tz)}` : `Neprogramată · ~${formatDuration(taskEffort(next))}`}</T>
          </View>
        </Pressable>
      ) : (
        <T v="label">{prog.tasksTotal ? 'Nimic disponibil acum — fie totul e gata, fie pașii rămași sunt blocați.' : 'Adaugă sarcini în „Tasks”.'}</T>
      )}

      {p.description ? (
        <>
          <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Descriere</T>
          <T v="body">{p.description}</T>
        </>
      ) : null}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Contribuie la obiectivele</T>
      {linkedGoals.length ? (
        linkedGoals.map((g) => {
          const l = linksOf(g, links).find((x) => x.targetType === 'project' && x.targetId === p.id)!;
          return (
            <View key={g.id} style={kitStyles.row}>
              <Pressable style={{ flex: 1 }} onPress={() => router.push({ pathname: '/goals/[id]', params: { id: g.id } })} accessibilityRole="button">
                <T v="body">{g.title}</T>
                <T v="label">pondere {l.weight}</T>
              </Pressable>
              <Button label="Dezleagă" variant="ghost" onPress={() => run(() => unlinkFromGoal(store, l), 'Legătura a fost ștearsă. Proiectul rămâne.')} />
            </View>
          );
        })
      ) : (
        <T v="label">Niciunul încă.</T>
      )}
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
        <Button label="Leagă de un obiectiv" variant="ghost" onPress={() => setLinking(true)} />
      </View>

      <Pressable onPress={() => setShowFormula(!showFormula)} accessibilityRole="button" accessibilityState={{ expanded: showFormula }} style={{ minHeight: 44, justifyContent: 'center', marginTop: space.lg }}>
        <T v="meta">{showFormula ? 'Ascunde' : 'Cum se calculează'}</T>
      </Pressable>
      {showFormula ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink }}>{prog.formula}</T>
          {h.assumptions.map((a) => <T key={a} v="label" style={{ marginTop: 4 }}>• {a}</T>)}
        </View>
      ) : null}

      <View style={kitStyles.actions}>
        <Button label="Editează" variant="ghost" onPress={onEdit} />
        <Button label="Discută cu Milo" variant="ghost" onPress={() => router.push({ pathname: '/milo', params: { draft: `Despre proiectul „${p.title}”: ` } })} />
        {p.status === 'active' ? <Button label="Pune pe pauză" variant="ghost" onPress={() => run(() => setProjectStatus(store, p, 'paused'), 'Proiect pus pe pauză.')} /> : null}
        {p.status !== 'active' ? <Button label="Reactivează" variant="ghost" onPress={() => run(() => setProjectStatus(store, p, 'active'), 'Proiect reactivat.')} /> : null}
        {p.status !== 'done' ? <Button label="Finalizează" variant="ghost" onPress={() => run(() => setProjectStatus(store, p, 'done'), 'Felicitări! Proiect finalizat.')} /> : null}
        {p.status !== 'archived' ? <Button label="Arhivează" variant="ghost" onPress={() => run(() => setProjectStatus(store, p, 'archived'), 'Arhivat. Îl găsești la „finalizate și arhivate”.')} /> : null}
        {p.status !== 'abandoned' ? (
          confirm === 'abandon'
            ? <Button label="Confirm: renunț asumat" variant="danger" onPress={() => run(() => setProjectStatus(store, p, 'abandoned'), 'Proiect abandonat. Istoricul rămâne.')} />
            : <Button label="Renunț la proiect" variant="ghost" onPress={() => setConfirm('abandon')} />
        ) : null}
        {confirm === 'delete'
          ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteProject(store, p), 'Proiect șters. Sarcinile au rămas în Planner.')) router.replace('/projects'); }} />
          : <Button label="Șterge" variant="danger" onPress={() => setConfirm('delete')} />}
      </View>
      {confirm === 'delete' ? <T v="label" style={{ marginTop: space.sm }}>Se șterg proiectul și etapele. Sarcinile rămân (fără proiect), iar legăturile cu obiective dispar.</T> : null}

      {linking ? (
        <BottomSheet title="Leagă de un obiectiv" onClose={() => setLinking(false)}>
          {goals.filter((g) => !g.deletedAt && g.status === 'active' && !linkedGoals.includes(g)).map((g) => (
            <Pressable key={g.id} style={kitStyles.row} accessibilityRole="button" onPress={async () => { if (await run(() => linkToGoal(store, g, 'project', p.id, 1), `Legat de „${g.title}”.`)) setLinking(false); }}>
              <T v="body" style={{ flex: 1 }}>{g.title}</T>
              <T v="label">{g.category}</T>
            </Pressable>
          ))}
          {!goals.some((g) => !g.deletedAt && g.status === 'active' && !linkedGoals.includes(g)) ? (
            <EmptyState title="Nu ai obiective active de legat." action={<Button label="Mergi la My goals" variant="ghost" onPress={() => { setLinking(false); router.push('/goals'); }} />} />
          ) : null}
        </BottomSheet>
      ) : null}
    </View>
  );
}

/* ---------- Roadmap ---------- */

function Roadmap({ p }: { p: Project }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const all = useCollection('milestones');
  const tasks = useCollection('tasks');
  const ms = projectMilestones(all, p.id);
  const prog = computeProgress(p, all, tasks);
  const run = useRun();
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null);

  return (
    <View>
      <T v="label" style={{ marginBottom: space.md }}>Etapele, în ordine. Ponderea spune cât contează fiecare în progresul proiectului.</T>
      {ms.length === 0 ? <EmptyState title="Nicio etapă încă." body="Fără etape, progresul se calculează direct din efortul sarcinilor." /> : null}
      {ms.map((m, i) => {
        const st = prog.stages.find((s) => s.milestoneId === m.id);
        const complete = milestoneComplete(m, tasks);
        const deps = m.dependsOn.map((d) => all.find((x) => x.id === d)?.title).filter(Boolean);
        const late = m.dueDate && m.dueDate < today && !complete;
        return (
          <View key={m.id} style={styles.msRow}>
            <View style={styles.timelineCol}>
              <Pressable onPress={() => run(() => updateMilestone(store, m, { done: !m.done }), m.done ? 'Etapă redeschisă.' : 'Etapă bifată.')} accessibilityRole="checkbox" accessibilityState={{ checked: complete }} accessibilityLabel={`Etapa ${m.title}`} style={kitStyles.iconBtn}>
                {complete ? <View style={styles.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View> : <Circle size={22} color={colors.faint} strokeWidth={1.5} />}
              </Pressable>
              {i < ms.length - 1 ? <View style={styles.vline} /> : null}
            </View>
            <Pressable style={{ flex: 1, paddingBottom: space.lg }} onPress={() => setEditing(m)} accessibilityRole="button" accessibilityHint="Editează etapa">
              <T v="itemTitle" style={{ fontSize: 19 }}>{m.title}</T>
              <T v="label" style={late ? { color: colors.warning } : undefined}>
                {m.dueDate ? `până pe ${longDate(m.dueDate)}` : 'fără dată'} · pondere {m.weight}
                {st ? ` · ${st.tasksDone}/${st.tasksTotal} sarcini` : ''}
              </T>
              {deps.length ? <T v="label" style={{ fontSize: 13 }}>După: {deps.join(', ')}</T> : null}
              <View style={{ marginTop: 6 }}><ProgressBar value={st?.fraction ?? null} height={4} label={`Progres ${m.title}`} /></View>
            </Pressable>
            <View>
              <Pressable onPress={() => moveMilestone(store, m, -1)} disabled={i === 0} accessibilityRole="button" accessibilityLabel={`Mută ${m.title} mai sus`} style={[kitStyles.iconBtn, i === 0 && { opacity: 0.25 }]}>
                <ArrowUp size={16} color={colors.ink} strokeWidth={1.5} />
              </Pressable>
              <Pressable onPress={() => moveMilestone(store, m, 1)} disabled={i === ms.length - 1} accessibilityRole="button" accessibilityLabel={`Mută ${m.title} mai jos`} style={[kitStyles.iconBtn, i === ms.length - 1 && { opacity: 0.25 }]}>
                <ArrowDown size={16} color={colors.ink} strokeWidth={1.5} />
              </Pressable>
            </View>
          </View>
        );
      })}
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}>
        <Button label="Adaugă etapă" variant="ghost" onPress={() => setEditing('new')} />
      </View>
      {editing ? <MilestoneSheet p={p} m={editing === 'new' ? null : editing} others={ms.filter((x) => editing === 'new' || x.id !== editing.id)} today={today} onClose={() => setEditing(null)} /> : null}
    </View>
  );
}

function MilestoneSheet({ p, m, others, today, onClose }: { p: Project; m: Milestone | null; others: Milestone[]; today: string; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const [title, setTitle] = useState(m?.title ?? '');
  const [dueDate, setDue] = useState<string | null>(m?.dueDate ?? null);
  const [weight, setWeight] = useState(m?.weight ?? 1);
  const [deps, setDeps] = useState<string[]>(m?.dependsOn ?? []);
  const [confirmDel, setConfirmDel] = useState(false);
  const save = async () => {
    const ok = m
      ? await run(() => updateMilestone(store, m, { title: title.trim(), dueDate, weight, dependsOn: deps }), 'Etapă salvată.')
      : await run(() => addMilestone(store, p, { title, dueDate, weight, dependsOn: deps }), 'Etapă adăugată.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={m ? 'Etapă' : 'Etapă nouă'} onClose={onClose} footer={<Button label="Salvează" onPress={save} disabled={!title.trim()} />}>
      <Field label="Nume">
        <Input value={title} onChangeText={setTitle} placeholder="ex. Legislație" maxLength={120} autoFocus={!m} accessibilityLabel="Numele etapei" />
      </Field>
      <Field label="Data">
        <DateField value={dueDate} onChange={setDue} label="Data etapei" defaultDate={p.deadline ?? addDays(today, 14)} />
      </Field>
      <Field label="Pondere" hint="Cât contează etapa în progresul proiectului, față de celelalte (ex. 1, 2, 3).">
        <Stepper value={weight} onChange={setWeight} min={0} max={20} label="ponderea" />
      </Field>
      {others.length ? (
        <Field label="Începe după" hint="Sarcinile etapei rămân blocate până se termină etapele alese.">
          <Chips>
            {others.map((o) => <Chip key={o.id} label={o.title} selected={deps.includes(o.id)} onPress={() => setDeps(deps.includes(o.id) ? deps.filter((x) => x !== o.id) : [...deps, o.id])} />)}
          </Chips>
        </Field>
      ) : null}
      {m ? (
        <View style={kitStyles.actions}>
          {confirmDel
            ? <Button label="Confirm ștergerea etapei" variant="danger" onPress={async () => { if (await run(() => deleteMilestone(store, m), 'Etapă ștearsă. Sarcinile ei au rămas în proiect.')) onClose(); }} />
            : <Button label="Șterge etapa" variant="danger" onPress={() => setConfirmDel(true)} />}
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Tasks ---------- */

const ESTIMATES = [15, 30, 60, 90, 120, 180];

function Tasks({ p }: { p: Project }) {
  const store = useStore();
  const profile = useProfile();
  const tz = profile.timezone;
  const all = useCollection('tasks');
  const milestones = useCollection('milestones');
  const ms = projectMilestones(milestones, p.id);
  const tks = projectTasks(all, p.id);
  const sheet = useTaskSheet();
  const run = useRun();
  const [title, setTitle] = useState('');
  const [stage, setStage] = useState<string | null>(ms[0]?.id ?? null);
  const [est, setEst] = useState<number | null>(60);
  const [opts, setOpts] = useState<Task | null>(null);

  const groups = [...ms.map((m) => ({ id: m.id as string | null, title: m.title })), { id: null, title: ms.length ? 'Fără etapă' : 'Sarcini' }];
  const add = async () => {
    if (!title.trim()) return;
    if (await run(() => addProjectTask(store, p, { title, milestoneId: stage, estimatedMinutes: est }), 'Sarcină adăugată. O programezi atingând-o.')) setTitle('');
  };

  return (
    <View>
      <View style={styles.addBox}>
        <Input value={title} onChangeText={setTitle} placeholder="Sarcină nouă…" maxLength={200} onSubmitEditing={add} returnKeyType="done" accessibilityLabel="Titlul sarcinii noi" />
        {title.trim() && ms.length ? (
          <View style={{ marginTop: space.sm }}>
            <Chips>
              {ms.map((m) => <Chip key={m.id} small label={m.title} selected={stage === m.id} onPress={() => setStage(m.id)} />)}
              <Chip small label="Fără etapă" selected={stage === null} onPress={() => setStage(null)} />
            </Chips>
          </View>
        ) : null}
        {title.trim() ? (
          <>
            <View style={{ marginTop: space.sm }}>
              <Chips>
                {ESTIMATES.map((m) => <Chip key={m} small label={`~${formatDuration(m)}`} selected={est === m} onPress={() => setEst(est === m ? null : m)} />)}
              </Chips>
            </View>
            <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
              <Button label="Adaugă" onPress={add} />
            </View>
          </>
        ) : null}
      </View>

      {tks.length === 0 ? <EmptyState title="Nicio sarcină încă." body="Adaugă-le aici; apar în Planner abia când le dai o zi sau o oră." /> : null}
      {groups.map((g) => {
        const list = tks.filter((t) => (g.id ? t.milestoneId === g.id : !t.milestoneId || !ms.some((m) => m.id === t.milestoneId)));
        if (!list.length) return null;
        list.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.start ?? '~').localeCompare(b.start ?? '~') || a.createdAt.localeCompare(b.createdAt));
        return (
          <View key={g.id ?? 'none'} style={{ marginTop: space.lg }}>
            <T v="meta" style={{ marginBottom: space.xs }}>{g.title}</T>
            {list.map((t) => {
              const blockers = t.status !== 'done' ? blockersFor(t, all, milestones) : [];
              const done = t.status === 'done';
              const when = t.start ? `${longDate(toLocalDate(t.start, tz))}, ${hhmm(t.start, tz)}` : t.allDayDate ? longDate(t.allDayDate) : 'neprogramată';
              return (
                <View key={t.id} style={kitStyles.row}>
                  <Pressable onPress={() => sheet.complete(t)} disabled={!!blockers.length && !done} accessibilityRole="checkbox" accessibilityState={{ checked: done, disabled: !!blockers.length && !done }} accessibilityLabel={t.title} style={kitStyles.iconBtn}>
                    {done ? <View style={styles.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View>
                      : blockers.length ? <Lock size={18} color={colors.faint} strokeWidth={1.5} />
                        : <Circle size={22} color={colors.faint} strokeWidth={1.5} />}
                  </Pressable>
                  <Pressable style={{ flex: 1 }} onPress={() => sheet.open({ task: t })} accessibilityRole="button" accessibilityHint="Deschide sarcina: programare, durată, termen">
                    <T v="body" style={done ? { color: colors.muted, textDecorationLine: 'line-through' } : undefined}>{t.title}</T>
                    <T v="label" style={{ fontSize: 13 }}>
                      {when} · ~{formatDuration(taskEffort(t))}{t.actualMinutes != null ? ` · efectiv ${formatDuration(t.actualMinutes)}` : ''}{t.isPriority ? ' · prioritate' : ''}
                    </T>
                    {blockers.length ? <T v="label" style={{ fontSize: 13, color: colors.warning }}>Blocată de: {blockers.map((b) => b.title).join(', ')}</T> : null}
                  </Pressable>
                  <Pressable onPress={() => setOpts(t)} accessibilityRole="button" accessibilityLabel={`Opțiuni pentru ${t.title}`} style={kitStyles.iconBtn}>
                    <MoreHorizontal size={18} color={colors.muted} strokeWidth={1.5} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        );
      })}
      <StatusNote>Progresul ține cont de durata estimată a fiecărei sarcini, nu doar de numărul de bife.</StatusNote>
      {opts ? <TaskOptions t={opts} p={p} onClose={() => setOpts(null)} /> : null}
    </View>
  );
}

function TaskOptions({ t, p, onClose }: { t: Task; p: Project; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const ms = projectMilestones(useCollection('milestones'), p.id);
  const others = projectTasks(useCollection('tasks'), p.id).filter((x) => x.id !== t.id);
  const [deps, setDeps] = useState<string[]>(t.dependsOn ?? []);
  const [stage, setStage] = useState<string | null>(t.milestoneId ?? null);
  const [est, setEst] = useState<number | null>(t.estimatedMinutes ?? null);
  const save = async () => {
    const cur = store.get('tasks', t.id)!;
    const ok = await run(async () => {
      if (stage !== (cur.milestoneId ?? null) || est !== (cur.estimatedMinutes ?? null)) {
        await store.commit({ actor: 'user', kind: 'task.update', description: `Modificat: ${t.title}`, ops: [{ type: 'patch', collection: 'tasks', id: t.id, changes: { milestoneId: stage, estimatedMinutes: est } }] });
      }
      return setTaskDependencies(store, store.get('tasks', t.id)!, deps);
    }, 'Salvat.');
    if (ok) onClose();
  };
  return (
    <BottomSheet title={t.title} onClose={onClose} footer={<Button label="Salvează" onPress={save} />}>
      {ms.length ? (
        <Field label="Etapa">
          <Chips>
            {ms.map((m) => <Chip key={m.id} label={m.title} selected={stage === m.id} onPress={() => setStage(m.id)} />)}
            <Chip label="Fără etapă" selected={stage === null} onPress={() => setStage(null)} />
          </Chips>
        </Field>
      ) : null}
      <Field label="Efort estimat" hint="Folosit pentru progres și pentru a vedea dacă proiectul încape până la termen.">
        <Chips>
          {ESTIMATES.map((m) => <Chip key={m} label={formatDuration(m)} selected={est === m} onPress={() => setEst(m)} />)}
        </Chips>
      </Field>
      {others.length ? (
        <Field label="Depinde de" hint="Nu poate fi bifată sau programată înaintea acestora.">
          <Chips>
            {others.map((o) => <Chip key={o.id} label={o.title} selected={deps.includes(o.id)} onPress={() => setDeps(deps.includes(o.id) ? deps.filter((x) => x !== o.id) : [...deps, o.id])} />)}
          </Chips>
        </Field>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Resources ---------- */

function Resources({ p }: { p: Project }) {
  const store = useStore();
  const run = useRun();
  const [kind, setKind] = useState<'link' | 'note'>('link');
  const [title, setTitle] = useState('');
  const [value, setValue] = useState('');
  const add = async () => {
    const ok = await run(() => addResource(store, p, kind === 'link' ? { kind, title, url: value } : { kind, title, text: value }), 'Resursă adăugată.');
    if (ok) { setTitle(''); setValue(''); }
  };
  const list = [...(p.resources ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <View>
      {list.length === 0 ? <EmptyState title="Nicio resursă încă." body="Păstrează aici linkuri și notițe utile pentru proiect." /> : null}
      {list.map((r) => (
        <View key={r.id} style={kitStyles.row}>
          <Pressable style={{ flex: 1 }} disabled={r.kind !== 'link' || !r.url} onPress={() => r.url && Linking.openURL(r.url)} accessibilityRole={r.kind === 'link' ? 'link' : undefined}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T v="body" style={{ flex: 1 }}>{r.title}</T>
              {r.kind === 'link' ? <ExternalLink size={14} color={colors.muted} strokeWidth={1.5} /> : null}
            </View>
            {r.kind === 'link' && r.url ? <T v="label" style={{ fontSize: 13 }} numberOfLines={1}>{r.url}</T> : null}
            {r.text ? <T v="label" style={{ color: colors.ink, marginTop: 2 }}>{r.text}</T> : null}
          </Pressable>
          <Pressable onPress={() => run(() => removeResource(store, p, r.id), 'Resursă ștearsă.')} accessibilityRole="button" accessibilityLabel={`Șterge ${r.title}`} style={kitStyles.iconBtn}>
            <Trash2 size={16} color={colors.muted} strokeWidth={1.5} />
          </Pressable>
        </View>
      ))}
      <View style={styles.addBox}>
        <Chips>
          <Chip small label="Link" selected={kind === 'link'} onPress={() => setKind('link')} />
          <Chip small label="Notiță" selected={kind === 'note'} onPress={() => setKind('note')} />
        </Chips>
        <View style={{ height: space.sm }} />
        <Input value={title} onChangeText={setTitle} placeholder="Titlu" maxLength={120} accessibilityLabel="Titlul resursei" />
        <View style={{ height: space.sm }} />
        <Input value={value} onChangeText={setValue} placeholder={kind === 'link' ? 'https://…' : 'Text'} autoCapitalize={kind === 'link' ? 'none' : 'sentences'} keyboardType={kind === 'link' ? 'url' : 'default'} multiline={kind === 'note'} accessibilityLabel={kind === 'link' ? 'Adresa linkului' : 'Textul notiței'} />
        <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
          <Button label="Adaugă" onPress={add} disabled={!title.trim() && !value.trim()} />
        </View>
      </View>
      <T v="label" style={{ marginTop: space.md, fontSize: 13 }}>Fotografiile și documentele vin odată cu atașamentele din My notes.</T>
    </View>
  );
}

/* ---------- Budget ---------- */

const lei = (minor: number) => `${new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format(minor / 100)} lei`;

function Budget({ p }: { p: Project }) {
  const store = useStore();
  const profile = useProfile();
  const run = useRun();
  const today = toLocalDate(new Date(), profile.timezone);
  const s = budgetSummary(p);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [kind, setKind] = useState<'spent' | 'reserved'>('spent');
  const add = async () => {
    const minor = Math.round(Number(amount.replace(',', '.')) * 100);
    if (await run(() => addExpense(store, p, { title, amountMinor: minor, date: today, kind }), 'Adăugat.')) { setTitle(''); setAmount(''); }
  };
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <View style={{ flex: 1 }}><T v="heading">{s.budget != null ? lei(s.budget) : '—'}</T><T v="meta">Buget</T></View>
        <View style={{ flex: 1 }}><T v="heading">{lei(s.spent)}</T><T v="meta">Cheltuit</T></View>
        <View style={{ flex: 1 }}><T v="heading">{lei(s.reserved)}</T><T v="meta">Rezervat</T></View>
      </View>
      {s.budget != null ? (
        <>
          <View style={{ marginTop: space.md }}><ProgressBar value={s.budget > 0 ? (s.spent + s.reserved) / s.budget : null} color={s.left! < 0 ? colors.warning : colors.primary} label="Buget folosit" /></View>
          <T v="label" style={{ marginTop: 6, color: s.left! < 0 ? colors.warning : colors.muted }}>{s.left! < 0 ? `Depășit cu ${lei(-s.left!)}` : `Rămas: ${lei(s.left!)}`}</T>
        </>
      ) : <T v="label" style={{ marginTop: space.sm }}>Setează un buget total din „Editează”.</T>}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Cheltuieli și rezervări</T>
      {(p.expenses ?? []).length === 0 ? <T v="label">Nimic încă.</T> : null}
      {[...(p.expenses ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
        <View key={e.id} style={kitStyles.row}>
          <View style={{ flex: 1 }}>
            <T v="body">{e.title}</T>
            <T v="label" style={{ fontSize: 13 }}>{longDate(e.date)} · {e.kind === 'spent' ? 'cheltuit' : 'rezervat'}</T>
          </View>
          <T v="body" style={{ fontFamily: fonts.sansMedium }}>{lei(e.amountMinor)}</T>
          <Pressable onPress={() => run(() => removeExpense(store, p, e.id), 'Șters.')} accessibilityRole="button" accessibilityLabel={`Șterge ${e.title}`} style={kitStyles.iconBtn}>
            <Trash2 size={16} color={colors.muted} strokeWidth={1.5} />
          </Pressable>
        </View>
      ))}
      <View style={styles.addBox}>
        <Chips>
          <Chip small label="Cheltuit" selected={kind === 'spent'} onPress={() => setKind('spent')} />
          <Chip small label="Rezervat" selected={kind === 'reserved'} onPress={() => setKind('reserved')} />
        </Chips>
        <View style={{ height: space.sm }} />
        <Input value={title} onChangeText={setTitle} placeholder="Pe ce" maxLength={120} accessibilityLabel="Descrierea cheltuielii" />
        <View style={{ height: space.sm }} />
        <Input value={amount} onChangeText={setAmount} placeholder="Suma în lei" keyboardType="decimal-pad" accessibilityLabel="Suma în lei" />
        <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
          <Button label="Adaugă" onPress={add} disabled={!title.trim() || !amount.trim()} />
        </View>
      </View>
      <T v="label" style={{ marginTop: space.md, fontSize: 13 }}>Evidență manuală. Legătura cu tranzacțiile din Finance vine în etapa 4.</T>
    </View>
  );
}

const styles = StyleSheet.create({
  checked: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  msRow: { flexDirection: 'row', gap: space.sm },
  timelineCol: { alignItems: 'center', width: 44 },
  vline: { flex: 1, width: hairline, backgroundColor: colors.divider, marginTop: -6 },
  addBox: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.md, marginTop: space.lg, backgroundColor: colors.surfaceRaised },
});
