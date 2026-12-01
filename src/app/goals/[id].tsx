/**
 * Detaliul obiectivului: progres după tipul de măsură, contribuții (proiecte cu ponderi, sarcini),
 * etape, revizuiri (intenție vs rezultat) și status (realizat, pauză, arhivă, abandon asumat).
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Circle, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import type { ActionLogEntry } from '@/data/store';
import {
  addCheckpoint, addReview, deleteGoal, goalHabits, GOAL_STATUS_LABEL, goalProgress, goalTasks, linksOf, linkToGoal, MEASURE_LABEL, periodLabel,
  removeCheckpoint, setGoalCurrent, setGoalStatus, setLinkWeight, toggleCheckpoint, unlinkFromGoal,
} from '@/domain/goals';
import { computeProgress } from '@/domain/projects';
import { toLocalDate } from '@/domain/time';
import type { Goal } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { GoalForm } from '@/ui/GoalForm';
import { BackButton, BottomSheet, Field, Input, kitStyles, ProgressBar, Stepper } from '@/ui/kit';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, space } from '@/ui/theme';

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

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const g = useCollection('goals').find((x) => x.id === id && !x.deletedAt);
  const [editing, setEditing] = useState(false);
  if (!g) {
    return (
      <Screen bottomInset={48}>
        <BackButton fallback="/goals" />
        <EmptyState title="Obiectivul nu mai există." />
      </Screen>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={64}>
        <BackButton fallback="/goals" />
        <EditorialHeader overline={`${g.category} · ${periodLabel(g)}`} title={g.title} compact small />
        {g.description ? <T v="label" style={{ marginTop: -space.sm, marginBottom: space.lg }}>{g.description}</T> : null}
        <Body g={g} onEdit={() => setEditing(true)} />
      </Screen>
      {editing ? <GoalForm goal={g} onClose={() => setEditing(false)} /> : null}
    </View>
  );
}

function Body({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const tz = profile.timezone;
  const today = toLocalDate(new Date(), tz);
  const sheet = useTaskSheet();
  const run = useRun();
  const allLinks = useCollection('goalLinks');
  const projects = useCollection('projects');
  const milestones = useCollection('milestones');
  const tasks = useCollection('tasks');
  const habits = useCollection('habits');
  const data = { links: allLinks, projects, milestones, tasks, habits, habitLogs: useCollection('habitLogs'), today };
  const pr = goalProgress(g, data, tz);
  const links = linksOf(g, allLinks).filter((l) => l.targetType === 'project');
  const gTasks = goalTasks(g, tasks).filter((t) => t.status !== 'cancelled');
  const [linking, setLinking] = useState(false);
  const [newCp, setNewCp] = useState('');
  const [amount, setAmount] = useState('');
  const [review, setReview] = useState<{ intention: string; result: string } | null>(null);
  const [confirm, setConfirm] = useState<null | 'delete' | 'abandon'>(null);
  const [abandonNote, setAbandonNote] = useState('');
  const [showFormula, setShowFormula] = useState(false);

  return (
    <View>
      <T v="meta">{GOAL_STATUS_LABEL[g.status]} · {MEASURE_LABEL[g.measure]}</T>
      {g.measure !== 'qualitative' ? (
        <>
          <T v="title" style={{ marginTop: space.sm }}>{pr.fraction != null ? `${Math.round(pr.fraction * 100)}%` : '—'}</T>
          <View style={{ marginTop: space.sm }}><ProgressBar value={pr.fraction} height={8} label="Progresul obiectivului" /></View>
        </>
      ) : null}
      {g.measure === 'qualitative' || pr.fraction == null || pr.label !== `${Math.round(pr.fraction * 100)}%` ? <T v="body" style={{ marginTop: space.sm }}>{pr.label}</T> : null}
      {g.statusNote ? <T v="label" style={{ marginTop: 4 }}>Notă: {g.statusNote}</T> : null}

      {/* Actualizare după tipul de măsură */}
      {g.measure === 'percent' && !pr.contributions.length ? (
        <Field label="Procent actualizat de tine" hint="Când legi proiecte sau sarcini, procentul se calculează din ele.">
          <Stepper value={g.current ?? 0} onChange={(v) => run(() => setGoalCurrent(store, g, v), 'Actualizat.')} min={0} max={100} step={5} label="procentul" suffix="%" />
        </Field>
      ) : null}
      {g.measure === 'savings' ? (
        <Field label="Suma economisită până acum" hint={`Ultima valoare: ${g.current ?? 0} ${g.unit ?? 'RON'}. Legătura automată cu Finance vine în etapa 4.`}>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Input value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="ex. 2500" accessibilityLabel="Suma economisită" /></View>
            <Button label="Salvează" disabled={!amount.trim()} onPress={async () => { if (await run(() => setGoalCurrent(store, g, Number(amount.replace(',', '.'))), 'Actualizat.')) setAmount(''); }} />
          </View>
        </Field>
      ) : null}
      {g.measure === 'frequency' ? (
        <Field label="Înregistrări manuale" hint="Pe lângă sarcinile legate și realizate în perioadă.">
          <Stepper value={g.current ?? 0} onChange={(v) => run(() => setGoalCurrent(store, g, v), 'Actualizat.')} min={0} max={10000} label="înregistrările" />
        </Field>
      ) : null}
      {g.measure === 'milestones' ? (
        <Field label="Etape">
          {(g.checkpoints ?? []).map((c) => (
            <View key={c.id} style={kitStyles.row}>
              <Pressable onPress={() => run(() => toggleCheckpoint(store, g, c.id), c.done ? 'Redeschisă.' : 'Bifată.')} accessibilityRole="checkbox" accessibilityState={{ checked: c.done }} accessibilityLabel={c.title} style={kitStyles.iconBtn}>
                {c.done ? <View style={styles.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View> : <Circle size={22} color={colors.faint} strokeWidth={1.5} />}
              </Pressable>
              <T v="body" style={[{ flex: 1 }, c.done && { color: colors.muted }]}>{c.title}</T>
              <Pressable onPress={() => run(() => removeCheckpoint(store, g, c.id), 'Etapă ștearsă.')} accessibilityRole="button" accessibilityLabel={`Șterge ${c.title}`} style={kitStyles.iconBtn}>
                <Trash2 size={16} color={colors.muted} strokeWidth={1.5} />
              </Pressable>
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.sm }}>
            <View style={{ flex: 1 }}><Input value={newCp} onChangeText={setNewCp} placeholder="Etapă nouă" maxLength={120} accessibilityLabel="Etapă nouă" onSubmitEditing={async () => { if (newCp.trim() && await run(() => addCheckpoint(store, g, newCp), 'Etapă adăugată.')) setNewCp(''); }} /></View>
            <Button label="Adaugă" disabled={!newCp.trim()} onPress={async () => { if (await run(() => addCheckpoint(store, g, newCp), 'Etapă adăugată.')) setNewCp(''); }} />
          </View>
        </Field>
      ) : null}

      {/* Mijloace: proiecte */}
      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Proiecte legate</T>
      {links.length === 0 ? <T v="label">Niciunul.</T> : null}
      {links.map((l) => {
        const p = projects.find((x) => x.id === l.targetId && !x.deletedAt);
        if (!p) return null;
        const f = computeProgress(p, milestones, tasks).fraction;
        return (
          <View key={l.id} style={[kitStyles.row, { flexWrap: 'wrap' }]}>
            <Pressable style={{ flex: 1, minWidth: 160 }} onPress={() => router.push({ pathname: '/projects/[id]', params: { id: p.id } })} accessibilityRole="button">
              <T v="body">{p.title}</T>
              <T v="label" style={{ fontSize: 13 }}>{f != null ? `${Math.round(f * 100)}% realizat` : 'fără date încă'}</T>
            </Pressable>
            {g.measure === 'percent' ? <Stepper value={l.weight} onChange={(w) => run(() => setLinkWeight(store, l, w), 'Pondere schimbată.')} min={0} max={20} label={`ponderea lui ${p.title}`} /> : null}
            <Button label="Dezleagă" variant="ghost" onPress={() => run(() => unlinkFromGoal(store, l), 'Legătura a fost ștearsă. Proiectul rămâne.')} />
          </View>
        );
      })}
      <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
        <Button label="Leagă un proiect" variant="ghost" onPress={() => setLinking(true)} />
      </View>
      {g.measure !== 'percent' && links.length ? <T v="label" style={{ fontSize: 13, marginTop: 4 }}>Proiectele intră în calcul doar la măsura „Procent”; aici sunt legate ca mijloace.</T> : null}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Obiceiuri care contribuie</T>
      {goalHabits(g, habits).length === 0 ? <T v="label">Niciunul. Le legi din editarea unui obicei, la „Servește obiectivul”.</T> : null}
      {goalHabits(g, habits).map((h) => (
        <Pressable key={h.id} onPress={() => router.push({ pathname: '/habits/[id]', params: { id: h.id } })} style={kitStyles.row} accessibilityRole="button">
          <T v="body" style={{ flex: 1 }}>{h.title}</T>
          <T v="label">{pr.contributions.find((c) => c.id === h.id)?.fraction != null ? `consecvență ${Math.round(pr.contributions.find((c) => c.id === h.id)!.fraction! * 100)}%` : ''}</T>
        </Pressable>
      ))}

      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Sarcini care contribuie</T>
      {gTasks.length === 0 ? <T v="label">Niciuna. Le legi din detaliile unei activități, la „Contribuie la obiectivele”.</T> : null}
      {gTasks.slice(0, 20).map((t) => (
        <Pressable key={t.id} onPress={() => sheet.open({ task: t })} style={kitStyles.row} accessibilityRole="button">
          {t.status === 'done' ? <View style={styles.checked}><Check size={14} color={colors.onPrimary} strokeWidth={2.4} /></View> : <Circle size={22} color={colors.faint} strokeWidth={1.5} />}
          <T v="body" style={{ flex: 1 }}>{t.title}</T>
        </Pressable>
      ))}

      {/* Revizuiri */}
      <T v="meta" style={{ marginTop: space.xl, marginBottom: space.sm }}>Revizuiri</T>
      {(g.reviews ?? []).length === 0 ? <T v="label">Nicio revizuire. O revizuire compară ce ți-ai propus cu ce s-a întâmplat.</T> : null}
      {[...(g.reviews ?? [])].sort((a, b) => b.date.localeCompare(a.date)).map((r) => (
        <View key={r.id} style={kitStyles.row}>
          <View style={{ flex: 1 }}>
            <T v="label" style={{ fontSize: 13 }}>{longDate(r.date)}</T>
            {r.intention ? <T v="body">Intenție: {r.intention}</T> : null}
            {r.result ? <T v="body" style={{ color: colors.ink }}>Rezultat: {r.result}</T> : null}
          </View>
        </View>
      ))}
      {review ? (
        <View style={kitStyles.box}>
          <Input value={review.intention} onChangeText={(intention) => setReview({ ...review, intention })} placeholder="Ce mi-am propus" multiline maxLength={1000} accessibilityLabel="Intenția" />
          <View style={{ height: space.sm }} />
          <Input value={review.result} onChangeText={(result) => setReview({ ...review, result })} placeholder="Ce s-a întâmplat de fapt" multiline maxLength={1000} accessibilityLabel="Rezultatul" />
          <View style={kitStyles.actions}>
            <Button label="Salvează revizuirea" onPress={async () => { if (await run(() => addReview(store, g, { date: today, ...review }), 'Revizuire salvată.')) setReview(null); }} />
            <Button label="Renunț" variant="ghost" onPress={() => setReview(null)} />
          </View>
        </View>
      ) : (
        <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
          <Button label="Adaugă o revizuire" variant="ghost" onPress={() => setReview({ intention: '', result: '' })} />
        </View>
      )}

      <Pressable onPress={() => setShowFormula(!showFormula)} accessibilityRole="button" accessibilityState={{ expanded: showFormula }} style={{ minHeight: 44, justifyContent: 'center', marginTop: space.lg }}>
        <T v="meta">{showFormula ? 'Ascunde' : 'Cum se calculează'}</T>
      </Pressable>
      {showFormula ? <View style={kitStyles.box}><T v="label" style={{ color: colors.ink }}>{pr.formula}</T></View> : null}

      <View style={kitStyles.actions}>
        <Button label="Editează" variant="ghost" onPress={onEdit} />
        <Button label="Discută cu Milo" variant="ghost" onPress={() => router.push({ pathname: '/milo', params: { draft: `Despre obiectivul „${g.title}”: ` } })} />
        {g.status !== 'done' ? <Button label="Marchează realizat" variant="ghost" onPress={() => run(() => setGoalStatus(store, g, 'done'), 'Felicitări! Obiectiv realizat.')} /> : null}
        {g.status === 'active' ? <Button label="Pune pe pauză" variant="ghost" onPress={() => run(() => setGoalStatus(store, g, 'paused'), 'Pus pe pauză.')} /> : null}
        {g.status !== 'active' ? <Button label="Reactivează" variant="ghost" onPress={() => run(() => setGoalStatus(store, g, 'active'), 'Reactivat.')} /> : null}
        {g.status !== 'archived' ? <Button label="Arhivează" variant="ghost" onPress={() => run(() => setGoalStatus(store, g, 'archived'), 'Arhivat.')} /> : null}
        {g.status !== 'abandoned' ? <Button label="Renunț asumat" variant="ghost" onPress={() => setConfirm('abandon')} /> : null}
        {confirm === 'delete'
          ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { if (await run(() => deleteGoal(store, g), 'Obiectiv șters. Proiectele legate rămân.')) router.replace('/goals'); }} />
          : <Button label="Șterge" variant="danger" onPress={() => setConfirm('delete')} />}
      </View>
      {confirm === 'abandon' ? (
        <View style={kitStyles.box}>
          <T v="label" style={{ color: colors.ink, marginBottom: space.sm }}>E în regulă să renunți conștient. Vrei să notezi de ce? (opțional)</T>
          <Input value={abandonNote} onChangeText={setAbandonNote} placeholder="ex. Prioritățile s-au schimbat" maxLength={300} accessibilityLabel="Motivul" />
          <View style={kitStyles.actions}>
            <Button label="Confirm" onPress={async () => { if (await run(() => setGoalStatus(store, g, 'abandoned', abandonNote), 'Obiectiv închis. Istoricul rămâne.')) setConfirm(null); }} />
            <Button label="Renunț" variant="ghost" onPress={() => setConfirm(null)} />
          </View>
        </View>
      ) : null}

      {linking ? (
        <BottomSheet title="Leagă un proiect" onClose={() => setLinking(false)}>
          {projects.filter((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused') && !links.some((l) => l.targetId === p.id)).map((p) => (
            <Pressable key={p.id} style={kitStyles.row} accessibilityRole="button" onPress={async () => { if (await run(() => linkToGoal(store, g, 'project', p.id, 1), `„${p.title}” contribuie acum la obiectiv.`)) setLinking(false); }}>
              <T v="body" style={{ flex: 1 }}>{p.title}</T>
            </Pressable>
          ))}
          {!projects.some((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused') && !links.some((l) => l.targetId === p.id)) ? (
            <EmptyState title="Nu ai proiecte active de legat." action={<Button label="Mergi la My projects" variant="ghost" onPress={() => { setLinking(false); router.push('/projects'); }} />} />
          ) : null}
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  checked: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
