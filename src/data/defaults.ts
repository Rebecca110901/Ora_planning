/**
 * Configurația inițială a unui utilizator nou. Nu conține date personale.
 */
import { migrateNoSugar } from '@/domain/habits';
import { migrateWorkdaySeries } from '@/domain/recurrence';
import { toLocalDate } from '@/domain/time';
import { ensureFinanceDefaults } from '@/domain/finance';
import { kitchenProfile } from '@/domain/kitchen';
import type { Category, Permissions, Ritual, UserProfile } from '@/domain/types';
import type { Op, Store } from './store';

/** Categoriile implicite (v2, alese de utilizatoare). Rămân editabile. */
export const DEFAULT_CATEGORIES: Pick<Category, 'name' | 'color' | 'icon'>[] = [
  { name: 'Profesional', color: 'softBlue', icon: 'briefcase' },
  { name: 'Obiective', color: 'primary', icon: 'target' },
  { name: 'Evoluție', color: 'lavender', icon: 'book-open' },
  { name: 'Acasă', color: 'sage', icon: 'home' },
  { name: 'De rezolvat', color: 'warmGold', icon: 'clipboard' },
  { name: 'Viață personală', color: 'dustyRose', icon: 'heart' },
  { name: 'Stare de bine', color: 'sea', icon: 'activity' },
  { name: 'Finanțe', color: 'moss', icon: 'wallet' },
  { name: 'Proiecte personale', color: 'clay', icon: 'folder' },
];

/** Migrare v1 → v2: redenumește categoriile implicite (păstrând legăturile activităților) și le adaugă pe cele noi. */
const CATEGORY_RENAMES_V2: Record<string, string> = {
  'Muncă': 'Profesional',
  'Carieră': 'Obiective',
  'Dezvoltare personală': 'Evoluție',
  'Casă & meniu': 'Acasă',
  'Administrativ': 'De rezolvat',
  'Viață personală': 'Viață personală',
  'Sănătate & mișcare': 'Stare de bine',
};
export const CATEGORIES_VERSION = 2;

export async function migrateCategories(store: Store) {
  const profile = store.all('profile')[0];
  if (!profile || (profile.categoriesVersion ?? 1) >= CATEGORIES_VERSION) return;
  const existing = store.all('categories');
  const ops: Op[] = [];
  const used = new Set<string>();
  for (const c of existing) {
    const target = c.source === 'system' ? CATEGORY_RENAMES_V2[c.name] : undefined;
    const def = target ? DEFAULT_CATEGORIES.find((d) => d.name === target) : undefined;
    if (def && !used.has(def.name)) {
      used.add(def.name);
      ops.push({ type: 'patch', collection: 'categories', id: c.id, changes: { ...def, order: DEFAULT_CATEGORIES.indexOf(def) } });
    }
  }
  DEFAULT_CATEGORIES.forEach((d, i) => {
    if (!used.has(d.name) && !existing.some((c) => c.name === d.name)) {
      ops.push({ type: 'put', collection: 'categories', record: { ...store.base('system'), ...d, order: i } as Category });
    }
  });
  ops.push({ type: 'patch', collection: 'profile', id: profile.id, changes: { categoriesVersion: CATEGORIES_VERSION } });
  await store.commit({ actor: 'system', kind: 'migrate.categories', description: 'Categorii actualizate', ops, idempotencyKey: 'migrate.categories.v2' });
}

/** Autonomia C (cap. 15.1). Cheile sunt tipuri de acțiuni validate de instrumentele lui Milo. */
export const DEFAULT_AUTONOMY: Permissions['autonomy'] = {
  'task.create_simple': 'auto',
  'shopping.add_item': 'auto',
  'inbox.classify': 'auto',
  'estimate.duration': 'auto',
  'task.schedule_new': 'auto_inform',
  'task.move_flexible_overdue': 'auto_inform',
  'task.postponed_repeatedly': 'confirm',
  'task.move_others': 'confirm',
  'plan.reorganize': 'confirm',
  'budget.change': 'confirm',
  'goal.change': 'confirm',
  'milestone.change': 'confirm',
  'deadline.change': 'confirm',
  'deadline.change_external': 'never',
  'event.cancel_important': 'confirm',
  'record.delete_permanent': 'confirm',
  'payment.execute': 'never',
  'data.unauthorized': 'never',
};

