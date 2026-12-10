/**
 * Health Journey — checklist medical, programări, calendar. Compact, privat.
 */
import { Check, Paperclip, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { addAttachment, ensureChecklist, medicalCalendar, removeAttachment, saveHealthItem, sortedItems, toggleDone, type HealthDraft } from '@/domain/health';
import { toLocalDate } from '@/domain/time';
import type { HealthItem } from '@/domain/types';
import { attachmentsSupported, pickFile } from '@/ui/attachments';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, BottomSheet, Chip, Chips, DateField, Field, Input, kitStyles } from '@/ui/kit';
import { TimeField } from '@/ui/pickers';
import { colors, fonts, hairline, lining, space } from '@/ui/theme';

const KIND_LABEL: Record<HealthItem['kind'], string> = { consult: 'Consultație', investigation: 'Investigație', milestone: 'Tratament', tests: 'Analize' };

function openDataUrl(uri: string) {
  if (Platform.OS !== 'web') return;
  void fetch(uri).then((r) => r.blob()).then((b) => { const u = URL.createObjectURL(b); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); });
}

export default function HealthJourney() {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const items = useCollection('healthItems');
  const sups = useCollection('supplements');
  const logs = useCollection('doseLogs');
  const [edit, setEdit] = useState<HealthItem | 'new' | null>(null);
  const [showCal, setShowCal] = useState(false);
  useEffect(() => { void ensureChecklist(store); }, [store]);
  const list = sortedItems(items, sups, logs, today);
  const done = list.filter((x) => x.item.done).length;
  const cal = medicalCalendar(items, sups, logs, today);
  return (
    <Screen>
      <BackButton fallback="/wellness" />
      <EditorialHeader title="Health Journey." compact />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 18, color: colors.muted, marginTop: -space.md, marginBottom: space.lg }}>Taking care of yourself is productive, too.</T>
      <T v="label" style={{ ...lining }}>{done} din {list.length} finalizate</T>

      {list.map(({ item: i, date, estimated }) => (
        <View key={i.id} style={[s.row, i.done && { opacity: 0.55 }]}>
          <Pressable onPress={() => toggleDone(store, i, today)} accessibilityRole="checkbox" accessibilityState={{ checked: i.done }} accessibilityLabel={i.title} style={s.checkHit}>
            <View style={[s.check, i.done && { backgroundColor: colors.sage, borderColor: colors.sage }]}>{i.done ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
          </Pressable>
          <Pressable onPress={() => setEdit(i)} style={{ flex: 1 }} accessibilityRole="button">
            <T v="body" style={[{ fontFamily: fonts.sansMedium }, i.done && { textDecorationLine: 'line-through' }]}>{i.title}</T>
            <T v="label" style={{ fontSize: 12, ...lining }}>
              {[KIND_LABEL[i.kind], date ? `${estimated ? '~' : ''}${longDate(date)}${i.time ? `, ${i.time}` : ''}${estimated ? ' (orientativ)' : ''}` : 'fără dată', i.location, i.doctor].filter(Boolean).join(' · ')}
              {i.attachments?.length ? ` · ${i.attachments.length} atașament${i.attachments.length > 1 ? 'e' : ''}` : ''}
            </T>
          </Pressable>
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: space.xl, marginTop: space.md }}>
        <Pressable onPress={() => setEdit('new')} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>+ Programare</T></Pressable>
        <Pressable onPress={() => setShowCal(!showCal)} accessibilityRole="button" style={s.link}><T v="label" style={s.linkText}>{showCal ? 'Ascunde calendarul' : 'Calendar medical'}</T></Pressable>
      </View>
      {showCal ? (
        <View style={{ marginTop: space.sm }}>
          {cal.map((c, k) => (
            <View key={k} style={s.calRow}>
              <T v="label" style={{ width: 110, ...lining, color: c.date < today ? colors.faint : colors.ink }}>{c.estimated ? '~' : ''}{longDate(c.date).replace(/ \d{4}$/, '')}{c.date.slice(0, 4) !== today.slice(0, 4) ? ` ${c.date.slice(0, 4)}` : ''}</T>
              <T v="body" style={[{ flex: 1, fontSize: 15 }, c.done && { color: colors.muted }]}>{c.title}{c.time ? ` · ${c.time}` : ''}</T>
            </View>
          ))}
          <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>„~” = orientativ, calculat din tratament (analizele: ~4 săptămâni după ultima doză de fier). Se recalculează singur dacă tratamentul se mută.</T>
        </View>
      ) : null}
      <T v="label" style={{ fontSize: 12, marginTop: space.xl }}>Datele medicale rămân pe telefonul tău (și în backup-ul tău). Nu se trimit lui Milo și nu se partajează automat.</T>
      {edit ? <HealthForm i={edit === 'new' ? null : items.find((x) => x.id === edit.id) ?? edit} onClose={() => setEdit(null)} /> : null}
    </Screen>
  );
}

