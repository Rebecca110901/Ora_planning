/**
 * Execution Guide — ilustrația ta (ambele poziții), pregătirea aparatului, execuția, greșelile,
 * alternativele, reglajele tale pe fiecare aparat și Gym Confidence.
 */
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import { newId } from '@/data/ids';
import { useStore } from '@/data/StoreProvider';
import { CONFIDENCE_LABEL, confidenceOf, deleteCustomExercise, deleteProfile, ensureMovement, isMachine, profilesFor, saveProfile, setConfidence, SETTING_LABEL, type ProfileDraft } from '@/domain/movementLibrary';
import { exerciseSeries } from '@/domain/movementStats';
import type { Confidence, ExerciseDefinition, MachineProfile } from '@/domain/types';
import { pickImage } from '@/ui/attachments';
import { Button, Screen, T } from '@/ui/components';
import { BackButton, BottomSheet, Chip, Chips, Field, Input, kitStyles } from '@/ui/kit';
import { Art, ExerciseForm, LinkBtn, mStyles, shortDate, useAct, usedText, useMovement, type Movement } from '@/ui/movementKit';
import { openSession } from '@/ui/movementSession';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, lining, radius, space } from '@/ui/theme';

const LEVELS: Confidence[] = ['learn', 'familiar', 'confident'];

