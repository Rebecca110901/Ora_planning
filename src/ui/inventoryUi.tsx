/**
 * Inventar din bon: fotografiezi bonul, Milo citește produsele (denumirea uzuală, fără marcă),
 * tu alegi ce intră în inventar. Nimic nu se salvează fără confirmare; cheltuiala nu se înregistrează aici.
 */
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { miloClient } from '@/data/miloClient';
import { getAccessCode } from '@/data/secret';
import { useProfile, useStore } from '@/data/StoreProvider';
import { addPurchasesToInventory, receiptInventoryItems } from '@/domain/inventory';
import { readReceipt } from '@/domain/milo/receipt';
import { fmtQty } from '@/domain/shopping';
import { toLocalDate } from '@/domain/time';
import { pickReceiptImage } from './attachments';
import { Button, StatusNote, T } from './components';
import { BottomSheet, DateField, Field, kitStyles } from './kit';
import { colors, space } from './theme';

type Line = { name: string; quantity: number | null; unit: string | null; raw: string[]; on: boolean };

export function ReceiptInventorySheet({ onClose, onDone }: { onClose: () => void; onDone?: (n: number) => void }) {
  const store = useStore();
  const profile = useProfile();
  const today = toLocalDate(new Date(), profile.timezone);
  const [img, setImg] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);

  const photo = async (fromGallery: boolean) => {
    setNote(null);
    try {
      const f = await pickReceiptImage(fromGallery);
      if (!f) return;
      setImg(f.dataUrl);
      if (!getAccessCode()) { setNote('Milo nu e conectat (codul de acces lipsește din Setări › Milo), așa că nu pot citi bonul. Adaugă produsele manual.'); return; }
      setReading(true);
      const p = await readReceipt(store, profile, miloClient, f.dataUrl, new Date(), 'inventory');
      const food = receiptInventoryItems(p.items);
      setSkipped(p.items.filter((i) => i.food === false).length);
      setLines(food.map((x) => ({ ...x, on: true })));
      if (p.date) setDate(p.date);
      setNote(food.length ? (p.notes ? `Milo: ${p.notes}` : 'Verifică produsele; debifează ce nu vrei în inventar.') : 'Nu am găsit produse de mâncare pe bon.');
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const chosen = lines.filter((l) => l.on);
  return (
    <BottomSheet title="Inventar din bon" onClose={onClose} footer={chosen.length ? (
      <Button label={busy ? 'Adaug…' : `Adaugă ${chosen.length} în inventar`} disabled={busy} onPress={async () => {
        setBusy(true);
        try {
          await addPurchasesToInventory(store, chosen.map((l) => ({ name: l.name, quantity: l.quantity, unit: l.unit })), date);
          onDone?.(chosen.length);
          onClose();
        } catch (e) { setNote((e as Error).message); }
        setBusy(false);
      }} />
    ) : undefined}>
      {img ? <Image source={{ uri: img }} style={styles.img} resizeMode="contain" accessibilityLabel="Fotografia bonului" /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        <Button label={img ? 'Altă fotografie' : 'Fotografiază bonul'} variant={img ? 'ghost' : 'primary'} onPress={() => photo(false)} disabled={reading} />
        {!reading ? <Button label="Din galerie" variant="ghost" onPress={() => photo(true)} /> : null}
        {reading ? <><ActivityIndicator color={colors.primary} /><T v="label">Milo citește bonul…</T></> : null}
      </View>
      {!img ? <T v="label" style={{ fontSize: 12, marginTop: 6 }}>Fotografia e trimisă lui Milo doar pentru citire (~1–2 cenți) și rămâne pe telefon. Cheltuiala o înregistrezi din Shopping › Bon, dacă vrei.</T> : null}
      {note ? <StatusNote>{note}</StatusNote> : null}
      {lines.length ? (
        <>
          <Field label="Cumpărat pe"><DateField value={date} onChange={(v) => setDate(v ?? today)} label="Data bonului" defaultDate={today} emptyLabel="Azi" /></Field>
          {lines.map((l, i) => (
            <Pressable key={`${l.name}-${i}`} onPress={() => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} style={[kitStyles.row, { minHeight: 48 }]} accessibilityRole="checkbox" accessibilityState={{ checked: l.on }} accessibilityLabel={l.name}>
              <View style={[styles.check, l.on && styles.checkOn]}>{l.on ? <Check size={14} color={colors.onPrimary} strokeWidth={2.4} /> : null}</View>
              <View style={{ flex: 1 }}>
                <T v="body">{l.name}</T>
                <T v="label" style={{ fontSize: 11 }} numberOfLines={1}>{l.raw.join(' · ')}</T>
              </View>
              <T v="label">{fmtQty(l)}</T>
            </Pressable>
          ))}
          {skipped ? <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>{skipped} {skipped === 1 ? 'produs' : 'produse'} pentru casă sau îngrijire nu intră în inventarul de bucătărie.</T> : null}
          <T v="label" style={{ fontSize: 12, marginTop: space.sm }}>Ce cumperi de cel puțin două ori apare la „De obicei în casă”.</T>
        </>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  img: { width: '100%', height: 180, borderRadius: 10, backgroundColor: colors.surfaceRaised, marginBottom: space.sm },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.2, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
