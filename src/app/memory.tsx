/**
 * „What I know.” — ce știe Milo, de unde, de când; corectare, dezactivare, ștergere, adăugare.
 */
import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useCollection, useProfile, useStore } from '@/data/StoreProvider';
import { BASIS_LABELS, forget, KIND_LABELS, remember, updateMemory, type MemoryKind } from '@/domain/memory';
import type { MemoryItem } from '@/domain/types';
import { MiloAvatar } from '@/ui/brand';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, radius, space } from '@/ui/theme';

const KINDS: MemoryKind[] = ['dynamic', 'permanent', 'learned', 'temporary'];

export default function MemoryScreen() {
  const store = useStore();
  const profile = useProfile();
  const items = useCollection('memory').filter((m) => !m.supersededById);
  const { notify } = useTaskSheet();
  const [newText, setNewText] = useState('');
  const [newKind, setNewKind] = useState<MemoryKind>('permanent');
  const [error, setError] = useState<string | null>(null);
  const now = new Date();

  const run = async (fn: () => Promise<{ id: string } | undefined>, msg: string) => {
    setError(null);
    try {
      const e = await fn();
      notify(msg, e?.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Screen bottomInset={48}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/milo'))} accessibilityRole="button" accessibilityLabel="Înapoi" style={styles.back}>
        <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      <EditorialHeader title="What I know." right={<MiloAvatar size={44} mood="listening" />} />
      <T v="label" style={{ marginBottom: space.lg }}>
        Tot ce reține Milo despre tine, de unde știe și când a aflat. Poți corecta, opri sau șterge orice. Corecția ta are întotdeauna prioritate.
      </T>

      {items.length === 0 ? <StatusNote>Milo nu a reținut nimic încă. Spune-i, de exemplu: „Lucrez luni–vineri de la 8:45 la 17:20.”</StatusNote> : null}

      {KINDS.map((k) => {
        const list = items.filter((m) => m.kind === k).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        if (!list.length) return null;
        return (
          <View key={k} style={{ marginBottom: space.xl }}>
            <T v="meta" style={{ marginBottom: space.sm }}>{KIND_LABELS[k]}</T>
            {list.map((m) => (
              <MemoryRow
                key={m.id}
                m={m}
                expired={!!m.expiresAt && Date.parse(m.expiresAt) <= now.getTime()}
                tz={profile.timezone}
                onSave={(content) => run(() => updateMemory(store, m, { content }), 'Corectat.')}
                onToggle={(enabled) => run(() => updateMemory(store, m, { enabled }), enabled ? 'Milo folosește din nou această informație.' : 'Milo nu mai folosește această informație.')}
                onDelete={() => run(() => forget(store, m), 'Șters. Milo nu va mai folosi această informație.')}
              />
            ))}
          </View>
        );
      })}

      <T v="meta" style={{ marginTop: space.lg, marginBottom: space.sm }}>Adaugă ceva despre tine</T>
      <TextInput
        value={newText}
        onChangeText={setNewText}
        placeholder="Ex.: Nu vreau sarcini după ora 21:00."
        placeholderTextColor={colors.faint}
        style={[styles.input, { minHeight: 64 }]}
        multiline
        maxLength={400}
        accessibilityLabel="Informație nouă pentru Milo"
      />
      <View style={styles.chips}>
        {(['permanent', 'dynamic'] as MemoryKind[]).map((k) => (
          <Pressable key={k} onPress={() => setNewKind(k)} accessibilityRole="radio" accessibilityState={{ checked: newKind === k }} style={[styles.chip, newKind === k && styles.chipOn]}>
            <T v="label" style={{ color: newKind === k ? colors.onPrimary : colors.ink, fontSize: 13 }}>{KIND_LABELS[k]}</T>
          </Pressable>
        ))}
      </View>
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}>
        <Button
          label="Adaugă"
          disabled={!newText.trim()}
          onPress={() => run(async () => { const r = await remember(store, { content: newText, kind: newKind, provenance: 'adăugat de tine' }); setNewText(''); return { id: r.actionId }; }, 'Adăugat în memorie.')}
        />
      </View>
      {error ? <StatusNote>{error}</StatusNote> : null}
      <T v="label" style={{ fontSize: 12, marginTop: space.xl }}>
        Când ștergi ceva, Milo nu mai primește nici mesajele mai vechi din conversație, ca informația să nu fie reînvățată din ele. Datele despre ciclu nu ajung niciodată în această memorie fără acordul tău separat.
      </T>
    </Screen>
  );
}

function MemoryRow({ m, expired, tz, onSave, onToggle, onDelete }: {
  m: MemoryItem; expired: boolean; tz: string;
  onSave: (c: string) => void; onToggle: (v: boolean) => void; onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const [confirm, setConfirm] = useState(false);
  const date = new Date(m.updatedAt).toLocaleDateString('ro-RO', { timeZone: tz, day: 'numeric', month: 'long' });
  return (
    <View style={[styles.row, (!m.enabled || expired) && { opacity: 0.55 }]}>
      {editing ? (
        <TextInput value={text} onChangeText={setText} style={styles.input} multiline maxLength={400} autoFocus accessibilityLabel="Corectează informația" />
      ) : (
        <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityHint="Atinge pentru a corecta">
          <T v="body">{m.content}</T>
        </Pressable>
      )}
      <T v="label" style={{ fontSize: 12, marginTop: 4 }}>
        {BASIS_LABELS[m.basis]}{m.basis === 'inferred' && m.confidence != null ? ` · încredere ${Math.round(m.confidence * 100)}%` : ''} · {m.provenance} · {date}
        {m.expiresAt ? ` · ${expired ? 'expirat' : `până pe ${new Date(m.expiresAt).toLocaleDateString('ro-RO', { timeZone: tz, day: 'numeric', month: 'long' })}`}` : ''}
        {m.sensitive ? ' · sensibil' : ''}
      </T>
      <View style={styles.actions}>
        {editing ? (
          <>
            <Pressable onPress={() => { onSave(text); setEditing(false); }} accessibilityRole="button" style={styles.act}><T v="label" style={{ color: colors.primary, fontFamily: fonts.sansSemi }}>Salvează</T></Pressable>
            <Pressable onPress={() => { setText(m.content); setEditing(false); }} accessibilityRole="button" style={styles.act}><T v="label">Renunță</T></Pressable>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Switch value={m.enabled} onValueChange={onToggle} trackColor={{ true: colors.primary, false: colors.divider }} thumbColor={colors.surfaceRaised} {...({ activeThumbColor: colors.surfaceRaised } as object)} accessibilityLabel="Milo poate folosi această informație" />
              <T v="label" style={{ fontSize: 12 }}>{m.enabled ? 'Folosită' : 'Oprită'}</T>
            </View>
            {confirm ? (
              <Pressable onPress={onDelete} accessibilityRole="button" style={styles.act}><T v="label" style={{ color: colors.warning, fontFamily: fonts.sansSemi }}>Confirm ștergerea</T></Pressable>
            ) : (
              <Pressable onPress={() => setConfirm(true)} accessibilityRole="button" style={styles.act}><T v="label" style={{ color: colors.warning }}>Uită asta</T></Pressable>
            )}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, justifyContent: 'center' },
  row: { paddingVertical: space.md, borderBottomWidth: hairline, borderBottomColor: colors.divider },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xs },
  act: { minHeight: 40, justifyContent: 'center', paddingHorizontal: space.sm },
  input: { fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 10, backgroundColor: colors.surfaceRaised, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' },
  chip: { minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
