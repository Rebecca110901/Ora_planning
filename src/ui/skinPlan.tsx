/**
 * Planul unei rutine importate: importul din fișier, acomodarea, alternarea măștii, produsele în
 * așteptare și regulile. Aceleași piese vizuale ca restul Skin Ritual.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useStore } from '@/data/StoreProvider';
import { alternateDue, DAY_LONG, extendTransition, firstExfoliantEvening, nextAlternate, scheduleFor, setAlternateAnchor, setHeld, setPostponed, type SkinData } from '@/domain/skin';
import { importSkinRitual, parseSkinFile, previewSkinImport, type SkinImportPreview } from '@/domain/skinImport';
import { addDays, weekday } from '@/domain/time';
import type { LocalDate } from '@/domain/types';
import { pickFile } from './attachments';
import { Button, T } from './components';
import { longDate } from './format';
import { BottomSheet, Chip, Chips, Field, Input, kitStyles } from './kit';
import { colors, fonts, space } from './theme';

type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<void>;

/* ---------- Import ---------- */

export function SkinImportSheet({ d, today, onClose, onDone }: { d: SkinData; today: LocalDate; onClose: () => void; onDone: (msg: string) => void }) {
  const store = useStore();
  const [text, setText] = useState('');
  const [pv, setPv] = useState<SkinImportPreview | null>(null);
  const [anchor, setAnchor] = useState<LocalDate | null>(null);
  const [tolerated, setTolerated] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = (raw: string) => {
    setErr(null); setPv(null);
    try {
      const p = previewSkinImport(parseSkinFile(raw), d, today);
      setPv(p); setAnchor(p.anchors[0] ?? null); setTolerated([]);
    } catch (e) { setErr((e as Error).message); }
  };
  const choose = async () => {
    try {
      const f = await pickFile('application/json,.json');
      if (!f) return;
      const bytes = Uint8Array.from(atob(f.dataUrl.split(',')[1] ?? ''), (c) => c.charCodeAt(0));
      read(new TextDecoder('utf-8').decode(bytes));
    } catch (e) { setErr((e as Error).message); }
  };
  const apply = async () => {
    if (!pv) return;
    setBusy(true); setErr(null);
    try {
      const r = await importSkinRitual(store, d, today, pv.file, { anchor, hold: pv.conditional.filter((x) => !tolerated.includes(x.id)).map((x) => x.id) });
      onDone(`Rutina e activă de azi: ${r.added} produse noi, ${r.updated} actualizate. Poți anula din Setări → Istoric acțiuni.`);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const renamed = pv?.matched.filter((m) => m.renamed) ?? [];
  return (
    <BottomSheet title="Importă o rutină" onClose={onClose} footer={pv ? <Button label={busy ? 'Se aplică…' : 'Aplică rutina de azi înainte'} disabled={busy} onPress={apply} /> : undefined}>
      <T v="label">Alege fișierul JSON al rutinei. Vezi întâi ce se schimbă; istoricul, pozele și datele de deschidere rămân.</T>
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}><Button label="Alege fișierul" variant="ghost" onPress={choose} /></View>
      {!pv ? <Field label="Sau lipește conținutul"><Input value={text} onChangeText={(v) => { setText(v); if (v.trim().startsWith('{') && v.trim().endsWith('}')) read(v); }} multiline placeholder="{ … }" style={{ minHeight: 90, fontSize: 13 }} autoCapitalize="none" /></Field> : null}
      {err ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>{err}</T> : null}
      {pv ? (
        <View style={{ marginTop: space.lg }}>
          <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, color: colors.ink }}>{pv.file.title}</T>
          {pv.alreadyActive ? <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>Rutina e deja activă. Dacă o aplici din nou, programul revine la cel din fișier și acomodarea reîncepe azi.</T> : null}
          <T v="meta" style={{ marginTop: space.md }}>Produse</T>
          <T v="body" style={{ marginTop: 4 }}>Noi: {pv.added.length ? pv.added.map((x) => x.name).join(', ') : 'niciunul'}</T>
          <T v="body" style={{ marginTop: 4 }}>Găsite în inventar: {pv.matched.length}</T>
          {renamed.map((m) => <T key={m.file.id} v="label" style={{ marginTop: 4 }}>„{m.product.name}” devine „{[m.file.brand, m.file.name].filter(Boolean).join(' · ')}”</T>)}
          {pv.transitionUntil ? (
            <>
              <T v="meta" style={{ marginTop: space.lg }}>Acomodare</T>
              <T v="label" style={{ marginTop: 4, color: colors.ink }}>Până pe {longDate(addDays(pv.transitionUntil, -1))}, seara cu exfoliant e înlocuită cu una calmantă.{pv.firstExfoliant ? ` Prima seară cu exfoliant: ${longDate(pv.firstExfoliant)}.` : ''}</T>
            </>
          ) : null}
          {pv.conditional.map((x) => (
            <Field key={x.id} label={`Folosești deja constant și tolerezi bine ${x.name}?`}>
              <Chips>
                <Chip small label="Nu / nu știu" selected={!tolerated.includes(x.id)} onPress={() => setTolerated((xs) => xs.filter((y) => y !== x.id))} />
                <Chip small label="Da" selected={tolerated.includes(x.id)} onPress={() => setTolerated((xs) => [...xs.filter((y) => y !== x.id), x.id])} />
              </Chips>
              {!tolerated.includes(x.id) ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Rămâne în așteptare; îl reintroduci din Program când ești pregătită.</T> : null}
            </Field>
          ))}
          {pv.anchors.length ? (
            <Field label={`Prima seară ${pv.file.alternatingSunday!.alternateEvening.title}`}>
              <Chips>
                {pv.anchors.map((x) => <Chip key={x} small label={longDate(x)} selected={anchor === x} onPress={() => setAnchor(x)} />)}
                <Chip small label="Aleg mai târziu" selected={!anchor} onPress={() => setAnchor(null)} />
              </Chips>
              <T v="label" style={{ fontSize: 12, marginTop: 4 }}>Apoi, automat, la fiecare {pv.file.alternatingSunday!.intervalWeeks} săptămâni.</T>
            </Field>
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}

/* ---------- Seara cu mască / acomodare (tab Ritual) ---------- */

export function EveningPlanNote({ d, date, today, run }: { d: SkinData; date: LocalDate; today: LocalDate; run: Run }) {
  const store = useStore();
  const sched = scheduleFor(d.schedules, date);
  const plan = sched?.plan;
  if (!plan || date < today || d.logs.some((l) => l.date === date && !l.deletedAt && l.evening?.steps)) return null;
  const due = alternateDue(sched, date);
  if (due) {
    const off = !!d.settings?.postponed?.includes(date);
    const next = nextAlternate(d, addDays(date, 1));
    return (
      <View style={kitStyles.box}>
        <T v="body" style={{ fontFamily: fonts.sansMedium }}>{off ? 'Masca e amânată' : plan.alternate!.theme}</T>
        <T v="label">{off ? `O seară simplificată, fără mască.${next ? ` Următoarea: ${longDate(next)}.` : ''}` : `O dată la ${plan.alternate!.intervalWeeks} săptămâni. Dacă pielea e sensibilă sau iritată, amână masca.`}</T>
        <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}>
          <Button label={off ? 'Folosește totuși masca' : 'Amână masca'} variant="ghost" onPress={() => run(() => setPostponed(store, date, !off), off ? 'Masca e din nou în program.' : 'Masca a fost amânată.')} />
        </View>
      </View>
    );
  }
  return null;
}

/* ---------- Planul (tab Program) ---------- */

export function PlanCard({ d, today, run }: { d: SkinData; today: LocalDate; run: Run }) {
  const store = useStore();
  const [rules, setRules] = useState(false);
  const plan = scheduleFor(d.schedules, today)?.plan;
  if (!plan) return null;
  const inTransition = !!plan.transitionUntil && today < plan.transitionUntil;
  const exf = firstExfoliantEvening(d, today);
  const alt = plan.alternate;
  const next = alt ? nextAlternate(d, today) : null;
  const toDay = alt ? addDays(today, (alt.weekday - weekday(today) + 7) % 7) : today;
  const options = Array.from({ length: 5 }, (_, i) => addDays(toDay, i * 7)).filter((x) => !plan.transitionUntil || x >= plan.transitionUntil);
  const held = d.products.filter((p) => plan.held.includes(p.id) && !p.deletedAt);
  return (
    <View style={kitStyles.box}>
      <T style={{ fontFamily: fonts.serifItalic, fontSize: 21, color: colors.ink }}>{plan.title}</T>
      {plan.transitionUntil ? (
        <View style={{ marginTop: space.md }}>
          <T v="meta">Acomodare</T>
          <T v="label" style={{ color: colors.ink, marginTop: 4 }}>{inTransition ? `Până pe ${longDate(addDays(plan.transitionUntil, -1))}, fără exfoliant.` : 'Perioada de acomodare s-a încheiat.'}{exf ? ` Următoarea seară cu exfoliant: ${longDate(exf)}.` : ''}</T>
          {inTransition && plan.transitionNote ? <T v="label" style={{ marginTop: 4 }}>{plan.transitionNote}</T> : null}
          <View style={{ alignSelf: 'flex-start', marginTop: space.sm }}><Button label="Mai am nevoie de o săptămână" variant="ghost" onPress={() => run(() => extendTransition(store, d, today), 'Acomodarea a fost prelungită cu o săptămână.')} /></View>
        </View>
      ) : null}
      {alt ? (
        <View style={{ marginTop: space.md }}>
          <T v="meta">{alt.theme} · o dată la {alt.intervalWeeks} săptămâni</T>
          <T v="label" style={{ color: colors.ink, marginTop: 4 }}>{next ? `Următoarea: ${DAY_LONG[alt.weekday]}, ${longDate(next)}.` : 'Alege prima dată; apoi alternează automat.'}</T>
          <Chips>{options.map((x) => <Chip key={x} small label={longDate(x)} selected={next === x} onPress={() => run(() => setAlternateAnchor(store, d, today, x), `${alt.theme} începe pe ${longDate(x)}.`)} />)}</Chips>
          {alt.skipNote ? <T v="label" style={{ fontSize: 12, marginTop: 4 }}>{alt.skipNote}</T> : null}
        </View>
      ) : null}
      {held.length ? (
        <View style={{ marginTop: space.md }}>
          <T v="meta">În așteptare</T>
          {held.map((p) => (
            <View key={p.id} style={kitStyles.row}>
              <T v="body" style={{ flex: 1 }}>{p.name}</T>
              <Pressable onPress={() => run(() => setHeld(store, d, today, p.id, false), `${p.name} e din nou în rutină, de azi.`)} accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>Reintrodu</T></Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {plan.reviewOn ? <T v="label" style={{ marginTop: space.md }}>Evaluarea rutinei: {longDate(plan.reviewOn)}.</T> : null}
      {plan.rules.length ? (
        <>
          <Pressable onPress={() => setRules((x) => !x)} accessibilityRole="button" accessibilityState={{ expanded: rules }} style={{ minHeight: 44, justifyContent: 'center' }}><T v="label" style={{ color: colors.ink }}>{rules ? 'Ascunde regulile' : 'Regulile rutinei ›'}</T></Pressable>
          {rules ? plan.rules.map((r) => <T key={r} v="label" style={{ marginBottom: 6 }}>· {r}</T>) : null}
        </>
      ) : null}
    </View>
  );
}