export const DEFAULT_RITUALS: Pick<Ritual, 'kind' | 'enabled' | 'time' | 'weekday'>[] = [
  { kind: 'morning', enabled: true, time: '07:00', weekday: null },
  { kind: 'midday', enabled: true, time: null, weekday: null }, // doar când e necesar
  { kind: 'evening', enabled: true, time: '22:00', weekday: null }, // 22:00, nu 21:30
  { kind: 'weekly', enabled: true, time: '19:00', weekday: 0 },
  { kind: 'monthly', enabled: true, time: '09:00', weekday: null }, // pe 1, despre luna trecută
  { kind: 'quarterly', enabled: true, time: '09:00', weekday: null }, // pe 1 al trimestrului, combinat cu Monthly
];

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Bucharest';
  } catch {
    return 'Europe/Bucharest';
  }
}

/** Creează profilul, permisiunile, categoriile și ritualurile implicite, dacă lipsesc. */
export async function ensureDefaults(store: Store) {
  await ensureDefaultsInner(store);
  await ensureFinanceDefaults(store);
}

async function ensureDefaultsInner(store: Store) {
  if (store.all('profile').length > 0) {
    await migrateCategories(store);
    await migrateNoSugar(store, toLocalDate(new Date(), store.all('profile')[0].timezone));
    await migrateWorkdaySeries(store, toLocalDate(new Date(), store.all('profile')[0].timezone));
    // Limita AI implicită devine 5 USD (cât creditul încărcat), dacă utilizatoarea n-a schimbat-o.
    const p = store.all('profile')[0];
    if (p.aiMonthlyBudgetUsd === 10 && !p.budgetSetByUser) {
      await store.commit({ actor: 'system', kind: 'migrate.budget', description: 'Limita AI: 5 USD', ops: [{ type: 'patch', collection: 'profile', id: p.id, changes: { aiMonthlyBudgetUsd: 5 } }], idempotencyKey: 'migrate.budget.5' });
    }
    // My kitchen: micul dejun și gustarea apar în meniu (o singură dată; le poți scoate din Profil).
    const pk = store.all('profile')[0];
    const pkMeals = pk?.kitchen?.meals ?? ['prânz', 'cină'];
    if (pk && (!pkMeals.includes('mic dejun') || !pkMeals.includes('gustare'))) {
      const order = ['mic dejun', 'prânz', 'cină', 'gustare'];
      const meals = [...order.filter((m) => m === 'mic dejun' || m === 'gustare' || pkMeals.includes(m)), ...pkMeals.filter((m) => !order.includes(m))];
      await store.commit({ actor: 'system', kind: 'migrate.kitchen', description: 'Meniu: mic dejun și gustare', ops: [{ type: 'patch', collection: 'profile', id: pk.id, changes: { kitchen: { ...kitchenProfile(pk), meals } } }], idempotencyKey: 'migrate.kitchen.meals.breakfast-snack' });
    }
    // Cookbook: micul dejun și preparatele moderne primesc categorie (rețetele importate înainte de categoriile noi).
    const MODERN_IDS = ['ora-l04',  'ora-d01',  'ora-d04',  'ora-l11',  'ora-l17',  'ora-d09',  'ora-d13',  'ora-d14'];
    const uncategorized = store.all('recipes').filter((r) => !r.deletedAt && !r.category && ((r.tags ?? []).includes('mic dejun') || (r.externalId && MODERN_IDS.includes(r.externalId))));
    if (uncategorized.length) {
      await store.commit({ actor: 'system', kind: 'migrate.recipes', description: 'Cookbook: categorii noi', ops: uncategorized.map((r) => ({ type: 'patch' as const, collection: 'recipes' as const, id: r.id, changes: { category: (r.tags ?? []).includes('mic dejun') ? 'breakfast' as const : 'modern' as const } })), idempotencyKey: 'migrate.recipes.categories.v2' });
    }
    // Skin Ritual: modul nou, adăugat după My habits în ordinea existentă.
    const prof = store.all('profile')[0];
    if (prof && !prof.moduleOrder.includes('skin')) {
      const order = [...prof.moduleOrder];
      const at = order.indexOf('habits');
      order.splice(at >= 0 ? at + 1 : order.length, 0, 'skin');
      await store.commit({ actor: 'system', kind: 'migrate.modules', description: 'Modul nou: Skin Ritual', ops: [{ type: 'patch', collection: 'profile', id: prof.id, changes: { moduleOrder: order } }], idempotencyKey: 'migrate.modules.skin' });
    }
    // Reading Room: modul nou, după Skin Ritual.
    const prof2 = store.all('profile')[0];
    if (prof2 && !prof2.moduleOrder.includes('reading')) {
      const order = [...prof2.moduleOrder];
      const at = order.indexOf('skin');
      order.splice(at >= 0 ? at + 1 : order.length, 0, 'reading');
      await store.commit({ actor: 'system', kind: 'migrate.modules', description: 'Modul nou: Reading Room', ops: [{ type: 'patch', collection: 'profile', id: prof2.id, changes: { moduleOrder: order } }], idempotencyKey: 'migrate.modules.reading' });
    }
    // Wellness: modul nou, după My habits.
    const prof3 = store.all('profile')[0];
    if (prof3 && !prof3.moduleOrder.includes('wellness')) {
      const order = [...prof3.moduleOrder];
      const at = order.indexOf('habits');
      order.splice(at >= 0 ? at + 1 : order.length, 0, 'wellness');
      await store.commit({ actor: 'system', kind: 'migrate.modules', description: 'Modul nou: Wellness', ops: [{ type: 'patch', collection: 'profile', id: prof3.id, changes: { moduleOrder: order } }], idempotencyKey: 'migrate.modules.wellness' });
    }
    // Movement: secțiune proprie, separată de Wellness. Antrenamentele vechi rămân în aceeași colecție, deci istoricul apare direct acolo.
    const prof4 = store.all('profile')[0];
    if (prof4 && !prof4.moduleOrder.includes('movement')) {
      const order = [...prof4.moduleOrder];
      const at = order.indexOf('wellness');
      order.splice(at >= 0 ? at + 1 : order.length, 0, 'movement');
      await store.commit({ actor: 'system', kind: 'migrate.modules', description: 'Modul nou: Movement', ops: [{ type: 'patch', collection: 'profile', id: prof4.id, changes: { moduleOrder: order } }] });
    }
    // Monthly/Quarterly: ora decisă — prima zi, 09:00.
    const pending = store.all('rituals').filter((r) => (r.kind === 'monthly' || r.kind === 'quarterly') && !r.time && !r.deletedAt);
    if (pending.length) {
      await store.commit({ actor: 'system', kind: 'migrate.rituals', description: 'Monthly/Quarterly la 09:00', ops: pending.map((r) => ({ type: 'patch' as const, collection: 'rituals' as const, id: r.id, changes: { time: '09:00' } })), idempotencyKey: 'migrate.rituals.periodic' });
    }
    return;
  }
  const ops: Op[] = [];
  const profile: UserProfile = {
    ...store.base('system'),
    locale: 'ro',
    timezone: deviceTimezone(),
    weekStartsOn: 1,
    dayStart: '07:00',
    dayEnd: '23:00',
    workSchedule: [],
    smartDays: true,
    palette: 'warm_olive',
    appearance: 'light',
    miloName: 'Milo',
    hiddenModules: [],
    moduleOrder: ['projects', 'goals', 'finance', 'kitchen', 'shopping', 'habits', 'wellness', 'movement', 'skin', 'reading', 'cycle', 'notes', 'inbox'],
    aiMonthlyBudgetUsd: 5,
    categoriesVersion: CATEGORIES_VERSION,
  };
  ops.push({ type: 'put', collection: 'profile', record: profile });

  const permissions: Permissions = {
    ...store.base('system'),
    autonomy: { ...DEFAULT_AUTONOMY },
    aiAccess: {
      projects: true, goals: true, finance: true, kitchen: true, shopping: true,
      habits: true, notes: true, inbox: true, skin: true, reading: true, wellness: true, movement: true,
      cycle: false, // permisiune separată, implicit refuzată
    },
    proactive: { kitchen: true, finance: true, projects: true, habits: true, wellbeing: true },
    maxUnsolicitedPerDay: 3,
    quietHours: { start: '22:30', end: '07:00' },
  };
  ops.push({ type: 'put', collection: 'permissions', record: permissions });

  DEFAULT_CATEGORIES.forEach((c, i) =>
    ops.push({ type: 'put', collection: 'categories', record: { ...store.base('system'), ...c, order: i } as Category }),
  );
  DEFAULT_RITUALS.forEach((r) =>
    ops.push({ type: 'put', collection: 'rituals', record: { ...store.base('system'), ...r } as Ritual }),
  );

  await store.commit({ actor: 'system', kind: 'setup.defaults', description: 'Configurare inițială', ops, idempotencyKey: 'setup.defaults' });
}
