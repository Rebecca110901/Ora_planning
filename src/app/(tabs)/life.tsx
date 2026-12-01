/**
 * My Life — listă editorială grupată, cu rezumat din date reale (nu grid de dashboard-uri).
 */
import { router } from 'expo-router';
import { BookOpen, Flower2, FolderOpen, Inbox, ShoppingBag, Sprout, Target, UtensilsCrossed, Wallet } from 'lucide-react-native';
import { View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { GROUP_TITLES, MODULES, type ModuleInfo } from '@/domain/modules';
import type { ModuleId } from '@/domain/types';
import { EditorialHeader, ListRow, Screen, T } from '@/ui/components';
import { colors, space } from '@/ui/theme';

const ICON: Record<ModuleId, React.ComponentType<{ size: number; color: string; strokeWidth: number }>> = {
  projects: FolderOpen, goals: Target, finance: Wallet, kitchen: UtensilsCrossed, shopping: ShoppingBag,
  habits: Sprout, cycle: Flower2, notes: BookOpen, inbox: Inbox,
};

export default function LifeScreen() {
  const profile = useProfile();
  const counts: Record<ModuleId, number> = {
    projects: useCollection('projects').filter((p) => p.status === 'active').length,
    goals: useCollection('goals').filter((g) => g.status === 'active').length,
    finance: useCollection('transactions').length,
    kitchen: useCollection('recipes').length,
    shopping: useCollection('shoppingItems').filter((i) => !i.checked).length,
    habits: useCollection('habits').filter((h) => !h.archived).length,
    cycle: 0, // nu afișăm date sensibile în rezumate
    notes: useCollection('notes').filter((n) => !n.archived).length,
    inbox: useCollection('inbox').filter((i) => i.status === 'open').length,
  };
  const ordered = profile.moduleOrder
    .filter((id) => !profile.hiddenModules.includes(id))
    .map((id) => MODULES.find((m) => m.id === id)!)
    .filter(Boolean);

  return (
    <Screen>
      <EditorialHeader title="My life." />
      {(['plans', 'daily', 'me'] as const).map((g) => {
        const items = ordered.filter((m) => m.group === g);
        if (!items.length) return null;
        return (
          <View key={g} style={{ marginBottom: space.xl }}>
            <T v="meta" style={{ marginBottom: space.sm }}>{GROUP_TITLES[g]}</T>
            {items.map((m) => {
              const Icon = ICON[m.id];
              return (
                <ListRow
                  key={m.id}
                  icon={<Icon size={22} color={colors.ink} strokeWidth={1.4} />}
                  title={m.title}
                  summary={summary(m, counts[m.id])}
                  onPress={() => router.push({ pathname: '/module/[id]', params: { id: m.id } })}
                />
              );
            })}
          </View>
        );
      })}
    </Screen>
  );
}

function summary(m: ModuleInfo, count: number) {
  if (m.id === 'cycle') return 'Privat · se deschide în etapa 5';
  if (count === 0) return `Gol · se construiește în etapa ${m.stage}`;
  return `${count} înregistrări`;
}
