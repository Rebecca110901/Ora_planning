/**
 * Setări — etapa 0: profil de bază, date demo (separate), jurnal acțiuni cu undo, resetare.
 */
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useProfile, useStore, useStoreSelect } from '@/data/StoreProvider';
import { loadDemoData } from '@/data/demo';
import { ensureDefaults } from '@/data/defaults';
import { backupNow, backupState, clearCloudBackup, lastBackupAt, onBackupState, restoreLatest, type BackupState } from '@/data/backup';
import { Button, Divider, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { colors, space } from '@/ui/theme';

export default function SettingsScreen() {
  const store = useStore();
  const profile = useProfile();
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const hasDemo = useStoreSelect((s) => s.hasDemoData());
  const history = useStoreSelect((s) => s.history(60).filter((a) => !a.kind.startsWith('chat.')).slice(0, 15));

  const setBudget = (v: number) => {
    const value = Math.max(1, Math.min(50, v));
    run(() => store.commit({ actor: 'user', kind: 'profile.budget', description: `Limita Milo: ${value} USD`, ops: [{ type: 'patch', collection: 'profile', id: profile.id, changes: { aiMonthlyBudgetUsd: value, budgetSetByUser: true } }] }), `Limita lunară pentru Milo: ${value} USD.`);
  };

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg(ok);
    } catch (e) {
      setMsg(`Nu s-a putut: ${(e as Error).message}`);
    }
  };

  return (
    <Screen bottomInset={48}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Închide" style={{ alignSelf: 'flex-end', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <X size={24} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      <EditorialHeader title="Setări." />

      <T v="meta" style={{ marginBottom: space.sm }}>Profil</T>
      <Row label="Fus orar" value={profile.timezone} />
      <Row label="Intervalul zilei" value={`${profile.dayStart} – ${profile.dayEnd}`} />
      <Row label="Săptămâna începe" value={profile.weekStartsOn === 1 ? 'Luni' : 'Duminică'} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: space.md }}>
        <View style={{ flex: 1 }}>
          <T v="body">Limită lunară Milo</T>
          <T v="label" style={{ fontSize: 12 }}>Când e atinsă, Milo se oprește până luna viitoare.</T>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Scade limita" onPress={() => setBudget(profile.aiMonthlyBudgetUsd - 1)} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}><T v="heading">−</T></Pressable>
        <T v="body" style={{ minWidth: 56, textAlign: 'center' }}>{profile.aiMonthlyBudgetUsd} USD</T>
        <Pressable accessibilityRole="button" accessibilityLabel="Crește limita" onPress={() => setBudget(profile.aiMonthlyBudgetUsd + 1)} style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}><T v="heading">+</T></Pressable>
      </View>
      <Row label="Stocare" value={Platform.OS === 'web' ? 'Pe telefon + backup în cloud' : 'Pe dispozitiv + backup în cloud'} />

      <Pressable onPress={() => router.push('/memory')} accessibilityRole="button" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, minHeight: 48 }}>
        <T v="body">Ce știe Milo despre mine</T>
        <T v="label">Vezi ›</T>
      </Pressable>
      <Pressable onPress={() => router.push('/schedule')} accessibilityRole="button" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, minHeight: 48 }}>
        <T v="body">Program de lucru și zile libere</T>
        <T v="label">Editează ›</T>
      </Pressable>
      <Pressable onPress={() => router.push('/categories')} accessibilityRole="button" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, minHeight: 48 }}>
        <T v="body">Categorii</T>
        <T v="label">Editează ›</T>
      </Pressable>

      <BackupSection onMsg={setMsg} />

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Date demo</T>
      <T v="label">Date sintetice ca să vezi cum arată aplicația. Sunt marcate separat și se șterg fără să atingă datele tale.</T>
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md, flexWrap: 'wrap' }}>
        <Button label="Încarcă date demo" disabled={hasDemo} onPress={() => run(() => loadDemoData(store), 'Datele demo au fost încărcate.')} />
        <Button label="Șterge datele demo" variant="ghost" disabled={!hasDemo} onPress={() => run(() => store.removeDemoData(), 'Datele demo au fost șterse.')} />
      </View>

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Istoric acțiuni</T>
      {history.length === 0 ? <T v="label">Nicio acțiune încă.</T> : null}
      {history.map((a) => (
        <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: space.md }}>
          <View style={{ flex: 1 }}>
            <T v="body" style={a.undoneBy ? { color: colors.muted, textDecorationLine: 'line-through' } : undefined}>{a.description}</T>
            <T v="label" style={{ fontSize: 12 }}>{actorLabel(a.actor)} · {new Date(a.at).toLocaleString('ro-RO', { timeZone: profile.timezone })}</T>
          </View>
          {!a.undoneBy && a.kind !== 'undo' && a.kind !== 'setup.defaults' ? (
            <Button label="Anulează" variant="ghost" onPress={() => run(() => store.undo(a.id), 'Acțiunea a fost anulată.')} />
          ) : null}
        </View>
      ))}

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Resetare</T>
      {confirmReset ? (
        <>
          <T v="label" style={{ color: colors.warning }}>Toate datele vor fi șterse definitiv — de pe telefon și backup-ul din cloud.</T>
          <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md }}>
            <Button label="Da, șterge tot" variant="danger" onPress={() => run(async () => { await clearCloudBackup().catch(() => undefined); await store.resetAll(); await ensureDefaults(store); setConfirmReset(false); }, 'Aplicația a fost resetată.')} />
            <Button label="Renunță" variant="ghost" onPress={() => setConfirmReset(false)} />
          </View>
        </>
      ) : (
        <Button label="Șterge toate datele" variant="danger" onPress={() => setConfirmReset(true)} />
      )}

      {msg ? <StatusNote>{msg}</StatusNote> : null}
      <Divider style={{ marginTop: space.xxl }} />
      <T v="label" style={{ marginTop: space.md }}>Ora Planning · etapa 0 (fundament)</T>
    </Screen>
  );
}

