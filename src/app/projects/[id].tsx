/** Pagina unui proiect: antet, următorul pas, sarcini (cu grupuri opționale), notițe și buget la cerere. */
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, ExternalLink, FileText, MoreHorizontal } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { noteTitle } from '@/domain/notes';
import { exportProject, fileSlug } from '@/domain/projectFile';
import {
  addProjectFile, addProjectTask, budgetSummary, computeProgress, countable, deleteProject, isWebUrl, moveMilestone, nextStep, plannedDate, projectSections, projectStatusLabel,
  removeProjectFile, setProjectStatus, shiftTask, updateProject, type TaskSection,
} from '@/domain/projects';
import { toLocalDate } from '@/domain/time';
import type { Milestone, Project, Task } from '@/domain/types';
import { openDataUrl } from '@/ui/AudioPlayer';
import { attachmentsSupported, downloadText, pickFile } from '@/ui/attachments';
import { Button, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, kitStyles, ProgressBar } from '@/ui/kit';
import { MenuRow } from '@/ui/movementToday';
import { ProjectForm } from '@/ui/ProjectForm';
import { ImportSheet } from '@/ui/projectImport';
import { count, countdown, Fold, lei, QuickAdd, TaskRow, taskMeta, useRun } from '@/ui/projectKit';
import { BudgetTotalSheet, ExpenseSheet, GroupSheet, PlanSheet, ProjectTaskSheet, ResourceSheet } from '@/ui/projectSheets';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, hairline, lining, radius, space } from '@/ui/theme';

type Modal =
  | { k: 'menu' | 'edit' | 'delete' | 'complete' | 'import' | 'newGroup' | 'newExpense' | 'total' | 'note' | 'link' }
  | { k: 'task' | 'plan' | 'group' | 'resource' | 'expense'; id: string };

/** Ce ai restrâns rămâne restrâns cât e aplicația deschisă (fără să scrie în date). */
const remembered = new Map<string, Record<string, boolean>>();

export default function ProjectScreen() {
  const { id, task } = useLocalSearchParams<{ id: string; task?: string }>();
  const p = useCollection('projects').find((x) => x.id === id && !x.deletedAt);
  if (!p) {
    return (
      <Screen bottomInset={48}>
        <BackButton fallback="/projects" />
        <EmptyState title="Proiectul nu mai există." body="Poate a fost șters. Îl poți recupera din Setări › Istoric, cu „Anulează”." />
      </Screen>
    );
  }
  return <ProjectPage key={p.id} p={p} startTask={task} />;
}