export default function Guide() {
  const store = useStore();
  const { id, loc } = useLocalSearchParams<{ id: string; loc?: string }>();
  const m = useMovement();
  const e = m.byId.get(id);
  const [picked, setView] = useState<'both' | 0 | 1 | null>(null);
  const [edit, setEdit] = useState<MachineProfile | 'new' | null>(null);
  const [all, setAll] = useState(false);
  const [own, setOwn] = useState<null | 'edit' | 'delete'>(null);
  const act = useAct();
  const { notify: setMsg } = useTaskSheet();
  useEffect(() => { void ensureMovement(store); }, [store]);
  if (!e) return <Screen><BackButton fallback="/movement" /><T style={{ fontFamily: fonts.serifItalic, fontSize: 22, color: colors.muted, marginTop: space.xl }}>{m.list.length ? 'Exercițiul nu e în bibliotecă.' : 'Se deschide biblioteca…'}</T></Screen>;
  const ill = e.illustration;
  // două vederi aproape identice ale aceleiași poziții: ajunge una
  const view = picked ?? (ill?.frames[0]?.label === 'Poziția de referință' ? 0 : 'both');
  const level = confidenceOf(m.mset, e);
  const machines = profilesFor(m.profiles, e.id).sort((a, b) => Number(b.locationId === loc) - Number(a.locationId === loc));
  const last = exerciseSeries(m.d).filter((x) => x.exerciseId === e.id).flatMap((x) => x.points.map((p) => ({ x, p }))).sort((a, b) => b.p.date.localeCompare(a.p.date));
  const machine = isMachine(e);
  return (
    <Screen>
      <BackButton fallback="/movement" />
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 38, lineHeight: 44, color: colors.ink, ...lining }} accessibilityRole="header">{e.name}</T>
      <T v="label" style={{ marginTop: 2 }}>{[e.nameRo, e.muscles.join(', ')].filter(Boolean).join(' · ')}</T>
      {e.equipment ? <T v="label" style={{ fontSize: 13 }}>{e.equipment[0].toUpperCase() + e.equipment.slice(1)}</T> : null}

      {e.custom ? <View style={{ flexDirection: 'row', gap: space.xl }}><LinkBtn strong label="Editează" onPress={() => setOwn('edit')} /><LinkBtn label="Șterge" onPress={() => setOwn('delete')} /></View> : null}
      <View style={{ marginTop: space.lg, ...(ill ? {} : { maxWidth: 180 }) }}>
        {ill && view !== 'both' ? <Art ill={ill} name={e.name} frame={view} /> : <Art ill={ill} name={e.name} />}
        {ill ? (
          <>
            {view === 'both' ? <View style={{ flexDirection: 'row', marginTop: 4 }}>{ill.frames.map((f) => <T key={f.label} v="label" style={{ flex: 1, textAlign: 'center', fontSize: 12.5 }}>{f.label}</T>)}</View> : null}
            <View style={{ alignItems: 'center', marginTop: space.sm }}><Chips>
              <Chip small label="Ambele" selected={view === 'both'} onPress={() => setView('both')} />
              {ill.frames.map((f, i) => <Chip key={f.label} small label={f.label} selected={view === i} onPress={() => setView(i as 0 | 1)} />)}
            </Chips></View>
            <T v="label" style={s.note}>{ill.note ?? 'Ilustrație orientativă.'}</T>
          </>
        ) : null}
      </View>

      <List title={machine ? 'Machine Setup' : 'Setup'} items={e.setup} />
      {machine && e.equipmentVerification?.startsWith('unverified') && !e.custom ? <T v="label" style={s.note}>Aparatul din sala ta nu e confirmat. Verifică reglajul cu instrucțiunile de pe aparat sau cu antrenorul.</T> : null}
      <List title="Execution" items={e.execution} numbered />
      <List title="Common Mistakes" items={e.commonMistakes} />
      <T v="label" style={s.note}>Oprește-te la durere ascuțită, amețeală sau disconfort neobișnuit.</T>

      {e.alternativeIds.length ? (
        <>
          <T style={mStyles.h}>Alternative Exercises</T>
          {e.alternativeIds.map((a) => m.byId.get(a)).filter((a): a is ExerciseDefinition => !!a).map((a) => (
            <Pressable key={a.id} onPress={() => router.push({ pathname: '/movement/exercise/[id]', params: { id: a.id, ...(loc ? { loc } : {}) } })} accessibilityRole="button" style={[kitStyles.row, { paddingVertical: space.sm }]}>
              <Art ill={a.illustration} name={a.name} frame={0} width={64} />
              <View style={{ flex: 1 }}><T v="body">{a.name}</T><T v="label" style={{ fontSize: 13 }}>{a.nameRo}</T></View>
              <ChevronRight size={16} color={colors.faint} strokeWidth={1.4} />
            </Pressable>
          ))}
          {e.alternativeNote ? <T v="label" style={s.note}>{e.alternativeNote}</T> : null}
        </>
      ) : null}

      <T style={mStyles.h}>My Settings</T>
      {machines.map((p) => (
        <Pressable key={p.id} onPress={() => setEdit(p)} accessibilityRole="button" style={[kitStyles.row, { alignItems: 'flex-start' }]}>
          <View style={{ flex: 1 }}>
            <T v="body" style={{ fontFamily: fonts.sansMedium }}>{p.name}</T>
            <T v="label" style={{ fontSize: 13 }}>{[m.locName(p.locationId), p.brand, p.model].filter(Boolean).join(' · ')}</T>
            {Object.entries(p.settings).map(([k, v]) => <T key={k} v="label" style={{ color: colors.ink, ...lining }}>{SETTING_LABEL[k] ?? k}: {v}</T>)}
            {p.notes ? <T v="label" style={{ marginTop: 2 }}>{p.notes}</T> : null}
          </View>
          {p.photo ? <Image source={{ uri: p.photo.dataUrl }} accessibilityLabel={`Fotografia aparatului ${p.name}`} style={{ width: 72, height: 72, borderRadius: radius.sm }} /> : null}
        </Pressable>
      ))}
      {!machines.length ? <T v="label">{machine ? 'Notează aici scaunul, spătarul și celelalte reglaje, separat pentru fiecare sală.' : 'Poți păstra aici note pentru fiecare locație.'}</T> : null}
      <LinkBtn strong label={machine ? 'Adaugă un aparat' : 'Adaugă o notă'} onPress={() => setEdit('new')} />

      <T style={mStyles.h}>Gym Confidence</T>
      <View style={{ marginTop: space.sm }}><Chips>{LEVELS.map((l) => <Chip key={l} label={CONFIDENCE_LABEL[l]} selected={level === l} onPress={() => setConfidence(store, e.id, l)} />)}</Chips></View>

      {last.length ? (
        <>
          <T style={mStyles.h}>Istoricul tău</T>
          {last.slice(0, all ? 60 : 4).map(({ x, p }) => (
            <Pressable key={x.key + p.workoutId} onPress={() => openSession(p.workoutId)} accessibilityRole="button" accessibilityHint="Deschide sesiunea" style={[kitStyles.row, { paddingVertical: space.sm }]}>
              <View style={{ flex: 1 }}>
                <T v="label" style={{ fontSize: 13, ...lining }}>{[shortDate(p.date), m.machineName(x.machineProfileId), m.locName(x.locationId)].filter(Boolean).join(' · ')}</T>
                <T v="body" style={lining}>{usedText({ sets: p.log, loadMode: x.loadMode })}</T>
                {p.note ? <T style={{ fontFamily: fonts.serifItalic, fontSize: 16, lineHeight: 21, color: colors.ink }}>{p.note}</T> : null}
              </View>
            </Pressable>
          ))}
          {last.length > 4 && !all ? <LinkBtn strong label="Tot istoricul" onPress={() => setAll(true)} /> : null}
        </>
      ) : null}
      {e.sourceLinks.map((u) => <LinkBtn key={u} label={`Sursă: ${u.replace(/^https:\/\/(www\.)?/, '').split('/')[0]}`} onPress={() => { void Linking.openURL(u); }} />)}
      {own === 'edit' ? <ExerciseForm exercise={e} onClose={() => setOwn(null)} onSaved={() => { setOwn(null); setMsg('Exercițiul e modificat. Sesiunile făcute rămân la fel.'); }} /> : null}
      {own === 'delete' ? (
        <BottomSheet title="Ștergi exercițiul?" onClose={() => setOwn(null)} footer={<View style={{ gap: space.sm }}><Button label="Șterge" variant="danger" onPress={() => { setOwn(null); if (router.canGoBack()) router.back(); else router.replace('/movement/library' as Href); void act(() => deleteCustomExercise(store, e), `${e.name}: șters din bibliotecă.`); }} /><Button label="Păstrează" variant="ghost" onPress={() => setOwn(null)} /></View>}>
          <T v="label" style={{ lineHeight: 20 }}>Dispare din bibliotecă. Sesiunile și antrenamentele în care l-ai folosit îl păstrează.</T>
        </BottomSheet>
      ) : null}
      {edit ? <MachineSheet m={m} e={e} profile={edit === 'new' ? null : edit} loc={loc ?? null} onClose={() => setEdit(null)} onDone={setMsg} /> : null}
    </Screen>
  );
}

