/**
 * My projects. — rezumat (active, termene apropiate, finalizate) + listă cu status,
 * termen, progres (cu reperul planificat), următorul pas și semnal de risc.
 */
import { router } from 'expo-router';
import { AlertCircle } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { useFreeMinutes } from '@/data/useCapacity';
import { daysBetween, nextStep, projectHealth, projectStatusLabel } from '@/domain/projects';
import { toLocalDate } from '@/domain/time';
import type { Project } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, ProgressBar, Stat } from '@/ui/kit';
import { ProjectForm } from '@/ui/ProjectForm';
import { colors, hairline, space } from '@/ui/theme';

export default function ProjectsScreen() {
  const profile = useProfile();
  const tz = profile.timezone;
  const projects = useCollection('projects').filter((p) => !p.deletedAt);
  const milestones = useCollection('milestones');
  const tasks = useCollection('tasks');
  const freeOn = useFreeMinutes();
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const now = new Date();
  const today = toLocalDate(now, tz);

  const open = projects.filter((p) => p.status === 'active' || p.status === 'paused')
    .sort((a, b) => (a.status === b.status ? (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') : a.status === 'active' ? -1 : 1));
  const closed = projects.filter((p) => !open.includes(p)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const soon = open.filter((p) => p.deadline && daysBetween(today, p.deadline) >= 0 && daysBetween(today, p.deadline) <= 14).length;

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={48}>
        <BackButton />
        <EditorialHeader title="My projects." />
        <View style={styles.stats}>
          <Stat value={open.filter((p) => p.status === 'active').length} label="Active" />
          <Stat value={soon} label="Termen apropiat" />
          <Stat value={projects.filter((p) => p.status === 'done' || (p.status === 'archived')).length} label="Finalizate" />
        </View>

        {open.length === 0 ? (
          <EmptyState title="Niciun proiect încă." body="Un proiect adună etape, sarcini, resurse și, opțional, un buget. Milo te poate ajuta să-l spargi în pași." action={<Button label="Proiect nou" onPress={() => setCreating(true)} />} />
        ) : (
          <>
            {open.map((p) => <ProjectRow key={p.id} p={p} health={projectHealth(p, milestones, tasks, now, tz, freeOn)} next={nextStep(p, milestones, tasks)?.title ?? null} />)}
            <View style={{ alignSelf: 'flex-start', marginTop: space.xl }}>
              <Button label="Proiect nou" onPress={() => setCreating(true)} />
            </View>
          </>
        )}

        {closed.length ? (
          <View style={{ marginTop: space.xxl }}>
            <Pressable onPress={() => setShowClosed(!showClosed)} accessibilityRole="button" accessibilityState={{ expanded: showClosed }} style={{ minHeight: 44, justifyContent: 'center' }}>
              <T v="meta">{showClosed ? 'Ascunde' : 'Arată'} finalizate și arhivate ({closed.length})</T>
            </Pressable>
            {showClosed ? closed.map((p) => <ProjectRow key={p.id} p={p} health={projectHealth(p, milestones, tasks, now, tz)} next={null} />) : null}
          </View>
        ) : null}
      </Screen>
      {creating ? <ProjectForm onClose={() => setCreating(false)} /> : null}
    </View>
  );
}

function ProjectRow({ p, health, next }: { p: Project; health: ReturnType<typeof projectHealth>; next: string | null }) {
  const risky = health.status === 'behind' || health.status === 'impossible' || health.status === 'overdue' || health.risks.length > 0;
  const meta = [projectStatusLabel(p.status), p.deadline ? `termen ${longDate(p.deadline)}` : 'fără termen'];
  if (health.actual != null) meta.push(`${Math.round(health.actual * 100)}%`);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/projects/[id]', params: { id: p.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${p.title}. ${meta.join(', ')}. ${next ? `Următorul pas: ${next}.` : ''} ${risky ? health.risks[0] ?? health.label : ''}`}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <T v="itemTitle" style={{ flex: 1 }} numberOfLines={2}>{p.title}</T>
        {risky ? <AlertCircle size={18} color={colors.warning} strokeWidth={1.6} /> : null}
      </View>
      <T v="label" style={{ marginTop: 2 }}>{meta.join(' · ')}</T>
      <View style={{ marginTop: space.sm }}>
        <ProgressBar value={health.actual} planned={health.planned} label={`Progres ${p.title}`} />
      </View>
      {next ? <T v="label" style={{ marginTop: space.sm, color: colors.ink }} numberOfLines={1}>Următorul pas: {next}</T> : null}
      {risky ? <T v="label" style={{ marginTop: 2, color: colors.warning }} numberOfLines={2}>{health.risks[0] ?? health.label}</T> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, marginBottom: space.xl, paddingBottom: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  row: { paddingVertical: space.lg, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});
