/** Import de proiect din JSON: alegi fișierul, vezi ce conține, decizi, abia apoi se salvează. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { findTarget, importProject, parseProjectFile, planImport, TEMPLATE, type ProjectFileData } from '@/domain/projectFile';
import type { Project } from '@/domain/types';
import { downloadText, pickFile } from './attachments';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { count } from './projectKit';
import { useTaskSheet } from './TaskSheet';
import { colors, fonts, lining, space } from './theme';

export function ImportSheet({ into, onClose }: { into?: Project; onClose: () => void }) {
  const store = useStore();
  const tz = useProfile().timezone;
  const { notify } = useTaskSheet();
  const projects = useCollection('projects').filter((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused' || p.id === into?.id));
  const [file, setFile] = useState<ProjectFileData | null>(null);
  const [text, setText] = useState('');
  const [target, setTarget] = useState<string | null>(into?.id ?? null);
  const [planDates, setPlanDates] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const read = (raw: string) => {
    setErr(null);
    try {
      const f = parseProjectFile(raw);
      setFile(f);
      setTarget(into?.id ?? findTarget(projects, f)?.id ?? null);
    } catch (e) { setFile(null); setErr(`${(e as Error).message} Nimic nu a fost modificat.`); }
  };
  const choose = async () => {
    try {
      const f = await pickFile('application/json,.json');
      if (f) read(new TextDecoder('utf-8').decode(Uint8Array.from(atob(f.dataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0))));
    } catch (e) { setErr((e as Error).message); }
  };
  const suggested = file ? findTarget(projects, file) : null;
  let plan: ReturnType<typeof planImport> | null = null;
  let planErr: string | null = null;
  if (file) try { plan = planImport(store, file, { targetId: target, planDates, overwrite }, tz, new Date()); } catch (e) { planErr = (e as Error).message; }

  const apply = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const r = await importProject(store, file, { targetId: target, planDates, overwrite }, tz, new Date());
      notify(target ? 'Proiectul a fost completat.' : 'Proiect importat.', r.actionId);
      onClose();
      if (into?.id !== r.projectId) router.push({ pathname: '/projects/[id]', params: { id: r.projectId } });
    } catch (e) { setErr(`${(e as Error).message} Nimic nu a fost modificat.`); } finally { setBusy(false); }
  };

  const nothing = !!plan && !plan.ops.length;
  const adds = plan ? [
    plan.newGroups.length ? count(plan.newGroups.length, 'grup', 'grupuri') : '',
    plan.newTasks.length ? count(plan.newTasks.length, 'sarcină', 'sarcini') : '',
    plan.newNotes ? count(plan.newNotes, 'notiță', 'notițe') : '',
    plan.newLinks ? count(plan.newLinks, 'link', 'linkuri') : '',
    plan.newExpenses ? count(plan.newExpenses, 'cheltuială', 'cheltuieli') : '',
  ].filter(Boolean) : [];
  const groups = plan ? [...new Set(plan.newTasks.map((t) => t.group))] : [];

  return (
    <BottomSheet title={into ? 'Completează din fișier' : 'Importă un proiect'} onClose={onClose} footer={plan ? <Button label={nothing ? 'Totul e deja în Ora' : target ? 'Completează proiectul' : 'Importă proiectul'} disabled={busy || nothing} onPress={apply} /> : undefined}>
      {!file ? (
        <>
          <T v="label" style={{ lineHeight: 20 }}>Alege un fișier JSON. Vezi întâi ce conține și confirmi tu importul.</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.lg }}>
            <Button label="Alege fișierul" onPress={choose} />
            <Button label="Descarcă un model" variant="ghost" onPress={() => { if (!downloadText('ora-proiect-model.json', JSON.stringify(TEMPLATE, null, 2), 'application/json')) setErr('Descărcarea merge din aplicația web.'); }} />
          </View>
          <Field label="Sau lipește conținutul"><Input value={text} onChangeText={(v) => { setText(v); if (v.trim().startsWith('{') && v.trim().endsWith('}')) read(v); }} multiline placeholder="{ … }" autoCapitalize="none" autoCorrect={false} style={{ fontSize: 16 }} accessibilityLabel="Conținut JSON" /></Field>
        </>
      ) : null}
      {err || planErr ? <T v="label" style={{ color: colors.warning, marginTop: space.md, lineHeight: 20 }} accessibilityLiveRegion="polite">{err ?? planErr}</T> : null}
      {file && plan ? (
        <View>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 28, lineHeight: 34, color: colors.ink, ...lining }}>{file.title}</T>
          {file.deadline ? <T v="label" style={lining}>până pe {longDate(file.deadline)}</T> : null}
          {file.description ? <T v="label" style={{ marginTop: 4 }} numberOfLines={3}>{file.description}</T> : null}

          {!into ? (
            <Field label="Unde" hint={suggested && target === null ? `Ai deja „${suggested.title}”. Așa apare un al doilea proiect.` : undefined}>
              <Chips>
                <Chip label="Proiect nou" selected={target === null} onPress={() => setTarget(null)} />
                {(suggested ? [suggested] : []).map((p) => <Chip key={p.id} label={`Completează „${p.title}”`} selected={target === p.id} onPress={() => setTarget(p.id)} />)}
              </Chips>
            </Field>
          ) : null}

          <Field label="Se adaugă">
            <T v="body" style={lining}>{adds.length ? adds.join(', ') : 'nimic nou'}{plan.budget ? `${adds.length ? ', ' : '; '}se activează bugetul` : ''}</T>
            {groups.map((g) => {
              const l = plan!.newTasks.filter((t) => t.group === g);
              return (
                <View key={g ?? '-'} style={{ marginTop: space.md }}>
                  {g ? <T v="itemTitle" style={{ fontSize: 18 }}>{g}</T> : null}
                  {l.slice(0, 8).map((t, i) => <T key={i} v="label" style={{ color: colors.ink, marginTop: 2 }}>· {t.title}{t.done ? ' (finalizată)' : ''}</T>)}
                  {l.length > 8 ? <T v="label" style={{ marginTop: 2 }}>și încă {l.length - 8}</T> : null}
                </View>
              );
            })}
          </Field>

          {plan.filled.length ? <Changes label="Se completează câmpuri goale" list={plan.filled} /> : null}
          {plan.conflicts.length ? (
            <>
              <Changes label="Diferă de ce ai în Ora" list={plan.conflicts} />
              <Toggle label="Înlocuiește cu valorile din fișier" hint={overwrite ? 'Valorile tale de mai sus vor fi înlocuite.' : 'Acum rămân valorile tale.'} value={overwrite} onChange={setOverwrite} />
            </>
          ) : null}
          {plan.datedTasks ? <Toggle label="Pune sarcinile cu dată în Planner" hint={`${count(plan.datedTasks, 'sarcină are', 'sarcini au')} o zi planificată în fișier.${planDates ? '' : ' Acum ar rămâne doar în proiect.'}`} value={planDates} onChange={setPlanDates} /> : null}
          {plan.unchanged || plan.doneKept ? (
            <T v="label" style={[lining, { marginTop: space.lg }]}>{[plan.unchanged ? `${count(plan.unchanged, 'sarcină există', 'sarcini există')} deja` : '', plan.doneKept ? `${count(plan.doneKept, 'sarcină finalizată rămâne neatinsă', 'sarcini finalizate rămân neatinse')}` : ''].filter(Boolean).join(' · ')}</T>
          ) : null}
          {plan.warnings.map((w, i) => <T key={i} v="label" style={{ marginTop: space.sm, color: colors.warning }}>{w}</T>)}
          <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}><Chip small label="Alt fișier" selected={false} onPress={() => { setFile(null); setText(''); setOverwrite(false); setPlanDates(false); }} /></View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

function Changes({ label, list }: { label: string; list: { title: string; fields: string[] }[] }) {
  return (
    <Field label={label}>
      {list.slice(0, 12).map((c, i) => <T key={i} v="label" style={{ color: colors.ink, marginTop: 2 }}>· {c.title}: {c.fields.join(', ')}</T>)}
      {list.length > 12 ? <T v="label" style={{ marginTop: 2 }}>și încă {list.length - 12}</T> : null}
    </Field>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[kitStyles.box, { flexDirection: 'row', alignItems: 'center', gap: space.md }]}>
      <View style={{ flex: 1 }}><T v="body">{label}</T><T v="label" style={[lining, { fontSize: 13 }]}>{hint}</T></View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel={label} />
    </View>
  );
}
