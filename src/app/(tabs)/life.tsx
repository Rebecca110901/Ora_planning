/**
 * My Life — listă editorială grupată, cu rezumat din date reale (nu grid de dashboard-uri).
 */
import { router } from 'expo-router';
import { Activity, BookMarked, BookOpen, Dumbbell, Flower2, Sparkles, FolderOpen, Inbox, Search, ShoppingBag, Sprout, Target, UtensilsCrossed, Wallet } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { useCollection, useProfile } from '@/data/StoreProvider';
import { LIFE_MENU, MODULES } from '@/domain/modules';
import type { ModuleId } from '@/domain/types';
import { EditorialHeader, ListRow, Screen, T } from '@/ui/components';
import { colors, space } from '@/ui/theme';
import { longDate } from '@/ui/format';
import { todayRing } from '@/domain/habits';
import { toLocalDate } from '@/domain/time';
import { dayProgress } from '@/domain/skin';
import { useSkinData } from '@/ui/skinUi';
import { movementLine, useMovementData } from '@/ui/wellnessUi';

const ICON: Record<ModuleId, React.ComponentType<{ size: number; color: string; strokeWidth: number }>> = {
  projects: FolderOpen, goals: Target, finance: Wallet, kitchen: UtensilsCrossed, shopping: ShoppingBag,
  habits: Sprout, wellness: Activity, movement: Dumbbell, skin: Sparkles, reading: BookMarked, cycle: Flower2, notes: BookOpen, inbox: Inbox,
};

/** Modulele construite au ecran propriu; celelalte încă afișează pagina „în curând”. */
const ROUTES: Partial<Record<ModuleId, '/projects' | '/goals' | '/habits' | '/notes' | '/inbox' | '/finance' | '/shopping' | '/kitchen' | '/cycle' | '/skin' | '/reading' | '/wellness' | '/movement'>> = { skin: '/skin', reading: '/reading', wellness: '/wellness', movement: '/movement', projects: '/projects', goals: '/goals', habits: '/habits', notes: '/notes', inbox: '/inbox', finance: '/finance', shopping: '/shopping', kitchen: '/kitchen', cycle: '/cycle' };

export default function LifeScreen() {
  const profile = useProfile();
  const projects = useCollection('projects').filter((p) => !p.deletedAt && p.status === 'active');
  const nextDeadline = projects.map((p) => p.deadline).filter((d): d is string => !!d).sort()[0];
  const habitsAll = useCollection('habits').filter((h) => !h.deletedAt && !h.archived);
  const ring = todayRing(habitsAll, useCollection('habitLogs'), toLocalDate(new Date(), profile.timezone), profile.weekStartsOn);
  const notesN = useCollection('notes').filter((n) => !n.deletedAt && !n.archived).length;
  const shopN = useCollection('shoppingItems').filter((i) => !i.deletedAt && !i.checked).length;
  const recipesN = useCollection('recipes').filter((r) => !r.deletedAt).length;
  const todayMeals = useCollection('mealPlans').filter((m) => !m.deletedAt && m.date === toLocalDate(new Date(), profile.timezone));
  const skin = useSkinData();
  const skinToday = skin.schedules.length ? dayProgress(skin, toLocalDate(new Date(), profile.timezone)) : null;
  const books = useCollection('books').filter((b) => !b.deletedAt);
  const nowReading = books.filter((b) => b.status === 'reading');
  const moveLine = movementLine(useMovementData(), toLocalDate(new Date(), profile.timezone));
  const live: Partial<Record<ModuleId, string>> = {
    wellness: 'Suplimente, hidratare, somn și recuperare',
    movement: moveLine,
    reading: nowReading.length ? `Citești ${nowReading.map((b) => `„${b.title}”`).slice(0, 2).join(', ')}` : books.length ? `${books.length} ${books.length === 1 ? 'carte' : 'cărți'} în bibliotecă` : 'Lecturi, idei și challenge-ul anual',
    skin: skinToday ? `${skinToday.resolved.theme} · ${skinToday.completeSlots} din 2 rutine azi` : 'Rutina ta de dimineață și de seară',
    kitchen: todayMeals.length ? `Azi: ${todayMeals.map((m) => m.title).join(', ')}` : recipesN ? `${recipesN} ${recipesN === 1 ? 'rețetă' : 'rețete'} · nimic planificat azi` : 'Adaugă primele rețete',
    shopping: shopN ? `${shopN} ${shopN === 1 ? 'produs' : 'produse'} de cumpărat` : 'Lista e goală',
    notes: notesN ? `${notesN} ${notesN === 1 ? 'notiță' : 'notițe'}` : 'Nicio notiță încă',
    cycle: 'Privat — doar pe acest telefon',
    habits: habitsAll.length ? `${habitsAll.length} ${habitsAll.length === 1 ? 'obicei' : 'obiceiuri'} · azi ${ring.done} din ${ring.due}` : 'Niciun obicei încă',
    projects: projects.length ? `${projects.length} ${projects.length === 1 ? 'proiect activ' : 'proiecte active'}${nextDeadline ? ` · următorul termen ${longDate(nextDeadline)}` : ''}` : 'Niciun proiect activ',
  };
  return (
    <Screen>
      <EditorialHeader
        title="My life."
        compact
        right={
          <Pressable onPress={() => router.push('/search')} accessibilityRole="button" accessibilityLabel="Caută în toată aplicația" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Search size={22} color={colors.ink} strokeWidth={1.4} />
          </Pressable>
        }
      />
      {LIFE_MENU.map((g) => {
        const items = g.items.filter((id) => !profile.hiddenModules.includes(id)).map((id) => MODULES.find((m) => m.id === id)!);
        if (!items.length) return null;
        return (
          <View key={g.title} style={{ marginBottom: space.lg }}>
            <T v="meta" style={{ marginBottom: space.xs }} accessibilityRole="header">{g.title}</T>
            {items.map((m) => {
              const Icon = ICON[m.id];
              return <ListRow compact key={m.id} icon={<Icon size={22} color={colors.ink} strokeWidth={1.4} />} title={m.title} summary={live[m.id]} onPress={() => router.push(ROUTES[m.id]!)} />;
            })}
          </View>
        );
      })}
    </Screen>
  );
}
