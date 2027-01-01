/** My projects.: următoarele acțiuni, proiectele active, apoi, restrânse, cele în pauză și cele încheiate. */
import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { computeProgress, nextActions, nextStep, projectStatusLabel, sortActive } from '@/domain/projects';
import { toLocalDate } from '@/domain/time';
import type { Project, Task } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, SectionTitle, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Chip, kitStyles, ProgressBar } from '@/ui/kit';
import { ProjectForm } from '@/ui/ProjectForm';
import { ImportSheet } from '@/ui/projectImport';
import { CheckButton, count, Fold, taskMeta } from '@/ui/projectKit';
import { PlanSheet } from '@/ui/projectSheets';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, hairline, lining, space } from '@/ui/theme';

const openProject = (p: Project) => router.push({ pathname: '/projects/[id]', params: { id: p.id } });

export default function ProjectsScreen() {
  const tz = useProfile().timezone;
  const today = toLocalDate(new Date(), tz);
  const projects = useCollection('projects').filter((p) => !p.deletedAt);
  const milestones = useCollection('milestones');
  const tasks = useCollection('tasks');
  const sheet = useTaskSheet();
  const [modal, setModal] = useState<'new' | 'import' | null>(null);
  const [planning, setPlanning] = useState<Task | null>(null);
  const [fold, setFold] = useState<{ paused?: boolean; closed?: boolean }>({});

  const active = sortActive(projects);
  const paused = projects.filter((p) => p.status === 'paused').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const closed = projects.filter((p) => p.status !== 'active' && p.status !== 'paused').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const next = nextActions(active, milestones, tasks, { today, tz });

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton />
        <EditorialHeader title="My projects." right={projects.length ? (
          <Pressable onPress={() => setModal('new')} accessibilityRole="button" accessibilityLabel="Proiect nou" style={kitStyles.iconBtn}><Plus size={26} color={colors.ink} strokeWidth={1.4} /></Pressable>
        ) : undefined} />

        {next.length ? (
          <View style={{ marginBottom: space.xxl }}>
            <SectionTitle title="Next actions" small />
            {next.map(({ task: t, project }) => {
              const m = taskMeta({ ...t, estimatedMinutes: null }, tz, today);
              return (
                <View key={t.id} style={styles.action}>
                  <CheckButton done={false} label={t.title} onPress={() => sheet.complete(t)} />
                  <Pressable style={{ flex: 1, paddingVertical: 6 }} onPress={() => openProject(project)} accessibilityRole="button" accessibilityLabel={`${t.title}, ${project.title}`}>
                    <T v="body" numberOfLines={2}>{t.title}</T>
                    <T v="label" style={[lining, { fontSize: 13 }, m.late && { color: colors.warning }]} numberOfLines={1}>{[...m.bits.slice(0, 1), project.title].join(' · ')}</T>
                  </Pressable>
                  {m.plan ? null : <Chip small label="Planifică" selected={false} onPress={() => setPlanning(t)} />}
                </View>
              );
            })}
          </View>
        ) : null}

        {active.length ? (
          <View style={{ marginBottom: space.xl }}>
            <SectionTitle title="Active projects" small />
            {active.map((p, i) => <ActiveRow key={p.id} p={p} last={i === active.length - 1} next={nextStep(p, milestones, tasks, { today, tz })} progress={computeProgress(p, milestones, tasks)} />)}
          </View>
        ) : (
          <EmptyState title={projects.length ? 'Niciun proiect activ.' : 'Niciun proiect încă.'} body="Ai nevoie doar de un nume. Sarcinile și restul se adaugă pe parcurs." action={<Button label="Proiect nou" onPress={() => setModal('new')} />} />
        )}

        {paused.length ? (
          <Fold title="Paused projects" summary={String(paused.length)} open={!!fold.paused} onToggle={() => setFold({ ...fold, paused: !fold.paused })}>
            {paused.map((p) => <QuietRow key={p.id} p={p} note={p.deadline ? `termen ${longDate(p.deadline)}` : 'fără termen'} />)}
          </Fold>
        ) : null}
        {closed.length ? (
          <Fold title="Completed & archived" summary={String(closed.length)} open={!!fold.closed} onToggle={() => setFold({ ...fold, closed: !fold.closed })}>
            {closed.map((p) => <QuietRow key={p.id} p={p} note={projectStatusLabel(p.status).toLowerCase()} />)}
          </Fold>
        ) : null}
      </Screen>
      {modal === 'new' ? <ProjectForm onClose={() => setModal(null)} onImport={() => setModal('import')} /> : null}
      {modal === 'import' ? <ImportSheet onClose={() => setModal(null)} /> : null}
      {planning ? <PlanSheet t={planning} onClose={() => setPlanning(null)} /> : null}
    </View>
  );
}

function ActiveRow({ p, last, next, progress }: { p: Project; last: boolean; next: Task | null; progress: ReturnType<typeof computeProgress> }) {
  const sum = progress.tasksTotal ? `${progress.tasksDone} din ${count(progress.tasksTotal, 'sarcină', 'sarcini')}` : 'nicio sarcină încă';
  return (
    <Pressable onPress={() => openProject(p)} accessibilityRole="button" accessibilityLabel={`${p.title}. ${p.deadline ? `Termen ${longDate(p.deadline)}. ` : ''}${sum}.${next ? ` Urmează: ${next.title}.` : ''}`} style={({ pressed }) => [styles.row, last && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}>
      <T v="itemTitle" style={{ fontSize: 23, lineHeight: 28 }} numberOfLines={2}>{p.title}</T>
      {p.deadline ? <T v="label" style={[lining, { marginTop: 2 }]}>până pe {longDate(p.deadline)}</T> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <View style={{ flex: 1 }}><ProgressBar value={progress.tasksTotal ? progress.tasksDone / progress.tasksTotal : 0} height={4} label={`Progres ${p.title}`} /></View>
        <T v="label" style={[lining, { fontSize: 13 }]}>{sum}</T>
      </View>
      {next ? <T v="label" style={{ marginTop: space.sm, color: colors.ink }} numberOfLines={1}><T v="label">Urmează: </T>{next.title}</T> : null}
    </Pressable>
  );
}

function QuietRow({ p, note }: { p: Project; note: string }) {
  return (
    <Pressable onPress={() => openProject(p)} accessibilityRole="button" style={[kitStyles.row, { minHeight: 52 }]}>
      <T v="itemTitle" style={{ flex: 1, fontSize: 19, lineHeight: 24 }} numberOfLines={1}>{p.title}</T>
      <T v="label" style={[lining, { fontSize: 13 }]}>{note}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: hairline, borderBottomColor: colors.divider, minHeight: 60 },
  row: { paddingVertical: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
