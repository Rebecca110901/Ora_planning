import { router } from 'expo-router';
import { ShoppingBag } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';
import { useCollection } from '@/data/StoreProvider';
import { activeLists } from '@/domain/shopping';
import { T } from './components';
import { colors, hairline, space } from './theme';

/** Rândul din Today: lista de cumpărături la o atingere. */
export function ShoppingTodayRow() {
  const items = useCollection('shoppingItems').filter((i) => !i.deletedAt && !i.checked);
  const lists = activeLists(useCollection('shoppingLists'));
  const open = items.filter((i) => lists.some((l) => l.id === i.listId));
  if (!open.length) return null;
  return (
    <Pressable onPress={() => router.push('/shopping')} accessibilityRole="button" style={styles.todayRow} accessibilityLabel={`Cumpărături: ${open.length} produse de luat`}>
      <ShoppingBag size={16} color={colors.muted} strokeWidth={1.6} />
      <T v="label" style={{ flex: 1, color: colors.ink }}>Cumpărături · {open.length} {open.length === 1 ? 'produs' : 'produse'} de luat</T>
      <T v="label">Deschide</T>
    </Pressable>
  );
}


const styles = StyleSheet.create({
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, borderTopWidth: hairline, borderTopColor: colors.divider },
});