function ProjectPage({ p, startTask }: { p: Project; startTask?: string }) {
  const store = useStore();
  const tz = useProfile().timezone;
  const today = toLocalDate(new Date(), tz);
  const milestones = useCollection('milestones');
  const tasks = useCollection('tasks');
  const sheet = useTaskSheet();
  const run = useRun();
  const [modal, setModal] = useState<Modal | null>(startTask ? { k: 'task', id: startTask } : null);
  const [sorting, setSorting] = useState(false);
  const [folds, setFolds] = useState<Record<string, boolean>>(() => remembered.get(p.id) ?? {});
  const close = () => setModal(null);
  const cur = () => store.get('projects', p.id)!;

  const active = p.status === 'active';
  const prog = computeProgress(p, milestones, tasks);
  const sections = projectSections(p.id, milestones, tasks);
  const groups = sections.slice(1);
  const loose = sections[0];
  const next = active ? nextStep(p, milestones, tasks, { today, tz }) : null;
  /** proiect abia creat: cardul „Next step” ține loc de listă */
  const blank = active && !groups.length && !loose.tasks.length;
  const shown = modal && 'id' in modal ? modal.id : null;
  const modalTask = shown && (modal!.k === 'task' || modal!.k === 'plan') ? tasks.find((t) => t.id === shown && !t.deletedAt) : undefined;

  const isOpen = (key: string, def: boolean) => folds[key] ?? def;
  const setFold = (key: string, open: boolean) => { const next = { ...folds, [key]: open }; remembered.set(p.id, next); setFolds(next); };
  const toggle = (key: string, def: boolean) => setFold(key, !isOpen(key, def));
  const openTask = (t: Task) => (t.kind === 'event' || t.recurrenceId ? sheet.open({ task: t }) : setModal({ k: 'task', id: t.id }));
  const add = (group: Milestone | null) => (title: string) => run(() => addProjectTask(store, cur(), { title, milestoneId: group?.id ?? null }));
  const status = async (s: Project['status'], msg: string) => { if (await run(() => setProjectStatus(store, cur(), s), msg)) close(); };
  const save = () => {
    close();
    const ok = downloadText(`ora-${fileSlug(p.title)}-${today}.json`, JSON.stringify(exportProject(store, cur(), tz), null, 2), 'application/json');
    sheet.notify(ok ? 'Fișierul e gata de descărcat.' : 'Exportul merge din aplicația web.');
  };

  const list = (sec: TaskSection, si: number) => {
    const open = sec.tasks.filter((t) => t.status !== 'done');
    const done = sec.tasks.filter((t) => t.status === 'done');
    const key = `done:${sec.group?.id ?? '-'}`;
    const row = (t: Task, trailing?: React.ReactNode) => <TaskRow key={t.id} t={t} all={tasks} milestones={milestones} tz={tz} today={today} quiet={!active} onOpen={() => openTask(t)} onPlan={() => setModal({ k: 'plan', id: t.id })} trailing={trailing} />;
    return (
      <>
        {open.map((t, i) => row(t, sorting ? <Arrows label={t.title} up={i > 0 || si > 0} down={i < open.length - 1 || si < sections.length - 1} onMove={(d) => run(() => shiftTask(store, store.get('tasks', t.id)!, d))} /> : undefined))}
        {done.length && !sorting ? (
          <>
            <Pressable onPress={() => toggle(key, false)} accessibilityRole="button" accessibilityState={{ expanded: isOpen(key, false) }} style={styles.doneToggle}>
              <T v="label" style={[lining, { fontSize: 13 }]}>{count(done.length, 'finalizată', 'finalizate')}</T>
              {isOpen(key, false) ? <ChevronUp size={14} color={colors.muted} /> : <ChevronDown size={14} color={colors.muted} />}
            </Pressable>
            {isOpen(key, false) ? done.map((t) => row(t)) : null}
          </>
        ) : null}
      </>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={80}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <BackButton fallback="/projects" />
          <Pressable onPress={() => setModal({ k: 'menu' })} accessibilityRole="button" accessibilityLabel="Meniul proiectului" style={kitStyles.iconBtn}><MoreHorizontal size={24} color={colors.ink} strokeWidth={1.4} /></Pressable>
        </View>

        {!active ? <T v="overline" style={{ marginBottom: space.xs, color: colors.muted }}>{projectStatusLabel(p.status)}</T> : null}
        <T v="display" accessibilityRole="header" style={{ fontSize: 40, lineHeight: 45 }}>{p.title}</T>
        {p.deadline ? (
          <T v="label" style={[lining, { marginTop: space.xs }]}>până pe {longDate(p.deadline)}{active ? ` · ${countdown(p.deadline, today)}` : ''}</T>
        ) : null}
        <View style={{ marginTop: space.lg }}><ProgressBar value={prog.tasksTotal ? prog.tasksDone / prog.tasksTotal : 0} label="Progresul proiectului" /></View>
        <T v="label" style={[lining, { marginTop: space.sm }]}>{prog.tasksTotal ? `${prog.tasksDone} din ${count(prog.tasksTotal, 'sarcină finalizată', 'sarcini finalizate')}` : 'Nicio sarcină încă'}</T>
        {[p.purpose, p.description, p.risks].filter(Boolean).map((d, i) => <Clamp key={i} text={d!} />)}

        {p.status === 'paused' ? (
          <View style={[kitStyles.box, { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xl }]}>
            <T v="label" style={{ flex: 1, color: colors.ink }}>Fără avertismente și notificări cât e în pauză. Datele și termenele rămân.</T>
            <Chip label="Reia" selected={false} onPress={() => status('active', 'Proiect reluat.')} />
          </View>
        ) : null}

        {active ? (
          <View style={styles.next}>
            <T v="meta" style={{ marginBottom: space.xs }}>Next step</T>
            {next ? <NextStep t={next} tz={tz} today={today} onOpen={() => openTask(next)} onPlan={() => setModal({ k: 'plan', id: next.id })} />
              : prog.tasksTotal ? (
                <>
                  <T v="itemTitle">Toate sarcinile sunt gata.</T>
                  <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Finalizează proiectul" onPress={() => status('done', 'Proiect finalizat.')} /></View>
                </>
              ) : (
                <>
                  <T v="itemTitle">Care e primul pas?</T>
                  <QuickAdd label="Adaugă prima sarcină" placeholder="ex. Sună la locație" onAdd={add(null)} />
                </>
              )}
          </View>
        ) : null}

        {blank ? null : <View style={styles.tasksHead}>
          <T v="heading" accessibilityRole="header">Tasks</T>
          {sections.reduce((n, x) => n + x.tasks.filter((t) => t.status !== 'done').length, 0) > 1 || groups.length > 1 || sorting ? (
            <Pressable onPress={() => setSorting(!sorting)} accessibilityRole="button" accessibilityState={{ selected: sorting }} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: space.lg }}>
              <T v="label" style={{ color: colors.primary }}>{sorting ? 'Gata' : 'Ordonează'}</T>
            </Pressable>
          ) : null}
        </View>}
        {list(loose, 0)}
        {sorting || blank ? null : <QuickAdd label="Adaugă o sarcină" placeholder="Sarcină nouă" onAdd={add(null)} />}

        {groups.map((g, i) => {
          const m = g.group!;
          const own = g.tasks.filter(countable);
          const done = own.filter((t) => t.status === 'done').length;
          const def = !(own.length > 0 && done === own.length);
          const open = sorting || isOpen(m.id, def);
          return (
            <View key={m.id} style={{ marginTop: space.xl }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Pressable onPress={() => toggle(m.id, def)} disabled={sorting} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Grupul ${m.title}, ${done} din ${own.length}`} style={styles.groupHead}>
                  <T v="itemTitle" style={{ flexShrink: 1 }}>{m.title}</T>
                  {sorting ? null : open ? <ChevronUp size={16} color={colors.muted} strokeWidth={1.5} /> : <ChevronDown size={16} color={colors.muted} strokeWidth={1.5} />}
                  <View style={{ flex: 1 }} />
                  <T v="label" style={[lining, { fontSize: 13 }]}>{own.length ? `${done} din ${own.length}` : m.done ? 'finalizat' : 'gol'}</T>
                </Pressable>
                {sorting
                  ? <Arrows label={`grupul ${m.title}`} up={i > 0} down={i < groups.length - 1} onMove={(d) => run(() => moveMilestone(store, store.get('milestones', m.id)!, d))} />
                  : <Pressable onPress={() => setModal({ k: 'group', id: m.id })} accessibilityRole="button" accessibilityLabel={`Editează grupul ${m.title}`} style={[kitStyles.iconBtn, { marginRight: -10 }]}><MoreHorizontal size={18} color={colors.muted} strokeWidth={1.5} /></Pressable>}
              </View>
              <ProgressBar value={own.length ? done / own.length : m.done ? 1 : 0} height={2} label={`Progres ${m.title}`} />
              {m.dueDate ? <T v="label" style={[lining, { marginTop: 6, fontSize: 13 }]}>până pe {longDate(m.dueDate)}</T> : null}
              {open ? <View style={{ marginTop: 4 }}>{list(g, i + 1)}{sorting ? null : <QuickAdd label="Adaugă" placeholder={`Sarcină în „${m.title}”`} onAdd={add(m)} />}</View> : null}
            </View>
          );
        })}
        {sorting ? null : <View style={{ alignSelf: 'flex-start', marginTop: space.lg, marginBottom: space.xxl }}><Chip small label="+ Grup de sarcini" selected={false} onPress={() => setModal({ k: 'newGroup' })} /></View>}

        <Resources p={p} open={isOpen('notes', false)} onToggle={() => toggle('notes', false)} setModal={setModal} />
        {p.budgetEnabled ? <Budget p={p} open={isOpen('budget', false)} onToggle={() => toggle('budget', false)} setModal={setModal} quiet={!active} today={today} /> : null}
      </Screen>

      {modal?.k === 'menu' ? (
        <BottomSheet title={p.title} onClose={close}>
          <MenuRow label="Editează proiectul" onPress={() => setModal({ k: 'edit' })} />
          <MenuRow label={p.budgetEnabled ? 'Dezactivează bugetul' : 'Activează bugetul'} onPress={async () => {
            if (await run(() => updateProject(store, cur(), { budgetEnabled: !p.budgetEnabled }), p.budgetEnabled ? 'Buget ascuns. Sumele rămân salvate.' : 'Buget activat.')) { if (!p.budgetEnabled) setFold('budget', true); close(); }
          }} />
          <MenuRow label="Discută cu Milo" onPress={() => { close(); router.push({ pathname: '/milo', params: { draft: `Despre proiectul „${p.title}”: ` } }); }} />
          <MenuRow label="Completează din fișier JSON" onPress={() => setModal({ k: 'import' })} />
          <MenuRow label="Exportă ca JSON" onPress={save} />
          {active ? <MenuRow label="Pune pe pauză" onPress={() => status('paused', 'Proiect pus pe pauză.')} /> : <MenuRow label={p.status === 'paused' ? 'Reia proiectul' : 'Reactivează proiectul'} onPress={() => status('active', 'Proiect reluat.')} />}
          {p.status !== 'done' ? <MenuRow label="Finalizează proiectul" onPress={() => (prog.tasksTotal > prog.tasksDone ? setModal({ k: 'complete' }) : status('done', 'Proiect finalizat.'))} /> : null}
          {p.status !== 'archived' ? <MenuRow label="Arhivează" onPress={() => status('archived', 'Arhivat. Îl găsești la „Completed & archived”.')} /> : null}
          <Pressable onPress={() => setModal({ k: 'delete' })} accessibilityRole="button" style={{ minHeight: 52, justifyContent: 'center' }}><T v="body" style={{ color: colors.warning }}>Șterge proiectul</T></Pressable>
        </BottomSheet>
      ) : null}
      {modal?.k === 'complete' ? (
        <BottomSheet title="Finalizezi proiectul?" onClose={close} footer={<Button label="Finalizează" onPress={() => status('done', 'Proiect finalizat.')} />}>
          <T v="body">{count(prog.tasksTotal - prog.tasksDone, 'sarcină e încă deschisă', 'sarcini sunt încă deschise')}. Rămân așa cum sunt, iar proiectul se mută la „Completed & archived”.</T>
        </BottomSheet>
      ) : null}
      {modal?.k === 'delete' ? <DeleteSheet p={p} tasks={tasks} tz={tz} onClose={close} /> : null}
      {modal?.k === 'edit' ? <ProjectForm project={p} onClose={close} /> : null}
      {modal?.k === 'import' ? <ImportSheet into={p} onClose={close} /> : null}
      {modal?.k === 'newGroup' ? <GroupSheet p={p} g={null} tasksIn={0} onClose={close} /> : null}
      {modal?.k === 'group' ? <GroupSheet p={p} g={milestones.find((m) => m.id === shown) ?? null} tasksIn={tasks.filter((t) => t.milestoneId === shown && !t.deletedAt).length} onClose={close} /> : null}
      {modal?.k === 'task' && modalTask ? <ProjectTaskSheet t={modalTask} p={p} onClose={close} /> : null}
      {modal?.k === 'plan' && modalTask ? <PlanSheet t={modalTask} onClose={close} /> : null}
      {modal?.k === 'note' || modal?.k === 'link' ? <ResourceSheet p={p} kind={modal.k} onClose={close} /> : null}
      {modal?.k === 'resource' ? (() => { const r = p.resources?.find((x) => x.id === shown); return r ? <ResourceSheet p={p} kind={r.kind} item={r} onClose={close} /> : null; })() : null}
      {modal?.k === 'newExpense' ? <ExpenseSheet p={p} onClose={close} /> : null}
      {modal?.k === 'expense' ? <ExpenseSheet p={p} id={modal.id} onClose={close} /> : null}
      {modal?.k === 'total' ? <BudgetTotalSheet p={p} onClose={close} /> : null}
    </View>
  );
}

function Clamp({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ marginTop: space.md }}><T v="body" style={{ fontSize: 15, lineHeight: 22 }} numberOfLines={open ? undefined : 3}>{text}</T></Pressable>;
}

function NextStep({ t, tz, today, onOpen, onPlan }: { t: Task; tz: string; today: string; onOpen: () => void; onPlan: () => void }) {
  const m = taskMeta(t, tz, today);
  const planned = !!plannedDate(t, tz);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Pressable style={{ flex: 1 }} onPress={onOpen} accessibilityRole="button" accessibilityHint="Deschide sarcina">
        <T v="itemTitle" numberOfLines={3}>{t.title}</T>
        {m.bits.length ? <T v="label" style={[lining, { marginTop: 2 }, m.late && { color: colors.warning }]}>{m.bits.join(' · ')}</T> : null}
      </Pressable>
      <Chip label={planned ? 'Mută' : 'Planifică'} selected={!planned} onPress={onPlan} />
    </View>
  );
}

function Arrows({ label, up, down, onMove }: { label: string; up: boolean; down: boolean; onMove: (d: -1 | 1) => void }) {
  return (
    <View style={{ flexDirection: 'row' }}>
      <Pressable onPress={() => onMove(-1)} disabled={!up} accessibilityRole="button" accessibilityLabel={`Mută ${label} mai sus`} style={[kitStyles.iconBtn, !up && { opacity: 0.2 }]}><ArrowUp size={18} color={colors.ink} strokeWidth={1.5} /></Pressable>
      <Pressable onPress={() => onMove(1)} disabled={!down} accessibilityRole="button" accessibilityLabel={`Mută ${label} mai jos`} style={[kitStyles.iconBtn, !down && { opacity: 0.2 }]}><ArrowDown size={18} color={colors.ink} strokeWidth={1.5} /></Pressable>
    </View>
  );
}

function DeleteSheet({ p, tasks, tz, onClose }: { p: Project; tasks: Task[]; tz: string; onClose: () => void }) {
  const store = useStore();
  const run = useRun();
  const open = tasks.filter((t) => t.projectId === p.id && !t.deletedAt && !['done', 'cancelled', 'skipped'].includes(t.status));
  const planned = open.filter((t) => plannedDate(t, tz)).length;
  const undated = open.length - planned;
  const del = async (mode: 'planned' | 'none') => {
    onClose();
    if (await run(() => deleteProject(store, store.get('projects', p.id)!, 'user', mode), 'Proiect șters.')) router.replace('/projects');
  };
  return (
    <BottomSheet title="Ștergi proiectul?" onClose={onClose} footer={(
      <View style={{ gap: space.sm }}>
        <Button label={planned ? 'Șterge, păstrează ce e în Planner' : 'Șterge proiectul'} variant="danger" onPress={() => del('planned')} />
        {planned ? <Button label="Șterge și sarcinile din Planner" variant="danger" onPress={() => del('none')} /> : null}
        <Button label="Renunț" variant="ghost" onPress={onClose} />
      </View>
    )}>
      <T v="body" style={{ marginTop: space.sm }}>Se șterg „{p.title}”, grupurile, notițele, fișierele și bugetul lui{undated ? `, plus ${count(undated, 'sarcină neplanificată', 'sarcini neplanificate')}` : ''}.</T>
      {planned ? <T v="body" style={{ marginTop: space.sm }}>{count(planned, 'sarcină e planificată', 'sarcini sunt planificate')} în calendar. Alegi mai jos dacă rămân.</T> : null}
      <T v="label" style={{ marginTop: space.md }}>Ce ai finalizat rămâne în istoric. Poți anula imediat după ștergere sau din Setări › Istoric.</T>
    </BottomSheet>
  );
}

/* ---------- Notes & Links ---------- */

function Resources({ p, open, onToggle, setModal }: { p: Project; open: boolean; onToggle: () => void; setModal: (m: Modal) => void }) {
  const store = useStore();
  const run = useRun();
  const files = useCollection('projectFiles').filter((f) => f.projectId === p.id && !f.deletedAt);
  const linked = useCollection('notes').filter((n) => n.projectId === p.id && !n.deletedAt && !n.archived);
  const items = [...(p.resources ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const n = items.length + files.length + linked.length;
  const attach = async (accept: string) => {
    let f: Awaited<ReturnType<typeof pickFile>> = null;
    if (!(await run(async () => { f = await pickFile(accept); }))) return;
    if (f) await run(() => addProjectFile(store, p, f!), 'Atașat.');
  };
  return (
    <Fold title="Notes & Links" summary={n ? String(n) : undefined} open={open} onToggle={onToggle}>
      {items.map((r) => (
        <View key={r.id} style={kitStyles.row}>
          <Pressable style={{ flex: 1 }} onPress={() => setModal({ k: 'resource', id: r.id })} accessibilityRole="button" accessibilityHint="Editează">
            <T v="body">{r.title}</T>
            {r.kind === 'link' && r.url && r.url !== r.title ? <T v="label" style={{ fontSize: 13 }} numberOfLines={1}>{r.url}</T> : null}
            {r.text && r.text !== r.title ? <T v="label" numberOfLines={3}>{r.text}</T> : null}
          </Pressable>
          {r.kind === 'link' && r.url && isWebUrl(r.url) ? <Pressable onPress={() => Linking.openURL(r.url!)} accessibilityRole="link" accessibilityLabel={`Deschide ${r.title}`} style={kitStyles.iconBtn}><ExternalLink size={17} color={colors.ink} strokeWidth={1.5} /></Pressable> : null}
        </View>
      ))}
      {linked.map((x) => (
        <Pressable key={x.id} style={kitStyles.row} onPress={() => router.push({ pathname: '/notes/[id]', params: { id: x.id } })} accessibilityRole="button">
          <T v="body" style={{ flex: 1 }} numberOfLines={1}>{noteTitle(x)}</T>
          <T v="label" style={{ fontSize: 13 }}>My notes</T>
        </Pressable>
      ))}
      {files.map((f) => (
        <View key={f.id} style={kitStyles.row}>
          <Pressable style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }} onPress={() => openDataUrl(f.dataUrl, f.name)} accessibilityRole="button" accessibilityHint="Descarcă">
            {f.kind === 'image' ? <Image source={{ uri: f.dataUrl }} style={styles.thumb} resizeMode="cover" accessibilityLabel={f.name} /> : <View style={[styles.thumb, { alignItems: 'center', justifyContent: 'center' }]}><FileText size={20} color={colors.muted} strokeWidth={1.4} /></View>}
            <T v="label" style={{ flex: 1, color: colors.ink }} numberOfLines={2}>{f.name}</T>
          </Pressable>
          <Pressable onPress={() => run(() => removeProjectFile(store, f), 'Șters.')} accessibilityRole="button" accessibilityLabel={`Șterge ${f.name}`} style={{ minHeight: 44, justifyContent: 'center' }}><T v="label">Șterge</T></Pressable>
        </View>
      ))}
      <View style={{ marginTop: space.md }}>
        <Chips>
          <Chip small label="+ Notiță" selected={false} onPress={() => setModal({ k: 'note' })} />
          <Chip small label="+ Link" selected={false} onPress={() => setModal({ k: 'link' })} />
          {attachmentsSupported ? <Chip small label="+ Fotografie" selected={false} onPress={() => attach('image/*')} /> : null}
          {attachmentsSupported ? <Chip small label="+ Document" selected={false} onPress={() => attach('.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.ppt,.pptx,application/pdf')} /> : null}
        </Chips>
      </View>
    </Fold>
  );
}

/* ---------- Buget ---------- */

function Budget({ p, open, onToggle, setModal, quiet, today }: { p: Project; open: boolean; onToggle: () => void; setModal: (m: Modal) => void; quiet: boolean; today: string }) {
  const b = budgetSummary(p);
  const over = b.left !== null && b.left < 0;
  return (
    <Fold title="Budget" summary={b.items.length || b.budget !== null ? `${lei(b.cost)}${b.budget !== null ? ` din ${lei(b.budget)}` : ''}` : undefined} open={open} onToggle={onToggle}>
      <Pressable onPress={() => setModal({ k: 'total' })} accessibilityRole="button" accessibilityHint="Modifică" style={styles.sum}>
        <T v="body" style={{ flex: 1 }}>Buget total</T>
        <T v="body" style={b.budget === null ? { color: colors.primary } : lining}>{b.budget === null ? 'Stabilește' : lei(b.budget)}</T>
      </Pressable>
      <Sum label="Cheltuieli estimate" value={lei(b.cost)} />
      <Sum label="Achitat" value={lei(b.paid)} />
      <Sum label="Rest de plată" value={lei(b.remaining)} />
      {b.left !== null ? <Sum label={over ? 'Peste buget' : 'Rămâne din buget'} value={lei(Math.abs(b.left))} warn={over} /> : null}
      {b.categories.map((c) => (
        <View key={c.name ?? '-'} style={{ marginTop: space.lg }}>
          {c.name || b.categories.length > 1 ? (
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md }}>
              <T v="itemTitle" style={{ flex: 1, fontSize: 19 }}>{c.name ?? 'Altele'}</T>
              <T v="label" style={[lining, { fontSize: 13 }]}>{lei(c.cost)}</T>
            </View>
          ) : null}
          {c.items.map((e) => {
            const state = [
              e.paidMinor ? (e.remainingMinor ? `achitat ${lei(e.paidMinor)}, rest ${lei(e.remainingMinor)}` : 'achitat integral') : 'neachitat',
              e.dueDate && e.remainingMinor ? `până pe ${longDate(e.dueDate)}` : '',
            ].filter(Boolean).join(' · ');
            const late = !quiet && !!e.dueDate && e.dueDate < today && e.remainingMinor > 0;
            return (
              <Pressable key={e.id} onPress={() => setModal({ k: 'expense', id: e.id })} accessibilityRole="button" accessibilityLabel={`${e.title}, ${lei(e.costMinor)}, ${state}`} style={[kitStyles.row, { alignItems: 'flex-start' }]}>
                <View style={{ flex: 1 }}>
                  <T v="body">{e.title}</T>
                  <T v="label" style={[lining, { fontSize: 13 }, late && { color: colors.warning }]}>{state}</T>
                  {e.notes ? <T v="label" style={{ fontSize: 13 }} numberOfLines={2}>{e.notes}</T> : null}
                </View>
                <T v="body" style={lining}>{lei(e.costMinor)}</T>
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Chip small label="+ Cheltuială" selected={false} onPress={() => setModal({ k: 'newExpense' })} /></View>
    </Fold>
  );
}

function Sum({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <View style={styles.sum}><T v="label" style={{ flex: 1 }}>{label}</T><T v="label" style={[lining, { color: warn ? colors.warning : colors.ink }]}>{value}</T></View>;
}

const styles = StyleSheet.create({
  next: { backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.lg, marginTop: space.xl },
  tasksHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xxl, minHeight: 44 },
  groupHead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  doneToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 },
  sum: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 32 },
  thumb: { width: 52, height: 52, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised, borderWidth: hairline, borderColor: colors.divider },
});
