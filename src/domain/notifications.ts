/**
 * Planul de notificări (spec cap. 17) — calculat determinist din date, recalculat la orice schimbare:
 *  - sarcini obișnuite: o notificare la ora stabilită;
 *  - evenimente: cu 15 minute înainte;
 *  - activități importante (prioritate): înainte, la început și follow-up dacă nu au status;
 *  - ritualuri: Morning 07:00, Evening 22:00, Weekly Reset duminică 19:00; Midday doar la conflicte;
 *  - finalizat/anulat/mutat → dispare din plan (planul netrimis e înlocuit integral pe server);
 *  - ore de liniște respectate; inițiativa proactivă limitată pe zi.
 */
import { periodicRitualFor } from './reports';
import { unresolvedConflicts } from './parallel';
import { addDays, formatDuration, localToInstant, toLocalDate, toLocalTime, weekday } from './time';
import { dayIndicators, tasksForDay } from './today';
import type { Category, Instant, LocalDate, LocalTime, OverlapLink, Permissions, Ritual, Task, UserProfile } from './types';

export interface PlannedNotification {
  key: string;
  fireAt: Instant;
  title: string;
  body: string;
  url: string;
  kind: 'reminder' | 'ritual' | 'proactive';
  taskId?: string;
}

const INACTIVE: Task['status'][] = ['done', 'cancelled', 'skipped'];

export function inQuietHours(time: LocalTime, quiet: { start: LocalTime; end: LocalTime }): boolean {
  if (quiet.start === quiet.end) return false;
  return quiet.start < quiet.end ? time >= quiet.start && time < quiet.end : time >= quiet.start || time < quiet.end;
}

function miloDraft(text: string) {
  return `/milo?draft=${encodeURIComponent(text)}`;
}

