/**
 * Inbox / Brain Dump — captură rapidă (scris sau dictat) și „Organizează cu AI”:
 * fiecare propunere are destinație, dată propusă și bifă; se creează doar ce bifezi, restul rămâne aici.
 */
import { router } from 'expo-router';
import { Check, MoreHorizontal } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { getAccessCode } from '@/data/secret';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { applySelections, capture, dismissItem, editItem, openItems, quickConvert, TARGET_LABEL } from '@/domain/inbox';
import { organizeWithAI } from '@/domain/milo/organize';
import { addDays, toLocalDate } from '@/domain/time';
import type { InboxItem, InboxSegment, InboxTarget } from '@/domain/types';
import { MiloAvatar } from '@/ui/brand';
import { Button, EditorialHeader, EmptyState, Screen, StatusNote, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from '@/ui/kit';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, radius, space } from '@/ui/theme';

const DEST: Record<string, string> = { tasks: 'Planner', shoppingItems: 'Shopping', notes: 'Notițe', projects: 'Proiecte', goals: 'Obiective' };

export default function InboxScreen() {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const all = useCollection('inbox').filter((i) => !i.deletedAt);
  const open = openItems(all);
  const organized = all.filter((i) => i.status === 'organized').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'list' | 'organize'>('list');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState<InboxItem | null>(null);
  const today = toLocalDate(new Date(), profile.timezone);

  const add = async () => {
    try {
      await capture(store, text);
      setText('');
      notify('Pus în Inbox.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const organize = async () => {
    setError(null);
    if (!getAccessCode()) { setError('Conectează-l întâi pe Milo (tab-ul Milo) ca să poți organiza cu AI.'); return; }
    setLoading(true);
    try {
      const props = await organizeWithAI(store, profile, miloClient);
      if (!props.size) setError('Milo nu a găsit nimic de propus. Poți organiza manual din „⋯”.');
      else setMode('organize');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'organize') return <Organize items={open.filter((i) => i.proposal?.segments.length)} today={today} onDone={() => setMode('list')} />;

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={48}>
        <BackButton />
        <EditorialHeader title="Inbox." />
        <T v="label" style={{ marginTop: -space.md, marginBottom: space.lg }}>Scoate din minte tot ce te apasă. Decizi mai târziu ce devine sarcină, notiță sau nimic.</T>
        <Input value={text} onChangeText={setText} placeholder="ex. Plătesc internetul până vineri, cumpăr detergent, sun pe mama mâine…" multiline maxLength={4000} accessibilityLabel="Ce ai în minte" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
          <Button label="Pune în Inbox" onPress={add} disabled={!text.trim()} />
          <T v="label" style={{ flex: 1, fontSize: 12 }}>Poți dicta cu microfonul de pe tastatura iPhone-ului.</T>
        </View>

        {open.length ? (
          <Pressable onPress={organize} disabled={loading} accessibilityRole="button" style={styles.ai}>
            <MiloAvatar size={36} mood={loading ? 'thinking' : 'relaxed'} animated={loading} />
            <View style={{ flex: 1 }}>
              <T v="body" style={{ fontFamily: fonts.sansSemi }}>Organizează cu AI</T>
              <T v="label" style={{ fontSize: 13 }}>{loading ? 'Milo citește…' : `Milo propune o destinație pentru ${open.length === 1 ? 'elementul deschis' : `cele ${open.length} elemente deschise`}. Tu bifezi ce vrei.`}</T>
            </View>
            {loading ? <ActivityIndicator color={colors.primary} /> : null}
          </Pressable>
        ) : null}
        {open.some((i) => i.proposal?.segments.length) && !loading ? (
          <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
            <Button label="Vezi propunerile existente" variant="ghost" onPress={() => setMode('organize')} />
          </View>
        ) : null}
        {error ? <StatusNote>{error}</StatusNote> : null}

        <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Deschise · {open.length}</T>
        {!open.length ? <EmptyState title="Inbox gol." body="Mintea e liberă. Tot ce adaugi aici rămâne până decizi tu." /> : null}
        {open.map((i) => {
          const types = [...new Set(i.proposal?.segments.map((s) => TARGET_LABEL[s.type]) ?? [])];
          return (
            <View key={i.id} style={kitStyles.row}>
              <View style={{ flex: 1 }}>
                <T v="body">{i.text}</T>
                <T v="label" style={{ fontSize: 12 }}>{longDate(i.createdAt.slice(0, 10))}{i.captureMode === 'conversation' ? ' · din conversație' : ''}{types.length ? ` · posibil: ${types.join(', ')}` : ''}</T>
              </View>
              <Pressable onPress={() => setOpts(i)} accessibilityRole="button" accessibilityLabel={`Opțiuni pentru ${i.text.slice(0, 40)}`} style={kitStyles.iconBtn}>
                <MoreHorizontal size={18} color={colors.muted} strokeWidth={1.5} />
              </Pressable>
            </View>
          );
        })}

        {organized.length ? (
          <>
            <T v="meta" style={{ marginTop: space.xl, marginBottom: space.xs }}>Organizate recent</T>
            {organized.map((i) => (
              <View key={i.id} style={kitStyles.row}>
                <Check size={16} color={colors.primary} strokeWidth={2} />
                <View style={{ flex: 1 }}>
                  <T v="label" style={{ color: colors.ink }} numberOfLines={2}>{i.text}</T>
                  <T v="label" style={{ fontSize: 12 }}>→ {[...new Set((i.resultRefs ?? []).map((r) => DEST[r.collection] ?? r.collection))].join(', ')}</T>
                </View>
              </View>
            ))}
          </>
        ) : null}
      </Screen>
      {opts ? <ItemOptions item={opts} today={today} onClose={() => setOpts(null)} /> : null}
    </View>
  );
}

function ItemOptions({ item, today, onClose }: { item: InboxItem; today: string; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const [text, setText] = useState(item.text);
  const run = async (fn: () => Promise<unknown>, msg: string, then?: () => void) => {
    try {
      const r = await fn();
      notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as unknown as { id: string }).id : undefined);
      onClose();
      then?.();
    } catch (e) {
      notify((e as Error).message);
    }
  };
  return (
    <BottomSheet title="Element din Inbox" onClose={onClose}>
      <Field label="Text">
        <Input value={text} onChangeText={setText} multiline maxLength={4000} accessibilityLabel="Textul elementului" />
      </Field>
      <View style={kitStyles.actions}>
        {text.trim() !== item.text ? <Button label="Salvează textul" onPress={() => run(() => editItem(store, item, text), 'Salvat.')} /> : null}
        <Button label="Fă-o sarcină azi" variant="ghost" onPress={() => run(() => quickConvert(store, item, 'task', profile.timezone, today), 'Sarcină în Planner, azi, fără oră.')} />
        <Button label="Fă-o notiță" variant="ghost" onPress={() => run(async () => quickConvert(store, item, 'note', profile.timezone, today), 'Notiță creată.', () => router.push('/notes'))} />
        <Button label="Scoate din Inbox" variant="danger" onPress={() => run(() => dismissItem(store, item), 'Scos din Inbox.')} />
      </View>
    </BottomSheet>
  );
}

/* ---------- Ecranul „Organizează cu AI” ---------- */

const TYPES: InboxTarget[] = ['task', 'obligation', 'shopping', 'note', 'idea', 'project', 'goal'];

function Organize({ items, today, onDone }: { items: InboxItem[]; today: string; onDone: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const { notify } = useTaskSheet();
  const [rows, setRows] = useState(() => items.flatMap((i) => i.proposal!.segments.map((s) => ({ itemId: i.id, segment: { ...s }, selected: s.commitment === 'commitment' || s.type === 'shopping' }))));
  const [editing, setEditing] = useState<string | null>(null);
  const n = rows.filter((r) => r.selected).length;
  const setSeg = (id: string, p: Partial<InboxSegment>) => setRows((rs) => rs.map((r) => (r.segment.id === id ? { ...r, segment: { ...r.segment, ...p } } : r)));

  const confirm = async () => {
    try {
      const { entry, created } = await applySelections(store, rows, profile.timezone, today);
      notify(`Creat: ${created.length}. ${rows.length - created.length ? `${rows.length - created.length} ${rows.length - created.length === 1 ? 'a rămas' : 'au rămas'} în Inbox.` : ''}`, entry.id);
      onDone();
    } catch (e) {
      notify((e as Error).message);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={140}>
        <Pressable onPress={onDone} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <T v="label">‹ Înapoi la Inbox</T>
        </Pressable>
        <EditorialHeader title="Organizează." compact />
        <T v="label" style={{ marginBottom: space.md }}>Ce a găsit Milo. Bifează ce vrei să se creeze; poți schimba tipul, titlul și data. Ce nu bifezi rămâne în Inbox. Dorințele sunt nebifate implicit.</T>
        {items.map((i) => (
          <View key={i.id} style={{ marginBottom: space.lg }}>
            <T v="label" style={styles.source} numberOfLines={3}>„{i.text}”</T>
            {rows.filter((r) => r.itemId === i.id).map((r) => {
              const s = r.segment;
              const open = editing === s.id;
              const dated = s.type === 'task' || s.type === 'obligation';
              const execDate = s.date ?? (s.type === 'obligation' && s.deadline ? s.deadline : today);
              return (
                <View key={s.id} style={[styles.prop, !r.selected && { opacity: 0.6 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
                    <Pressable onPress={() => setRows((rs) => rs.map((x) => (x.segment.id === s.id ? { ...x, selected: !x.selected } : x)))} accessibilityRole="checkbox" accessibilityState={{ checked: r.selected }} accessibilityLabel={s.title} style={kitStyles.iconBtn}>
                      <View style={[styles.box, r.selected && { backgroundColor: colors.primary, borderColor: colors.primary }]}>{r.selected ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
                    </Pressable>
                    <Pressable style={{ flex: 1, paddingTop: 8 }} onPress={() => setEditing(open ? null : s.id)} accessibilityRole="button" accessibilityHint="Editează propunerea">
                      <T v="body">{s.title}</T>
                      <T v="label" style={{ fontSize: 13 }}>
                        → {TARGET_LABEL[s.type]}
                        {dated ? ` · ${s.time ? `${longDate(execDate)}, ${s.time}` : longDate(execDate)}${s.date || s.type === 'obligation' ? '' : ' (implicit azi)'}` : ''}
                        {s.deadline ? ` · termen ${longDate(s.deadline)}` : ''}
                        {s.quantity ? ` · ${s.quantity}` : ''}
                      </T>
                      <T v="label" style={{ fontSize: 12 }}>{s.commitment === 'intention' ? 'dorință' : 'angajament'}{s.reason ? ` · ${s.reason}` : ''}</T>
                    </Pressable>
                  </View>
                  {open ? (
                    <View style={{ paddingLeft: 44, paddingBottom: space.sm }}>
                      <Input value={s.title} onChangeText={(title) => setSeg(s.id, { title })} maxLength={200} accessibilityLabel="Titlul propunerii" />
                      <View style={{ marginTop: space.sm }}>
                        <Chips>{TYPES.map((t) => <Chip key={t} small label={TARGET_LABEL[t]} selected={s.type === t} onPress={() => setSeg(s.id, { type: t })} />)}</Chips>
                      </View>
                      {dated ? (
                        <Field label="Ziua execuției">
                          <DateField value={execDate} onChange={(date) => setSeg(s.id, { date: date ?? today })} label="Ziua execuției" defaultDate={today} emptyLabel="Azi" />
                        </Field>
                      ) : null}
                      {s.type === 'obligation' || s.type === 'project' ? (
                        <Field label="Termen">
                          <DateField value={s.deadline ?? null} onChange={(deadline) => setSeg(s.id, { deadline })} label="Termen-limită" emptyLabel="Fără termen" defaultDate={addDays(today, 7)} />
                        </Field>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
        <T v="label" style={{ fontSize: 12 }}>Produsele pentru Shopping se păstrează și apar în modulul Shopping (etapa 4). Totul se poate anula dintr-o singură atingere după creare.</T>
      </Screen>
      <View style={styles.footer}>
        <Button label={n ? `Creează ${n} ${n === 1 ? 'element' : 'elemente'}` : 'Bifează ce vrei să creezi'} onPress={confirm} disabled={!n} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ai: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surfaceMilo, borderRadius: radius.md, padding: space.md, marginTop: space.xl },
  source: { fontStyle: 'italic', marginBottom: space.xs, color: colors.muted },
  prop: { borderBottomWidth: hairline, borderBottomColor: colors.divider },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.faint, alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.lg, paddingBottom: space.xl, backgroundColor: colors.surface, borderTopWidth: hairline, borderTopColor: colors.divider, alignItems: 'center' },
});
