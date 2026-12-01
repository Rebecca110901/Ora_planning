/**
 * Editorul de notițe: titlu, text cu formatare simplă (titlu, listă, îngroșat), checklist,
 * etichete, legătură cu proiect/obiectiv, fotografii, documente, înregistrări vocale; fixare, arhivare, export.
 * Salvare automată.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Check, Circle, FileText, Mic, Pin, PinOff, Square, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { newId } from '@/data/ids';
import { useCollection, useStore } from '@/data/StoreProvider';
import { addAttachment, deleteNote, normalizeTag, noteTitle, noteToMarkdown, parseBody, removeAttachment, updateNote } from '@/domain/notes';
import type { Note } from '@/domain/types';
import { AudioPlayer, openDataUrl } from '@/ui/AudioPlayer';
import { attachmentsSupported, downloadText, pickFile, recorderSupported, startRecording } from '@/ui/attachments';
import { Button, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Chip, Chips, Field, Input, kitStyles } from '@/ui/kit';
import { useTaskSheet } from '@/ui/TaskSheet';
import { colors, fonts, hairline, radius, space, type } from '@/ui/theme';

export default function NoteScreen() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const n = useCollection('notes').find((x) => x.id === id && !x.deletedAt);
  if (!n) {
    return (
      <Screen bottomInset={48}>
        <BackButton fallback="/notes" />
        <EmptyState title="Notița nu mai există." />
      </Screen>
    );
  }
  return <Editor key={n.id} n={n} fresh={fresh === '1'} />;
}

function Editor({ n, fresh }: { n: Note; fresh: boolean }) {
  const store = useStore();
  const { notify } = useTaskSheet();
  const projects = useCollection('projects').filter((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused' || p.id === n.projectId));
  const goals = useCollection('goals').filter((g) => !g.deletedAt && (g.status === 'active' || g.id === n.goalId));
  const [title, setTitle] = useState(n.title);
  const [body, setBody] = useState(n.body);
  const [editing, setEditing] = useState(fresh || !n.body.trim());
  const [tagText, setTagText] = useState('');
  const [newItem, setNewItem] = useState('');
  const [rec, setRec] = useState<{ stop: () => Promise<unknown>; cancel: () => void } | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const sel = useRef({ start: 0, end: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ title, body });
  latest.current = { title, body };

  const cur = () => store.get('notes', n.id)!;
  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const c = store.get('notes', n.id);
    if (!c || c.deletedAt) return;
    const { title: t, body: b } = latest.current;
    if (t !== c.title || b !== c.body) await updateNote(store, c, { title: t, body: b }).catch((e) => notify((e as Error).message));
  };
  const schedule = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1200);
  };

  // La ieșire: salvează; o notiță nouă rămasă goală nu se păstrează.
  useEffect(() => () => {
    const c = store.get('notes', n.id);
    if (!c || c.deletedAt) return;
    const { title: t, body: b } = latest.current;
    const empty = !t.trim() && !b.trim() && !(c.checklist?.length) && !(c.attachments?.length) && !c.tags.length && Date.now() - Date.parse(c.createdAt) > 1500;
    if (empty) store.commit({ actor: 'user', kind: 'note.discard', description: 'Notiță goală renunțată', ops: [{ type: 'delete', collection: 'notes', id: c.id, hard: true }] }).catch(() => undefined);
    else if (t !== c.title || b !== c.body) updateNote(store, c, { title: t, body: b }).catch(() => undefined);
  }, [store, n.id]);

  const run = async (fn: () => Promise<unknown>, msg?: string) => {
    try {
      await flush();
      const r = await fn();
      if (msg) notify(msg, r && typeof r === 'object' && 'changes' in r ? (r as unknown as { id: string }).id : undefined);
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const wrap = (prefix: string, suffix = '') => {
    const { start, end } = sel.current;
    const s = Math.min(start, body.length), e = Math.min(end, body.length);
    let next: string;
    if (suffix) next = body.slice(0, s) + prefix + (body.slice(s, e) || 'text') + suffix + body.slice(e);
    else {
      const lineStart = body.lastIndexOf('\n', s - 1) + 1;
      next = body.slice(0, lineStart) + prefix + body.slice(lineStart);
    }
    setBody(next);
    schedule();
  };

  const addTag = () => {
    const t = normalizeTag(tagText);
    if (!t) return;
    run(() => updateNote(store, cur(), { tags: [...cur().tags, t] }));
    setTagText('');
  };

  const attach = async (accept: string) => {
    try {
      const f = await pickFile(accept);
      if (f) await run(() => addAttachment(store, cur(), f), 'Atașat.');
    } catch (e) {
      notify((e as Error).message);
    }
  };

  const toggleRec = async () => {
    if (rec) {
      const f = (await rec.stop()) as Parameters<typeof addAttachment>[2] | null;
      setRec(null);
      if (f) await run(() => addAttachment(store, cur(), f), 'Înregistrare salvată.');
      return;
    }
    try {
      setRec(await startRecording());
    } catch (e) {
      notify((e as Error).message.includes('Permission') || (e as Error).name === 'NotAllowedError' ? 'Ora nu are acces la microfon. Îl poți permite din setările iPhone-ului.' : (e as Error).message);
    }
  };

  const project = projects.find((p) => p.id === n.projectId);
  const goal = goals.find((g) => g.id === n.goalId);

  return (
    <Screen bottomInset={64}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <BackButton fallback="/notes" />
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => run(() => updateNote(store, cur(), { pinned: !n.pinned }), n.pinned ? 'Desprinsă.' : 'Fixată sus.')} accessibilityRole="button" accessibilityLabel={n.pinned ? 'Desprinde' : 'Fixează sus'} style={kitStyles.iconBtn}>
          {n.pinned ? <PinOff size={20} color={colors.ink} strokeWidth={1.5} /> : <Pin size={20} color={colors.ink} strokeWidth={1.5} />}
        </Pressable>
      </View>

      <TextInput
        value={title}
        onChangeText={(t) => { setTitle(t); schedule(); }}
        onBlur={flush}
        placeholder="Titlu"
        placeholderTextColor={colors.faint}
        maxLength={160}
        accessibilityLabel="Titlul notiței"
        style={[type.title, styles.titleInput]}
      />
      <T v="label" style={{ fontSize: 12, marginBottom: space.md }}>Modificată {longDate(n.updatedAt.slice(0, 10))}{n.tags.length ? ` · ${n.tags.map((t) => '#' + t).join(' ')}` : ''}</T>

      {editing ? (
        <>
          <View style={styles.toolbar} accessibilityRole="toolbar">
            <ToolBtn label="Titlu de secțiune" text="H" onPress={() => wrap('# ')} />
            <ToolBtn label="Element de listă" text="•" onPress={() => wrap('- ')} />
            <ToolBtn label="Îngroșat" text="B" bold onPress={() => wrap('**', '**')} />
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => { flush(); setEditing(false); }} accessibilityRole="button" style={styles.doneBtn}>
              <T v="label" style={{ color: colors.ink, fontFamily: fonts.sansSemi }}>Gata</T>
            </Pressable>
          </View>
          <TextInput
            value={body}
            onChangeText={(b) => { setBody(b); schedule(); }}
            onSelectionChange={(e) => { sel.current = e.nativeEvent.selection; }}
            onBlur={flush}
            multiline
            autoFocus={fresh}
            placeholder="Scrie… (# titlu, - listă, **îngroșat**)"
            placeholderTextColor={colors.faint}
            accessibilityLabel="Textul notiței"
            style={[type.body, styles.bodyInput]}
          />
        </>
      ) : (
        <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityHint="Editează textul" style={{ minHeight: 60 }}>
          {parseBody(body).map((b, i) => (
            <View key={i} style={b.kind === 'li' ? styles.li : undefined}>
              {b.kind === 'li' ? <T v="body" style={{ width: 16 }}>•</T> : null}
              <T v={b.kind === 'h' ? 'heading' : 'body'} style={[{ flex: 1 }, b.kind === 'h' && { fontSize: 22, marginTop: space.sm }]}>
                {b.spans.map((s, k) => <T key={k} v={b.kind === 'h' ? 'heading' : 'body'} style={[b.kind === 'h' && { fontSize: 22 }, s.bold && { fontFamily: b.kind === 'h' ? fonts.serifSemiItalic : fonts.sansSemi }]}>{s.text}</T>)}
              </T>
            </View>
          ))}
          {!body.trim() ? <T v="label">Atinge ca să scrii.</T> : null}
        </Pressable>
      )}

      <Field label="Checklist">
        {(n.checklist ?? []).map((c) => (
          <View key={c.id} style={kitStyles.row}>
            <Pressable onPress={() => run(() => updateNote(store, cur(), { checklist: cur().checklist!.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) }))} accessibilityRole="checkbox" accessibilityState={{ checked: c.done }} accessibilityLabel={c.text} style={kitStyles.iconBtn}>
              {c.done ? <View style={styles.checked}><Check size={13} color={colors.onPrimary} strokeWidth={2.4} /></View> : <Circle size={20} color={colors.faint} strokeWidth={1.5} />}
            </Pressable>
            <T v="body" style={[{ flex: 1 }, c.done && { color: colors.muted, textDecorationLine: 'line-through' }]}>{c.text}</T>
            <Pressable onPress={() => run(() => updateNote(store, cur(), { checklist: cur().checklist!.filter((x) => x.id !== c.id) }))} accessibilityRole="button" accessibilityLabel={`Șterge ${c.text}`} style={kitStyles.iconBtn}>
              <Trash2 size={15} color={colors.muted} strokeWidth={1.5} />
            </Pressable>
          </View>
        ))}
        <Input
          value={newItem}
          onChangeText={setNewItem}
          placeholder="+ Element nou"
          returnKeyType="done"
          blurOnSubmit={false}
          onSubmitEditing={() => { if (newItem.trim()) { run(() => updateNote(store, cur(), { checklist: [...(cur().checklist ?? []), { id: newId(), text: newItem.trim(), done: false }] })); setNewItem(''); } }}
          accessibilityLabel="Element nou în checklist"
        />
      </Field>

      <Field label="Atașamente" hint={attachmentsSupported ? 'Rămân pe telefon. Fotografiile se micșorează automat.' : 'Atașamentele vin cu aplicația nativă.'}>
        {(n.attachments ?? []).map((a) => (
          <View key={a.id} style={styles.attachment}>
            {a.kind === 'image' ? <Image source={{ uri: a.dataUrl }} style={styles.image} resizeMode="cover" accessibilityLabel={a.name} /> : null}
            {a.kind === 'audio' ? <AudioPlayer src={a.dataUrl} name={a.name} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              {a.kind === 'file' ? <FileText size={16} color={colors.muted} strokeWidth={1.5} /> : null}
              <Pressable style={{ flex: 1 }} onPress={() => openDataUrl(a.dataUrl, a.name)} accessibilityRole="button" accessibilityHint="Deschide sau descarcă">
                <T v="label" numberOfLines={1}>{a.name} · {Math.max(1, Math.round(a.size / 1024))} KB</T>
              </Pressable>
              <Pressable onPress={() => run(() => removeAttachment(store, cur(), a.id), 'Atașament șters.')} accessibilityRole="button" accessibilityLabel={`Șterge ${a.name}`} style={kitStyles.iconBtn}>
                <Trash2 size={15} color={colors.muted} strokeWidth={1.5} />
              </Pressable>
            </View>
          </View>
        ))}
        {attachmentsSupported ? (
          <Chips>
            <Chip small label="Fotografie" selected={false} onPress={() => attach('image/*')} />
            <Chip small label="Document" selected={false} onPress={() => attach('.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.ppt,.pptx,application/pdf')} />
            {recorderSupported() ? (
              <Pressable onPress={toggleRec} accessibilityRole="button" accessibilityLabel={rec ? 'Oprește înregistrarea' : 'Înregistrare vocală'} style={[styles.recBtn, rec && { backgroundColor: colors.warning, borderColor: colors.warning }]}>
                {rec ? <Square size={14} color={colors.onPrimary} strokeWidth={2} /> : <Mic size={15} color={colors.ink} strokeWidth={1.6} />}
                <T v="label" style={{ color: rec ? colors.onPrimary : colors.ink, fontSize: 13 }}>{rec ? 'Oprește' : 'Voce'}</T>
              </Pressable>
            ) : null}
          </Chips>
        ) : null}
      </Field>

      <Field label="Etichete">
        <Chips>
          {n.tags.map((t) => <Chip key={t} small label={`#${t} ✕`} selected onPress={() => run(() => updateNote(store, cur(), { tags: cur().tags.filter((x) => x !== t) }))} />)}
        </Chips>
        <View style={{ height: space.sm }} />
        <Input value={tagText} onChangeText={setTagText} placeholder="Etichetă nouă" onSubmitEditing={addTag} returnKeyType="done" autoCapitalize="none" accessibilityLabel="Etichetă nouă" />
      </Field>

      <Field label="Legată de">
        <Pressable onPress={() => setShowLinks(!showLinks)} accessibilityRole="button" accessibilityState={{ expanded: showLinks }} style={{ minHeight: 40, justifyContent: 'center' }}>
          <T v="body">{project ? `Proiect: ${project.title}` : goal ? `Obiectiv: ${goal.title}` : 'Nimic — notiță independentă'}</T>
          <T v="label" style={{ fontSize: 12 }}>Atinge ca să schimbi</T>
        </Pressable>
        {showLinks ? (
          <Chips>
            <Chip small label="Independentă" selected={!n.projectId && !n.goalId} onPress={() => run(() => updateNote(store, cur(), { projectId: null, goalId: null }))} />
            {projects.map((p) => <Chip key={p.id} small label={p.title} selected={n.projectId === p.id} onPress={() => run(() => updateNote(store, cur(), { projectId: p.id, goalId: null }))} />)}
            {goals.map((g) => <Chip key={g.id} small label={`◎ ${g.title}`} selected={n.goalId === g.id} onPress={() => run(() => updateNote(store, cur(), { goalId: g.id, projectId: null }))} />)}
          </Chips>
        ) : null}
      </Field>

      <View style={kitStyles.actions}>
        <Button label="Exportă (.md)" variant="ghost" onPress={async () => { await flush(); const md = noteToMarkdown(cur(), { project: project?.title, goal: goal?.title }); if (!downloadText(`${noteTitle(cur()).replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40) || 'notita'}.md`, md)) notify('Exportul vine cu aplicația nativă.'); }} />
        <Button label={n.archived ? 'Scoate din arhivă' : 'Arhivează'} variant="ghost" onPress={() => run(() => updateNote(store, cur(), { archived: !n.archived }), n.archived ? 'Înapoi în notițe.' : 'Arhivată.')} />
        {confirmDel
          ? <Button label="Confirm ștergerea" variant="danger" onPress={async () => { await run(() => deleteNote(store, cur()), 'Notiță ștearsă.'); router.replace('/notes'); }} />
          : <Button label="Șterge" variant="danger" onPress={() => setConfirmDel(true)} />}
      </View>
    </Screen>
  );
}

function ToolBtn({ label, text, onPress, bold }: { label: string; text: string; onPress: () => void; bold?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.tool}>
      <T v="body" style={{ fontFamily: bold ? fonts.sansSemi : fonts.serifItalic, fontSize: 18 }}>{text}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  titleInput: { paddingVertical: space.xs, marginBottom: 2 },
  bodyInput: { minHeight: 180, textAlignVertical: 'top', borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.md, backgroundColor: colors.surfaceRaised },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginBottom: space.sm },
  tool: { width: 44, height: 40, borderRadius: radius.sm, borderWidth: hairline, borderColor: colors.divider, alignItems: 'center', justifyContent: 'center' },
  doneBtn: { minHeight: 40, paddingHorizontal: space.md, justifyContent: 'center' },
  li: { flexDirection: 'row', paddingLeft: space.xs },
  checked: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  attachment: { borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.md, padding: space.sm, marginBottom: space.sm, gap: space.sm },
  image: { width: '100%', height: 220, borderRadius: radius.sm, backgroundColor: '#EFEBDF' },
  recBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: space.sm, borderRadius: radius.pill, borderWidth: hairline, borderColor: colors.divider },
});
