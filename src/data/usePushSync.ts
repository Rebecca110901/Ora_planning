/**
 * Ține planul de notificări sincronizat cu datele și jurnalizează în centrul de notificări
 * ce a ajuns la scadență (inclusiv mesajele proactive), o singură dată.
 */
import { useEffect, useRef } from 'react';
import { planNotifications, type PlannedNotification } from '@/domain/notifications';
import { cycleReminderItems, settings as cycleSettings } from '@/domain/cycle';
import { budgetStatus, financeReminderItems } from '@/domain/finance';
import { habitReminderItems } from '@/domain/habits';
import { skinData, skinReminderItems } from '@/domain/skin';
import { readingData, readingReminderItems } from '@/domain/reading';
import { doseData, doseReminderItems, stockReminderItems } from '@/domain/dose';
import { healthReminderItems } from '@/domain/health';
import { hydrationReminderItems, windDownItems } from '@/domain/wellnessDaily';
import { movementData, movementReminderItems } from '@/domain/movement';
import { quietProjectIds } from '@/domain/projects';
import { storeCalendar, workWindow } from '@/domain/dayType';
import { tasksWithOccurrences } from '@/domain/recurrence';
import { addDays, toLocalDate } from '@/domain/time';
import type { NotificationRecord } from '@/domain/types';
import { registerServiceWorker, syncSchedule } from './push';
import type { Store } from './store';
import { useStore } from './StoreProvider';

export function computePlan(store: Store, now = new Date()): PlannedNotification[] {
  const profile = store.all('profile')[0];
  const permissions = store.all('permissions')[0];
  if (!profile || !permissions) return [];
  const today = toLocalDate(now, profile.timezone);
  const cal = storeCalendar(store);
  return planNotifications({
    tasks: tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), today, addDays(today, 7), cal),
    categories: store.all('categories'), rituals: store.all('rituals'), permissions, profile, now, overlapLinks: store.all('overlapLinks'),
    workOn: (d) => workWindow(profile, d, cal),
    quietProjects: quietProjectIds(store.all('projects')),
    extraReminders: [
      ...habitReminderItems(store.all('habits'), store.all('habitLogs'), store.all('routines'), [today, addDays(today, 1), addDays(today, 2)], today),
      ...cycleReminderItems(store.all('cycleRecords'), store.all('symptomLogs'), cycleSettings(store), today),
      ...doseReminderItems(doseData((k) => store.all(k)), [today, addDays(today, 1), addDays(today, 2)], now),
      ...stockReminderItems(doseData((k) => store.all(k)), today),
      ...hydrationReminderItems(store.all('wellnessSettings').filter((x) => !x.deletedAt)[0] ?? null, store.all('hydrationLogs'), [today, addDays(today, 1), addDays(today, 2)]),
      ...windDownItems(store.all('wellnessSettings').filter((x) => !x.deletedAt)[0] ?? null, [today, addDays(today, 1), addDays(today, 2)]),
      ...healthReminderItems(store.all('healthItems'), today),
      ...movementReminderItems(movementData((k) => store.all(k)), [today, addDays(today, 1), addDays(today, 2)]),
      ...readingReminderItems(readingData((k) => store.all(k)), [today, addDays(today, 1), addDays(today, 2)]),
      ...skinReminderItems(skinData((k) => store.all(k)), [today, addDays(today, 1), addDays(today, 2)]),
      ...financeReminderItems(store.all('obligations'), budgetStatus(store.all('budgets'), store.all('transactions'), store.all('obligations'), today.slice(0, 7)), store.all('financeCategories'), today, permissions.proactive.finance !== false),
    ],
  });
}

let lastPlan: PlannedNotification[] = [];

/** Înregistrează în centrul de notificări elementele din ultimul plan care au ajuns la scadență. */
async function logDelivered(store: Store, now: Date) {
  const known = new Set(store.all('notifications').map((n) => n.dedupKey));
  const due = lastPlan.filter((p) => Date.parse(p.fireAt) <= now.getTime() && Date.parse(p.fireAt) > now.getTime() - 24 * 3600000 && !known.has(p.key));
  if (!due.length) return;
  await store.commit({
    actor: 'system', kind: 'chat.notification', description: 'Notificări primite',
    ops: due.map((p) => ({
      type: 'put' as const, collection: 'notifications' as const,
      record: { ...store.base('system'), kind: p.kind === 'reminder' ? 'reminder' : p.kind, title: p.title, body: p.body, url: p.url, fireAt: p.fireAt, taskId: p.taskId ?? null, dedupKey: p.key, status: 'delivered', sensitive: p.key.startsWith('cycle:') } as NotificationRecord,
    })),
  });
}

export function usePushSync() {
  const store = useStore();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    registerServiceWorker();
    const run = async () => {
      const now = new Date();
      await logDelivered(store, now).catch(() => undefined);
      lastPlan = computePlan(store, now);
      await syncSchedule(lastPlan).catch(() => undefined);
    };
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(run, 2500);
    };
    run();
    const unsub = store.subscribe((changed) => {
      if (changed.has('notifications') && changed.size === 1) return;
      schedule();
    });
    const iv = setInterval(run, 60_000);
    return () => {
      unsub();
      clearInterval(iv);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [store]);
}

export function upcomingPlan(): PlannedNotification[] {
  return lastPlan;
}
