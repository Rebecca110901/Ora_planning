/**
 * My notes. — căutare, etichete, fixate și recente. Notițele sunt pentru păstrat:
 * nu devin sarcini și nu generează alerte.
 */
import { router } from 'expo-router';
import { Paperclip, Pin } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useCollection, useStore } from '@/data/StoreProvider';
import { createNote, noteTitle, snippet } from '@/domain/notes';
import { fold } from '@/domain/search';
import type { Note } from '@/domain/types';
import { Button, EditorialHeader, EmptyState, Screen, T } from '@/ui/components';
import { longDate } from '@/ui/format';
import { BackButton, Chip, Chips, Input, kitStyles } from '@/ui/kit';
import { colors, space } from '@/ui/theme';

export default function NotesScreen() {
  const store = useStore();
  const notes = useCollection('notes').filter((n) => !n.deletedAt);
  const projects = useCollection('projects');
  const goals = useCollection('goals');
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);

  const tags = [...new Set(notes.filter((n) => !n.archived).flatMap((n) => n.tags))].sort();
  const terms = fold(q).split(/\s+/).filter(Boolean);
  const visible = notes
    .filter((n) => n.archived === archived)
    .filter((n) => !tag || n.tags.includes(tag))
    .filter((n) => !terms.length || terms.every((t) => fold(`${n.title} ${n.body} ${n.tags.join(' ')} ${(n.checklist ?? []).map((c) => c.text).join(' ')}`).includes(t)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const pinned = visible.filter((n) => n.pinned);
  const rest = visible.filter((n) => !n.pinned);

  const add = async () => {
    const n = await createNote(store, { tags: tag ? [tag] : [] });
    router.push({ pathname: '/notes/[id]', params: { id: n.id, fresh: '1' } });
  };

  const Row = ({ n }: { n: Note }) => {
    const link = n.projectId ? projects.find((p) => p.id === n.projectId)?.title : n.goalId ? goals.find((g) => g.id === n.goalId)?.title : null;
    const sn = snippet(n.body) || (n.checklist?.length ? `${n.checklist.filter((c) => c.done).length}/${n.checklist.length} bifate` : '');
    return (
      <Pressable onPress={() => router.push({ pathname: '/notes/[id]', params: { id: n.id } })} style={kitStyles.row} accessibilityRole="button" accessibilityLabel={`${noteTitle(n)}. ${sn}`}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {n.pinned ? <Pin size={13} color={colors.muted} strokeWidth={1.6} /> : null}
            <T v="itemTitle" style={{ fontSize: 19, flex: 1 }} numberOfLines={1}>{noteTitle(n)}</T>
            {n.attachments?.length ? <Paperclip size={13} color={colors.muted} strokeWidth={1.6} /> : null}
          </View>
          {sn ? <T v="label" numberOfLines={2} style={{ marginTop: 2 }}>{sn}</T> : null}
          <T v="label" style={{ fontSize: 12, marginTop: 4 }}>
            {longDate(n.updatedAt.slice(0, 10))}{link ? ` · ${link}` : ''}{n.tags.length ? ` · ${n.tags.map((t) => '#' + t).join(' ')}` : ''}
          </T>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen bottomInset={48}>
      <BackButton />
      <EditorialHeader title="My notes." />
      <Input value={q} onChangeText={setQ} placeholder="Caută în notițe" returnKeyType="search" accessibilityLabel="Caută în notițe" />
      {tags.length ? (
        <View style={{ marginTop: space.md }}>
          <Chips>
            <Chip small label="Toate" selected={!tag} onPress={() => setTag(null)} />
            {tags.map((t) => <Chip key={t} small label={`#${t}`} selected={tag === t} onPress={() => setTag(tag === t ? null : t)} />)}
          </Chips>
        </View>
      ) : null}
      <View style={{ alignSelf: 'flex-start', marginTop: space.lg }}>
        <Button label="Notiță nouă" onPress={add} />
      </View>

      {!visible.length ? (
        <EmptyState title={notes.length ? 'Nimic aici.' : 'Nicio notiță încă.'} body="Notițele păstrează informații: idei, liste, linkuri, fotografii, înregistrări. Nu se transformă singure în sarcini." />
      ) : null}
      {pinned.length ? <T v="meta" style={{ marginTop: space.xl }}>Fixate</T> : null}
      {pinned.map((n) => <Row key={n.id} n={n} />)}
      {rest.length ? <T v="meta" style={{ marginTop: space.xl }}>{archived ? 'Arhivate' : 'Recente'}</T> : null}
      {rest.map((n) => <Row key={n.id} n={n} />)}

      <Pressable onPress={() => setArchived(!archived)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', marginTop: space.xl }}>
        <T v="meta">{archived ? 'Înapoi la notițe' : `Arată arhivate (${notes.filter((n) => n.archived).length})`}</T>
      </Pressable>
    </Screen>
  );
}
