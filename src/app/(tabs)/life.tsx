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
import { longDate } from '@/ui/format';
import { todayRing } from '@/domain/habits';
import { toLocalDate } from '@/domain/time';

const ICON: Record<ModuleId, React.ComponentType<{ size: number; color: string; strokeWidth: number }>> = {
  projects: FolderOpen, goals: Target, finance: Wallet, kitchen: UtensilsCrossed, shopping: ShoppingBag,
  habits: Sprout, cycle: Flower2, notes: BookOpen, inbox: Inbox,
};

/** Modulele construite au ecran propriu; celelalte încă afișează pagina „în curând”. */
const ROUTES: Partial<Record<ModuleId, '/projects' | '/goals' | '/habits'>> = { projects: '/projects', goals: '/goals', habits: '/habits' };

export default function LifeScreen() {
  const profile = useProfile();
  const projects = useCollection('projects').filter((p) => !p.deletedAt && p.status === 'active');
  const goals = useCollection('goals').filter((g) => !g.deletedAt && g.status === 'active');
  const nextDeadline = projects.map((p) => p.deadline).filter((d): d is string => !!d).sort()[0];
  const habitsAll = useCollection('habits').filter((h) => !h.deletedAt && !h.archived);
  const ring = todayRing(habitsAll, useCollection('habitLogs'), toLocalDate(new Date(), profile.timezone), profile.weekStartsOn);
  const live: Partial<Record<ModuleId, string>> = {
    habits: habitsAll.length ? `${habitsAll.length} ${habitsAll.length === 1 ? 'obicei' : 'obiceiuri'} · azi ${ring.done} din ${ring.due}` : 'Niciun obicei încă',
    projects: projects.length ? `${projects.length} ${projects.length === 1 ? 'proiect activ' : 'proiecte active'}${nextDeadline ? ` · următorul termen ${longDate(nextDeadline)}` : ''}` : 'Niciun proiect activ',
    goals: goals.length ? `${goals.length} ${goals.length === 1 ? 'obiectiv' : 'obiective'} în desfășurare` : 'Niciun obiectiv încă',
  };
  const counts: Record<ModuleId, number> = {
    projects: projects.length,
    goals: goals.length,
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
                  summary={live[m.id] ?? summary(m, counts[m.id])}
                  onPress={() => (ROUTES[m.id] ? router.push(ROUTES[m.id]!) : router.push({ pathname: '/module/[id]', params: { id: m.id } }))}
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