function HealthForm({ i, onClose }: { i: HealthItem | null; onClose: () => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [f, setF] = useState<HealthDraft>({ title: i?.title ?? '', kind: i?.kind ?? 'consult', date: i?.date ?? null, time: i?.time ?? null, location: i?.location ?? '', doctor: i?.doctor ?? '', notes: i?.notes ?? '', remindDays: i?.remindDays ?? 1 });
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof HealthDraft>(k: K, v: HealthDraft[K]) => setF((x) => ({ ...x, [k]: v }));
  const attach = async () => {
    if (!i) return;
    try { const p = await pickFile('image/*,application/pdf'); if (p) await addAttachment(store, i, { id: newId(), name: p.name, uri: p.dataUrl, mime: p.mime }); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <BottomSheet title={i ? i.title : 'Programare nouă'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={async () => { try { await saveHealthItem(store, f, i?.id); onClose(); } catch (e) { setErr((e as Error).message); } }} /></View>}>
      <Field label="Ce"><Input value={f.title} onChangeText={(v) => set('title', v)} placeholder="ex. Consult endocrinologic" accessibilityLabel="Titlu" /></Field>
      <Field label="Tip"><Chips>{(['consult', 'investigation', 'tests', 'milestone'] as const).map((k) => <Chip key={k} small label={KIND_LABEL[k]} selected={f.kind === k} onPress={() => set('kind', k)} />)}</Chips></Field>
      <Field label="Data" hint={i?.auto && !f.date ? 'Gol = data orientativă calculată din tratament.' : undefined}><DateField label="Data" value={f.date} onChange={(v) => set('date', v)} defaultDate={today} emptyLabel={i?.auto ? 'Orientativ' : 'Fără dată'} /></Field>
      <Field label="Ora (opțional)"><TimeField label="Ora" value={f.time ?? null} onChange={(v) => set('time', v)} /></Field>
      <Field label="Locația (opțional)"><Input value={f.location ?? ''} onChangeText={(v) => set('location', v)} accessibilityLabel="Locația" /></Field>
      <Field label="Medic (opțional)"><Input value={f.doctor ?? ''} onChangeText={(v) => set('doctor', v)} accessibilityLabel="Medic" /></Field>
      <Field label="Notițe (opțional)"><Input value={f.notes ?? ''} onChangeText={(v) => set('notes', v)} multiline accessibilityLabel="Notițe" /></Field>
      <Field label="Memento"><Chips>{[0, 1, 2].map((n) => <Chip key={n} small label={n === 0 ? 'fără' : n === 1 ? 'cu o zi înainte' : 'cu 2 zile înainte'} selected={(f.remindDays ?? 1) === n} onPress={() => set('remindDays', n)} />)}</Chips></Field>
      {i ? (
        <View style={{ marginTop: space.md }}>
          <T v="meta">Rapoarte și analize</T>
          {(i.attachments ?? []).map((a) => (
            <View key={a.id} style={kitStyles.row}>
              <Pressable onPress={() => openDataUrl(a.uri)} style={{ flex: 1 }} accessibilityRole="button"><T v="body" numberOfLines={1}>{a.name}</T></Pressable>
              <Pressable onPress={() => removeAttachment(store, i, a.id)} accessibilityRole="button" accessibilityLabel={`Scoate ${a.name}`} style={{ padding: 8 }}><X size={16} color={colors.muted} strokeWidth={1.5} /></Pressable>
            </View>
          ))}
          {attachmentsSupported ? (
            <Pressable onPress={attach} accessibilityRole="button" style={[s.link, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}><Paperclip size={15} color={colors.ink} strokeWidth={1.5} /><T v="label" style={s.linkText}>Atașează (poză sau PDF, max. 4 MB)</T></Pressable>
          ) : <StatusNote>Atașarea nu e disponibilă aici.</StatusNote>}
          <T v="label" style={{ fontSize: 12 }}>Se păstrează doar în aplicație și în backup-ul tău.</T>
        </View>
      ) : <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Rapoartele le poți atașa după ce salvezi.</T>}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  link: { minHeight: 40, justifyContent: 'center' },
  linkText: { color: colors.ink, fontFamily: fonts.sansMedium },
  calRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: hairline, borderBottomColor: colors.divider },
});