function BackupSection({ onMsg }: { onMsg: (m: string) => void }) {
  const store = useStore();
  const profile = useProfile();
  const [st, setSt] = useState<BackupState>(backupState());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => onBackupState(setSt), []);
  const last = lastBackupAt();
  const when = (iso: string) => new Date(iso).toLocaleString('ro-RO', { timeZone: profile.timezone, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const line =
    st.kind === 'saving' ? 'Se salvează…'
    : st.kind === 'no_code' ? 'Conectează-l pe Milo (codul de acces) ca să pornească backup-ul.'
    : st.kind === 'error' ? (st.notConfigured ? 'Backup-ul nu e configurat încă în Supabase.' : st.message)
    : st.kind === 'restored' ? `Datele au fost restaurate din backup-ul din ${when(st.at)}.`
    : last ? `Ultimul backup: ${when(last)}` : 'Încă niciun backup.';
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); onMsg(ok); } catch (e) { onMsg(`Nu s-a putut: ${(e as Error).message}`); } finally { setBusy(false); setConfirm(false); }
  };
  return (
    <>
      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Backup în cloud</T>
      <T v="label">Datele se salvează automat și în Supabase-ul tău, după fiecare modificare. Dacă ștergi aplicația de pe ecran sau schimbi telefonul, se restaurează singure după ce introduci codul de acces. Datele despre ciclu rămân doar pe telefon.</T>
      <T v="body" style={{ marginTop: space.sm, color: st.kind === 'error' ? colors.warning : colors.ink }}>{line}</T>
      {confirm ? (
        <>
          <T v="label" style={{ color: colors.warning, marginTop: space.sm }}>Datele de pe telefon vor fi înlocuite cu cele din backup.</T>
          <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md, flexWrap: 'wrap' }}>
            <Button label="Da, restaurează" disabled={busy} onPress={() => act(async () => { await restoreLatest(store); await ensureDefaults(store); }, 'Datele au fost restaurate.')} />
            <Button label="Renunță" variant="ghost" onPress={() => setConfirm(false)} />
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md, flexWrap: 'wrap' }}>
          <Button label="Fă backup acum" disabled={busy || st.kind === 'saving'} onPress={() => act(() => backupNow(), 'Backup verificat.')} />
          <Button label="Restaurează" variant="ghost" disabled={busy} onPress={() => setConfirm(true)} />
        </View>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: space.md }}>
      <T v="body">{label}</T>
      <T v="label" style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
    </View>
  );
}

function actorLabel(a: string) {
  return a === 'milo' ? 'Milo' : a === 'system' ? 'Sistem' : 'Tu';
}
