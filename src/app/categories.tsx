/**
 * Setări › Categorii: redenumire, culoare, ordine, ascundere, adăugare.
 */
import { router } from 'expo-router';
import { ArrowDown, ArrowUp, ChevronLeft, Eye, EyeOff } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useCollection, useStore } from '@/data/StoreProvider';
import { addCategory, CATEGORY_COLORS, moveCategory, sortedCategories, updateCategory } from '@/domain/categories';
import type { Category } from '@/domain/types';
import { Button, EditorialHeader, Screen, StatusNote, T } from '@/ui/components';
import { useTaskSheet } from '@/ui/TaskSheet';
import { categoryColor, colors, fonts, hairline, radius, space } from '@/ui/theme';

export default function CategoriesScreen() {
  const store = useStore();
  const cats = sortedCategories(useCollection('categories'));
  const { notify } = useTaskSheet();
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>('sea');
  const [error, setError] = useState<string | null>(null);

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
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} accessibilityRole="button" accessibilityLabel="Înapoi" style={styles.back}>
        <ChevronLeft size={26} color={colors.ink} strokeWidth={1.4} />
      </Pressable>
      <EditorialHeader title="Categorii." />
      <T v="label" style={{ marginBottom: space.md }}>Atinge o categorie ca s-o editezi. Categoriile ascunse nu mai apar la alegere, dar activitățile existente le păstrează.</T>

      {cats.map((c, i) => (
        <CategoryRow
          key={c.id}
          c={c}
          open={openId === c.id}
          first={i === 0}
          last={i === cats.length - 1}
          onToggle={() => setOpenId(openId === c.id ? null : c.id)}
          onRename={(name) => name.trim() !== c.name && run(() => updateCategory(store, c, { name }), 'Redenumită.')}
          onColor={(color) => run(() => updateCategory(store, c, { color }), 'Culoare schimbată.')}
          onHide={() => run(() => updateCategory(store, c, { hidden: !c.hidden }), c.hidden ? 'Categoria e din nou vizibilă.' : 'Categoria a fost ascunsă.')}
          onMove={(dir) => run(() => moveCategory(store, c, dir), 'Ordine schimbată.')}
        />
      ))}

      <T v="meta" style={{ marginTop: space.xxl, marginBottom: space.sm }}>Categorie nouă</T>
      <TextInput
        value={newName}
        onChangeText={setNewName}
        placeholder="Nume"
        placeholderTextColor={colors.faint}
        style={styles.input}
        maxLength={40}
        accessibilityLabel="Numele categoriei noi"
      />
      <ColorPicker value={newColor} onChange={setNewColor} />
      <View style={{ alignSelf: 'flex-start', marginTop: space.md }}>
        <Button label="Adaugă categoria" disabled={!newName.trim()} onPress={() => run(async () => { const e = await addCategory(store, newName, newColor); setNewName(''); return e; }, 'Categorie adăugată.')} />
      </View>
      {error ? <StatusNote>{error}</StatusNote> : null}
    </Screen>
  );
}

function CategoryRow({ c, open, first, last, onToggle, onRename, onColor, onHide, onMove }: {
  c: Category; open: boolean; first: boolean; last: boolean;
  onToggle: () => void; onRename: (n: string) => void; onColor: (c: string) => void; onHide: () => void; onMove: (d: -1 | 1) => void;
}) {
  const [name, setName] = useState(c.name);
  return (
    <View style={styles.row}>
      <View style={styles.rowHead}>
        <Pressable onPress={onToggle} style={styles.rowMain} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${c.name}${c.hidden ? ', ascunsă' : ''}`}>
          <View style={[styles.dot, { backgroundColor: categoryColor(c.color) }]} />
          <T v="itemTitle" style={[{ fontSize: 19 }, c.hidden && { color: colors.faint }]}>{c.name}</T>
          {c.hidden ? <T v="meta">ascunsă</T> : null}
        </Pressable>
        <Pressable onPress={() => onMove(-1)} disabled={first} accessibilityRole="button" accessibilityLabel={`Mută ${c.name} mai sus`} style={[styles.icon, first && { opacity: 0.25 }]}>
          <ArrowUp size={18} color={colors.ink} strokeWidth={1.5} />
        </Pressable>
        <Pressable onPress={() => onMove(1)} disabled={last} accessibilityRole="button" accessibilityLabel={`Mută ${c.name} mai jos`} style={[styles.icon, last && { opacity: 0.25 }]}>
          <ArrowDown size={18} color={colors.ink} strokeWidth={1.5} />
        </Pressable>
        <Pressable onPress={onHide} accessibilityRole="button" accessibilityLabel={c.hidden ? `Arată ${c.name}` : `Ascunde ${c.name}`} style={styles.icon}>
          {c.hidden ? <EyeOff size={18} color={colors.muted} strokeWidth={1.5} /> : <Eye size={18} color={colors.ink} strokeWidth={1.5} />}
        </Pressable>
      </View>
      {open ? (
        <View style={{ paddingBottom: space.md }}>
          <TextInput
            value={name}
            onChangeText={setName}
            onBlur={() => onRename(name)}
            onSubmitEditing={() => onRename(name)}
            style={styles.input}
            maxLength={40}
            accessibilityLabel={`Nume nou pentru ${c.name}`}
          />
          <ColorPicker value={c.color} onChange={onColor} />
        </View>
      ) : null}
    </View>
  );
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <View style={styles.colors} accessibilityRole="radiogroup">
      {CATEGORY_COLORS.map((k) => (
        <Pressable key={k} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ checked: value === k }} accessibilityLabel={`Culoare ${k}`} style={[styles.swatchWrap, value === k && { borderColor: colors.ink }]}>
          <View style={[styles.swatch, { backgroundColor: categoryColor(k) }]} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  back: { width: 44, height: 44, justifyContent: 'center' },
  row: { borderBottomWidth: hairline, borderBottomColor: colors.divider },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  icon: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  input: { fontFamily: fonts.sans, fontSize: 16, color: colors.ink, borderWidth: hairline, borderColor: colors.divider, borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: 12, backgroundColor: colors.surfaceRaised },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  swatchWrap: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 28, height: 28, borderRadius: 14 },
});