function List({ title, items, numbered }: { title: string; items: string[]; numbered?: boolean }) {
  if (!items.length) return null;
  return (
    <View>
      <T style={mStyles.h}>{title}</T>
      {items.map((x, i) => <View key={x} style={{ flexDirection: 'row', gap: space.sm, marginTop: space.sm }}><T v="label" style={{ width: 16, lineHeight: 23, ...lining }}>{numbered ? i + 1 : '·'}</T><T v="body" style={{ flex: 1 }}>{x}</T></View>)}
    </View>
  );
}

function MachineSheet({ m, e, profile, loc, onClose, onDone }: { m: Movement; e: ExerciseDefinition; profile: MachineProfile | null; loc: string | null; onClose: () => void; onDone: (x: string) => void }) {
  const store = useStore();
  const locs = m.mset?.locations ?? [];
  const [f, setF] = useState<ProfileDraft>(() => profile ?? { exerciseId: e.id, locationId: loc ?? m.mset?.defaultLocationId ?? locs[0]?.id ?? 'home', name: e.name, settings: {}, brand: null, model: null, qrUrl: null, notes: null, photo: null, confidence: null });
  const [more, setMore] = useState(!!(profile?.brand || profile?.model || profile?.qrUrl));
  const [err, setErr] = useState<string | null>(null);
  const up = (ch: Partial<ProfileDraft>) => setF((x) => ({ ...x, ...ch }));
  const save = async () => {
    try {
      await saveProfile(store, { exerciseId: f.exerciseId, locationId: f.locationId, name: f.name, settings: f.settings, brand: f.brand, model: f.model, qrUrl: f.qrUrl, notes: f.notes, photo: f.photo, confidence: f.confidence }, profile?.id);
      onDone('Reglajele sunt salvate.'); onClose();
    } catch (x) { setErr((x as Error).message); }
  };
  return (
    <BottomSheet title={profile ? profile.name : isMachine(e) ? 'Aparat nou' : 'Notă nouă'} onClose={onClose} footer={<View>{err ? <T v="label" style={{ color: colors.warning, marginBottom: space.sm }}>{err}</T> : null}<Button label="Salvează" onPress={save} /></View>}>
      <Field label="Nume"><Input value={f.name} onChangeText={(v) => up({ name: v })} placeholder={`ex. ${e.name} A`} /></Field>
      <Field label="Locația"><Chips>{locs.map((l) => <Chip key={l.id} small label={l.name} selected={f.locationId === l.id} onPress={() => up({ locationId: l.id })} />)}</Chips></Field>
      {e.settingsFields.map((k) => <Field key={k} label={SETTING_LABEL[k] ?? k}><Input value={f.settings[k] ?? ''} onChangeText={(v) => up({ settings: { ...f.settings, [k]: v } })} placeholder={k.endsWith('Kg') ? 'opțional' : 'ex. poziția 4'} accessibilityLabel={SETTING_LABEL[k] ?? k} /></Field>)}
      <Field label="Note"><Input value={f.notes ?? ''} onChangeText={(v) => up({ notes: v })} multiline /></Field>
      <Field label="Cât de bine îl cunoști"><Chips>{LEVELS.map((l) => <Chip key={l} small label={CONFIDENCE_LABEL[l]} selected={f.confidence === l} onPress={() => up({ confidence: f.confidence === l ? null : l })} />)}</Chips></Field>
      <Field label="Fotografie (opțional)">
        {f.photo ? <Image source={{ uri: f.photo.dataUrl }} accessibilityLabel="Fotografia aparatului" style={{ width: '100%', height: 200, borderRadius: radius.md }} resizeMode="cover" /> : null}
        <View style={{ flexDirection: 'row', gap: space.xl }}>
          <LinkBtn strong label={f.photo ? 'Schimbă' : 'Alege o fotografie'} onPress={async () => { try { const p = await pickImage(900); if (p) up({ photo: { id: newId(), kind: 'image', name: p.name, mime: p.mime, size: p.size, dataUrl: p.dataUrl, createdAt: new Date().toISOString() } }); } catch (x) { setErr((x as Error).message); } }} />
          {f.photo ? <LinkBtn label="Scoate" onPress={() => up({ photo: null })} /> : null}
        </View>
      </Field>
      {more ? (
        <>
          <Field label="Producător"><Input value={f.brand ?? ''} onChangeText={(v) => up({ brand: v })} /></Field>
          <Field label="Model"><Input value={f.model ?? ''} onChangeText={(v) => up({ model: v })} /></Field>
          <Field label="Linkul din codul QR"><Input value={f.qrUrl ?? ''} onChangeText={(v) => up({ qrUrl: v })} autoCapitalize="none" /></Field>
        </>
      ) : <LinkBtn label="Producător, model, cod QR" onPress={() => setMore(true)} />}
      {profile ? <LinkBtn danger label="Șterge aparatul (istoricul rămâne)" onPress={async () => { await deleteProfile(store, profile); onDone('Aparatul a fost șters.'); onClose(); }} /> : null}
    </BottomSheet>
  );
}

const s = StyleSheet.create({ note: { fontSize: 12.5, lineHeight: 17, marginTop: space.md } });