export function planNotifications(opts: {
  tasks: Task[]; // reale + apariții recurente pentru intervalul [azi, azi+days)
  categories: Category[];
  rituals: Ritual[];
  permissions: Permissions;
  profile: UserProfile;
  now: Date;
  days?: number;
  /** Remindere suplimentare (obiceiuri, rutine, facturi), deja filtrate (nu includ ce e realizat/plătit/pe pauză). */
  /** relațiile Parallel Activities: suprapunerile confirmate nu declanșează Midday check-in */
  overlapLinks?: OverlapLink[];
  /** programul de lucru dintr-o zi (dayType.ts) */
  workOn?: (d: LocalDate) => { start: string; end: string } | null;
  /** proiecte în pauză sau încheiate: sarcinile lor nu trimit notificări */
  quietProjects?: Set<string>;
  extraReminders?: { key: string; date: LocalDate; time: LocalTime; fireAt?: string; title: string; body: string; url: string; ignoreQuiet?: boolean }[];
}): PlannedNotification[] {
  const { tasks, categories, rituals, permissions, profile, now } = opts;
  const tz = profile.timezone;
  const days = opts.days ?? 7;
  const today = toLocalDate(now, tz);
  const out: PlannedNotification[] = [];
  const quiet = permissions.quietHours;
  const push = (n: PlannedNotification, respectQuiet = true) => {
    if (Date.parse(n.fireAt) <= now.getTime()) return;
    if (respectQuiet && inQuietHours(toLocalTime(n.fireAt, tz), quiet)) return;
    out.push(n);
  };
  const quietTask = (t: Task) => !!t.projectId && !!opts.quietProjects?.has(t.projectId);
  const cat = (id?: string) => categories.find((c) => c.id === id)?.name;

  /* ----- Activități ----- */
  for (const t of tasks) {
    if (t.deletedAt || INACTIVE.includes(t.status) || !t.start || !t.end) continue;
    if (quietTask(t)) continue;
    if (t.workoutKey || t.wellnessKey || t.movementSessionId) continue; // memento-ul vine din Wellness (fără dubluri)
    const s = Date.parse(t.start);
    const e = Date.parse(t.end);
    const when = `${toLocalTime(t.start, tz)}–${toLocalTime(t.end, tz)}`;
    const meta = [when, cat(t.categoryId)].filter(Boolean).join(' · ');
    const url = `/?task=${encodeURIComponent(t.id)}`;
    const base = `task:${t.id}`;
    const at = (ms: number) => new Date(ms).toISOString();
    if (t.reminderMinutesBefore != null) {
      push({ key: `${base}:custom:${at(s - t.reminderMinutesBefore * 60000)}`, fireAt: at(s - t.reminderMinutesBefore * 60000), title: t.reminderMinutesBefore ? `În ${t.reminderMinutesBefore} min: ${t.title}` : `Acum: ${t.title}`, body: meta, url, kind: 'reminder', taskId: t.id });
      continue;
    }
    if (t.kind === 'event') {
      push({ key: `${base}:before:${at(s - 15 * 60000)}`, fireAt: at(s - 15 * 60000), title: `În 15 minute: ${t.title}`, body: meta, url, kind: 'reminder', taskId: t.id });
      continue;
    }
    if (t.isPriority || t.importantMonitoring) {
      push({ key: `${base}:before:${at(s - 10 * 60000)}`, fireAt: at(s - 10 * 60000), title: `În 10 minute: ${t.title}`, body: `${meta} · prioritate`, url, kind: 'reminder', taskId: t.id });
      push({ key: `${base}:start:${at(s)}`, fireAt: at(s), title: `Începe acum: ${t.title}`, body: meta, url, kind: 'reminder', taskId: t.id });
      push({ key: `${base}:followup:${at(e + 15 * 60000)}`, fireAt: at(e + 15 * 60000), title: `Ai terminat „${t.title}”?`, body: 'Marchează-l în Ora sau spune-i lui Milo ce s-a întâmplat.', url, kind: 'reminder', taskId: t.id });
    } else {
      push({ key: `${base}:start:${at(s)}`, fireAt: at(s), title: t.title, body: meta, url, kind: 'reminder', taskId: t.id });
    }
  }

  /* ----- Ritualuri ----- */
  const ritual = (k: Ritual['kind']) => rituals.find((r) => r.kind === k && r.enabled && !r.deletedAt);
  const morning = ritual('morning');
  const evening = ritual('evening');
  const weekly = ritual('weekly');
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    const { scheduled, unscheduled } = tasksForDay(tasks, d, tz);
    const all = [...scheduled, ...unscheduled];
    if (morning?.time) {
      const ind = dayIndicators(tasks, [], d, profile, opts.workOn?.(d));
      const fire = localToInstant(d, morning.time, tz).toISOString();
      push({
        key: `ritual:morning:${d}`, fireAt: fire, title: 'Neața! Ziua ta în Ora',
        body: all.length ? `${all.length} ${all.length === 1 ? 'activitate' : 'activități'}${ind.prioritiesTotal ? `, ${ind.prioritiesTotal} ${ind.prioritiesTotal === 1 ? 'prioritate' : 'priorități'}` : ''} · ${formatDuration(ind.freeMinutes)} pentru tine.` : 'Nimic planificat — o zi liberă.',
        url: '/', kind: 'ritual',
      }, false);
    }
    if (evening?.time) {
      const done = all.filter((t) => t.status === 'done').length;
      const left = all.filter((t) => t.kind === 'task' && !INACTIVE.includes(t.status)).length;
      push({
        key: `ritual:evening:${d}`, fireAt: localToInstant(d, evening.time, tz).toISOString(), title: 'Bilanțul zilei',
        body: i === 0 ? `${done} ${done === 1 ? 'finalizată' : 'finalizate'}${left ? `, ${left} rămase` : ''}. Vezi ce propune Milo pentru mâine.` : 'Vezi ce ai realizat azi și ce urmează mâine.',
        url: '/', kind: 'ritual',
      }, false);
    }
    if (weekly?.time && weekday(d) === (weekly.weekday ?? 0)) {
      push({ key: `ritual:weekly:${d}`, fireAt: localToInstant(d, weekly.time, tz).toISOString(), title: 'Weekly Reset', body: 'Câteva minute pentru săptămâna care vine: bilanț, Inbox și timp pentru tine.', url: '/report?kind=week', kind: 'ritual' }, false);
    }
    const periodic = periodicRitualFor(d, rituals);
    if (periodic) push({ key: `ritual:periodic:${d}`, fireAt: localToInstant(d, periodic.time, tz).toISOString(), title: periodic.title, body: periodic.body, url: periodic.url, kind: 'ritual' }, false);
  }
  // Midday check-in: doar când e necesar (suprapuneri azi).
  const midday = ritual('midday');
  if (midday) {
    const { scheduled } = tasksForDay(tasks, today, tz);
    const c = unresolvedConflicts(scheduled.filter((t) => Date.parse(t.start!) > now.getTime()), tz, opts.overlapLinks ?? []);
    if (c.length) push({ key: `ritual:midday:${today}`, fireAt: localToInstant(today, '12:00', tz).toISOString(), title: 'Ai o suprapunere azi', body: 'Două activități se suprapun după-amiază. Le reorganizăm?', url: miloDraft('Am o suprapunere azi după-amiază. Ce propui?'), kind: 'ritual' });
  }

  /* ----- Inițiativă proactivă (spec 15.3), limitată pe zi ----- */
  const proactive: PlannedNotification[] = [];
  const pro = permissions.proactive ?? {};
  if (pro.wellbeing !== false) {
    const tomorrow = addDays(today, 1);
    const ind = dayIndicators(tasks, [], tomorrow, profile);
    if (ind.windowMinutes && ind.plannedMinutes > ind.windowMinutes * 0.7) {
      proactive.push({ key: `pro:overload:${tomorrow}`, fireAt: localToInstant(today, '20:00', tz).toISOString(), title: 'Mâine e o zi foarte plină', body: `Ai ${formatDuration(ind.plannedMinutes)} planificate. Vrei să mutăm ceva flexibil și să păstrăm timp pentru tine?`, url: miloDraft('Mâine e foarte plin. Ce putem muta sau scurta?'), kind: 'proactive' });
    }
  }
  if (pro.projects !== false) {
    const nextMorning = (d: LocalDate) => localToInstant(d, '09:00', tz).toISOString();
    const morningFire = Date.parse(nextMorning(today)) > now.getTime() ? nextMorning(today) : nextMorning(addDays(today, 1));
    for (const t of tasks) {
      if (t.deletedAt || INACTIVE.includes(t.status) || t.kind !== 'task' || t.virtual || quietTask(t)) continue;
      if (t.postponeCount >= 3) {
        proactive.push({ key: `pro:postponed:${t.id}:${t.postponeCount}`, fireAt: morningFire, title: `„${t.title}” a fost amânat de ${t.postponeCount} ori`, body: 'Îl împărțim în sesiuni mai mici sau îi găsim un moment mai potrivit?', url: miloDraft(`„${t.title}” a fost amânat de ${t.postponeCount} ori. Ce propui?`), kind: 'proactive', taskId: t.id });
      }
      if (t.deadline && !t.start && Date.parse(t.deadline) - now.getTime() < 48 * 3600000 && Date.parse(t.deadline) > now.getTime()) {
        proactive.push({ key: `pro:deadline:${t.id}:${t.deadline.slice(0, 10)}`, fireAt: morningFire, title: `Termen aproape: ${t.title}`, body: `Termenul e pe ${toLocalDate(t.deadline, tz)}, dar nu are încă timp rezervat.`, url: miloDraft(`Găsește-mi timp pentru „${t.title}” înainte de termen.`), kind: 'proactive', taskId: t.id });
      }
    }
  }
  const perDay = new Map<string, number>();
  for (const p of proactive.sort((a, b) => a.fireAt.localeCompare(b.fireAt))) {
    const d = toLocalDate(p.fireAt, tz);
    const n = perDay.get(d) ?? 0;
    if (n >= permissions.maxUnsolicitedPerDay) continue;
    const before = out.length;
    push(p);
    if (out.length > before) perDay.set(d, n + 1);
  }

  for (const r of opts.extraReminders ?? []) {
    push({ key: r.key, fireAt: r.fireAt ?? localToInstant(r.date, r.time, tz).toISOString(), title: r.title, body: r.body, url: r.url, kind: 'reminder' }, !r.ignoreQuiet);
  }

  // deduplicare după cheie, ordonat cronologic
  const seen = new Set<string>();
  return out.filter((n) => (seen.has(n.key) ? false : (seen.add(n.key), true))).sort((a, b) => a.fireAt.localeCompare(b.fireAt));
}
