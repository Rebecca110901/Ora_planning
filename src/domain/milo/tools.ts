/**
 * Instrumentele lui Milo (spec cap. 20): acțiuni tipizate, validate independent de model,
 * cu politica de autonomie C (cap. 15.1). Modelul NU scrie direct în date — cere acțiuni,
 * iar aici se decide dacă se execută automat sau devin propuneri care așteaptă confirmare.
 */
import type { Store } from '@/data/store';
import { createRecurrence, describeRule, occurrenceTask } from '../recurrence';
import {
  createTask, deleteTask, findConflicts, freeSlots, moveTask, normalizeTime, postponeOneDay, setDone, updateTask, taskToDraft,
  type TaskDraft,
} from '../tasks';
import { addDays, formatDuration, localToInstant, toLocalDate, toLocalTime, weekday } from '../time';
import { tasksForDay } from '../today';
import type { AutonomyLevel, Category, ID, LocalDate, MemoryItem, RepeatRule, Task, UserProfile } from '../types';
import { activeMemories, forget, memoryContext, remember } from '../memory';
import { tasksWithOccurrences } from '../recurrence';

export interface ToolEnv {
  store: Store;
  profile: UserProfile;
  now: Date;
}

export type ToolOutcome =
  | { status: 'done'; result: unknown; actionId?: ID; summary: string }
  | { status: 'needs_confirmation'; summary: string; reason: string }
  | { status: 'error'; message: string };

const WD = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ---------- Definițiile trimise modelului ---------- */

export const TOOL_DEFS = [
  {
    name: 'get_day',
    description: 'Returnează programul unei zile (activități cu id, ore, durată, categorie, tip, fix/flexibil, status, prioritate, termen) și timpul liber. Folosește-l înainte de a programa sau muta ceva.',
    input_schema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } }, required: ['date'] },
  },
  {
    name: 'find_free_slot',
    description: 'Găsește până la 3 intervale libere într-o zi în care încape durata cerută, fără suprapuneri, în intervalul zilei utilizatoarei.',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        duration_minutes: { type: 'integer', minimum: 5, maximum: 720 },
        after: { type: 'string', description: 'Opțional, HH:MM — caută doar după această oră' },
      },
      required: ['date', 'duration_minutes'],
    },
  },
  {
    name: 'create_task',
    description: 'Creează o activitate. Fără start_time = neprogramată în ziua respectivă. kind=event pentru întâlniri/angajamente (nu se bifează). Dacă se suprapune cu altceva, va cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD, ziua execuției' },
        start_time: { type: 'string', description: 'HH:MM (opțional)' },
        duration_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
        kind: { type: 'string', enum: ['task', 'event'] },
        category_id: { type: 'string' },
        is_priority: { type: 'boolean' },
        fixed: { type: 'boolean' },
        deadline: { type: 'string', description: 'YYYY-MM-DD, termen-limită (separat de ziua execuției)' },
        description: { type: 'string' },
      },
      required: ['title', 'date'],
    },
  },
  {
    name: 'create_recurring',
    description: 'Creează o activitate recurentă. freq: daily | weekdays | weekly (cu weekdays: 0=duminică..6=sâmbătă) | monthly (în ziua lunii din start_date).',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        freq: { type: 'string', enum: ['daily', 'weekdays', 'weekly', 'monthly'] },
        weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        until: { type: 'string', description: 'YYYY-MM-DD (opțional)' },
        start_time: { type: 'string', description: 'HH:MM (opțional)' },
        duration_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
        kind: { type: 'string', enum: ['task', 'event'] },
        category_id: { type: 'string' },
        is_priority: { type: 'boolean' },
      },
      required: ['title', 'start_date', 'freq'],
    },
  },
  {
    name: 'move_task',
    description: 'Mută o activitate la altă zi/oră (păstrează durata și termenul). Activitățile fixe, evenimentele sau mutările care creează suprapuneri cer confirmare.',
    input_schema: {
      type: 'object',
      properties: { task_id: { type: 'string' }, date: { type: 'string' }, start_time: { type: 'string' } },
      required: ['task_id', 'date', 'start_time'],
    },
  },
  {
    name: 'update_task',
    description: 'Modifică titlul, categoria, prioritatea, durata, descrierea sau termenul unei activități. Schimbarea termenului cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        title: { type: 'string' },
        category_id: { type: 'string' },
        is_priority: { type: 'boolean' },
        duration_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
        description: { type: 'string' },
        deadline: { type: 'string', description: 'YYYY-MM-DD; șir gol = elimină termenul' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'complete_task',
    description: 'Marchează o sarcină ca finalizată (sau redeschisă cu done=false), doar când utilizatoarea o confirmă.',
    input_schema: { type: 'object', properties: { task_id: { type: 'string' }, done: { type: 'boolean' } }, required: ['task_id'] },
  },
  {
    name: 'postpone_task',
    description: 'Amână o sarcină flexibilă cu o zi (aceeași oră). Amânările repetate sau sarcinile prioritare cer confirmare.',
    input_schema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
  {
    name: 'delete_task',
    description: 'Șterge o activitate (pentru recurente: doar acea zi). Cere întotdeauna confirmare.',
    input_schema: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'] },
  },
  {
    name: 'remember',
    description: 'Reține o informație utilă despre utilizatoare (program, preferință, regulă, situație temporară, tipar observat). Nu reține ce e deja în memorie. Pentru o preferință schimbată, dă replaces_id al vechii amintiri. Informațiile sensibile (sănătate, ciclu, relații intime, finanțe personale detaliate) cer acordul ei.',
    input_schema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'O propoziție scurtă, la persoana a 3-a. Ex.: „Lucrează luni–vineri, 08:45–17:20.”' },
        kind: { type: 'string', enum: ['permanent', 'dynamic', 'temporary', 'learned'], description: 'permanent = preferințe/valori; dynamic = program/proiecte; temporary = valabil o perioadă (cere expires_on); learned = tipar observat' },
        basis: { type: 'string', enum: ['declared', 'observed', 'inferred'], description: 'declared = a spus-o explicit; observed = din date; inferred = dedus de tine' },
        confidence: { type: 'number', minimum: 0, maximum: 1, description: 'Doar pentru inferred' },
        expires_on: { type: 'string', description: 'YYYY-MM-DD, pentru temporary' },
        sensitive: { type: 'boolean' },
        replaces_id: { type: 'string' },
      },
      required: ['content', 'kind'],
    },
  },
  {
    name: 'forget',
    description: 'Șterge o amintire când utilizatoarea cere „uită asta”, „nu mai ține cont” sau când informația nu mai e adevărată.',
    input_schema: { type: 'object', properties: { memory_id: { type: 'string' } }, required: ['memory_id'] },
  },
] as const;

/* ---------- Utilitare ---------- */

export function resolveTask(store: Store, id: string): Task | undefined {
  const m = /^rec_(.+)_(\d{4}-\d{2}-\d{2})$/.exec(id);
  if (m) {
    const r = store.get('recurrences', m[1]);
    if (!r || r.exceptions.some((e) => e.occurrenceKey === m[2])) return undefined;
    return occurrenceTask(r, m[2]);
  }
  return store.get('tasks', id);
}

function dayTasks(store: Store, date: LocalDate) {
  return tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), date, date);
}

export function describeTask(t: Task, tz: string, cats: Category[]): string {
  const c = cats.find((x) => x.id === t.categoryId)?.name;
  const time = t.start && t.end ? `${toLocalTime(t.start, tz)}–${toLocalTime(t.end, tz)}` : 'fără oră';
  const bits = [
    `[${t.id}]`, time, `„${t.title}”`, c ? `(${c})` : '', t.kind === 'event' ? 'eveniment' : 'sarcină',
    t.fixed ? 'fix' : 'flexibil', `status=${t.status}`, t.isPriority ? 'prioritate' : '', t.recurrenceId ? 'recurent' : '',
    t.deadline ? `termen ${toLocalDate(t.deadline, tz)}` : '', t.postponeCount ? `amânat de ${t.postponeCount} ori` : '',
  ];
  return bits.filter(Boolean).join(' · ');
}

export function describeDay(store: Store, date: LocalDate, profile: UserProfile): string {
  const tz = profile.timezone;
  const { scheduled, unscheduled } = tasksForDay(dayTasks(store, date), date, tz);
  const cats = store.all('categories');
  const lines = [...scheduled, ...unscheduled].map((t) => '  ' + describeTask(t, tz, cats));
  const conflicts = findConflicts(scheduled);
  return `${WD[weekday(date)]} ${date}:${lines.length ? '\n' + lines.join('\n') : ' nimic planificat'}${conflicts.length ? `\n  ATENȚIE: ${conflicts.length} suprapuneri` : ''}`;
}

function policy(store: Store, key: string): AutonomyLevel {
  return store.all('permissions')[0]?.autonomy[key] ?? 'confirm';
}

function overlapsWith(store: Store, date: LocalDate, start: LocalTime, minutes: number, tz: string, exceptId?: string) {
  const s = localToInstant(date, start, tz).getTime();
  const e = s + minutes * 60000;
  return dayTasks(store, date).filter(
    (t) => t.id !== exceptId && t.start && t.end && !['cancelled', 'skipped', 'done'].includes(t.status) && Date.parse(t.start) < e && Date.parse(t.end) > s,
  );
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

function checkDate(v: unknown, field: string): LocalDate {
  if (typeof v !== 'string' || !DATE_RE.test(v)) throw new Error(`${field} trebuie să fie în format YYYY-MM-DD.`);
  return v;
}

function checkTime(v: unknown): LocalTime {
  const t = typeof v === 'string' ? normalizeTime(v) : null;
  if (!t) throw new Error('Ora trebuie să fie HH:MM.');
  return t;
}

type LocalTime = string;

function checkCategory(store: Store, id: unknown): string | undefined {
  if (id == null || id === '') return undefined;
  if (typeof id !== 'string' || !store.get('categories', id)) throw new Error('Categoria nu există. Folosește un id din lista de categorii.');
  return id;
}

/* ---------- Execuție ---------- */

/**
 * Rulează un instrument. `confirmed=true` doar după ce utilizatoarea a apăsat „Confirm” pe propunere.
 * Orice eroare de validare se întoarce modelului ca text, fără a modifica datele.
 */
export async function runTool(name: string, input: Record<string, unknown>, env: ToolEnv, confirmed = false): Promise<ToolOutcome> {
  const { store, profile, now } = env;
  const tz = profile.timezone;
  try {
    switch (name) {
      case 'get_day': {
        const date = checkDate(input.date, 'date');
        return { status: 'done', result: describeDay(store, date, profile), summary: '' };
      }
      case 'find_free_slot': {
        const date = checkDate(input.date, 'date');
        const minutes = Number(input.duration_minutes);
        if (!Number.isFinite(minutes) || minutes < 5) throw new Error('duration_minutes invalid.');
        const after = input.after ? checkTime(input.after) : undefined;
        const slots = freeSlots(dayTasks(store, date), date, tz, minutes, profile, now, 3, after);
        return { status: 'done', result: slots.length ? slots : `Nu există interval liber de ${minutes} min în ${date}.`, summary: '' };
      }
      case 'create_task': {
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const date = checkDate(input.date, 'date');
        const start = input.start_time ? checkTime(input.start_time) : null;
        const minutes = input.duration_minutes != null ? Number(input.duration_minutes) : start ? 60 : null;
        const kind = input.kind === 'event' ? 'event' : 'task';
        const draft: TaskDraft = {
          kind, title, date, startTime: start, durationMinutes: minutes,
          categoryId: checkCategory(store, input.category_id), isPriority: !!input.is_priority, fixed: !!input.fixed,
          deadline: input.deadline ? checkDate(input.deadline, 'deadline') : null, description: str(input.description),
        };
        if (date < toLocalDate(now, tz)) throw new Error('Data este în trecut. Verifică data.');
        const clash = start && minutes ? overlapsWith(store, date, start, minutes, tz) : [];
        const summary = `Adaug „${title}” ${start ? `${WD[weekday(date)]} ${date}, ${start}–${toLocalTime(new Date(localToInstant(date, start, tz).getTime() + (minutes ?? 60) * 60000), tz)}` : `${WD[weekday(date)]} ${date}, fără oră`}${draft.deadline ? `, termen ${draft.deadline}` : ''}.`;
        if (!confirmed && (clash.length || policy(store, 'task.create_simple') === 'confirm')) {
          return { status: 'needs_confirmation', summary: clash.length ? `${summary} Se suprapune cu: ${clash.map((t) => t.title).join(', ')}.` : summary, reason: clash.length ? 'conflict' : 'policy' };
        }
        const t = await createTask(store, draft, tz, 'milo');
        return { status: 'done', result: { task_id: t.id }, actionId: t.actionId, summary };
      }
      case 'create_recurring': {
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const startDate = checkDate(input.start_date, 'start_date');
        const start = input.start_time ? checkTime(input.start_time) : null;
        const minutes = input.duration_minutes != null ? Number(input.duration_minutes) : start ? 60 : null;
        const freq = String(input.freq);
        let rule: RepeatRule;
        if (freq === 'daily') rule = { freq: 'daily', interval: 1 };
        else if (freq === 'weekdays') rule = { freq: 'weekly', interval: 1, weekdays: [1, 2, 3, 4, 5] };
        else if (freq === 'weekly') {
          const wds = Array.isArray(input.weekdays) ? input.weekdays.map(Number).filter((n) => n >= 0 && n <= 6) : [weekday(startDate)];
          rule = { freq: 'weekly', interval: 1, weekdays: wds.length ? wds : [weekday(startDate)] };
        } else if (freq === 'monthly') rule = { freq: 'monthly', interval: 1, monthDay: Number(startDate.slice(8, 10)) };
        else throw new Error('freq invalid.');
        const until = input.until ? checkDate(input.until, 'until') : null;
        const summary = `Adaug „${title}” ${describeRule(rule, until)}${start ? `, la ${start}` : ''}, începând cu ${startDate}.`;
        if (!confirmed && policy(store, 'task.create_simple') === 'confirm') return { status: 'needs_confirmation', summary, reason: 'policy' };
        const e = await createRecurrence(store, {
          rule, startDate, until, timezone: tz,
          template: { kind: input.kind === 'event' ? 'event' : 'task', title, categoryId: checkCategory(store, input.category_id), isPriority: !!input.is_priority, fixed: input.kind === 'event', startTime: start, durationMinutes: minutes },
        }, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'move_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există (verifică id-ul cu get_day).');
        const date = checkDate(input.date, 'date');
        const time = checkTime(input.start_time);
        const minutes = t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : (t.estimatedMinutes ?? 60);
        const clash = overlapsWith(store, date, time, minutes, tz, t.id);
        const summary = `Mut „${t.title}” ${t.start ? `de la ${toLocalDate(t.start, tz)} ${toLocalTime(t.start, tz)} ` : ''}la ${WD[weekday(date)]} ${date}, ${time}.`;
        const needs = t.fixed || t.kind === 'event' || clash.length > 0 || policy(store, 'task.move_flexible_overdue') === 'confirm';
        if (!confirmed && needs) {
          return { status: 'needs_confirmation', summary: clash.length ? `${summary} Se suprapune cu: ${clash.map((c) => c.title).join(', ')}.` : summary, reason: t.fixed || t.kind === 'event' ? 'fixed' : clash.length ? 'conflict' : 'policy' };
        }
        const e = await moveTask(store, t, date, time, tz, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'update_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există.');
        const d = taskToDraft(t, tz);
        if (input.title !== undefined) d.title = str(input.title) ?? d.title;
        if (input.category_id !== undefined) d.categoryId = checkCategory(store, input.category_id);
        if (input.is_priority !== undefined) d.isPriority = !!input.is_priority;
        if (input.duration_minutes !== undefined) d.durationMinutes = Number(input.duration_minutes);
        if (input.description !== undefined) d.description = str(input.description);
        let deadlineChange = false;
        if (input.deadline !== undefined) {
          if (t.deadlineIsExternal) throw new Error('Termenul este extern și nu poate fi schimbat de Milo.');
          const nd = input.deadline === null || input.deadline === '' ? null : checkDate(input.deadline, 'deadline');
          deadlineChange = nd !== d.deadline;
          d.deadline = nd;
        }
        const summary = `Modific „${t.title}”${deadlineChange ? ` — termen nou: ${d.deadline ?? 'fără termen'}` : ''}.`;
        if (!confirmed && deadlineChange) return { status: 'needs_confirmation', summary, reason: 'deadline' };
        const e = await updateTask(store, t, d, tz, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'complete_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există.');
        const done = input.done !== false;
        const e = await setDone(store, t, done, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary: `${done ? 'Am bifat' : 'Am redeschis'} „${t.title}”.` };
      }
      case 'postpone_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există.');
        if (t.fixed || t.kind === 'event') throw new Error('Activitatea e fixă; folosește move_task, care cere confirmare.');
        const summary = `Amân „${t.title}” pe mâine, la aceeași oră${t.postponeCount ? ` (a ${t.postponeCount + 1}-a amânare)` : ''}.`;
        const deadlineSoon = !!t.deadline && Date.parse(t.deadline) - now.getTime() < 3 * 86400000;
        if (!confirmed && (t.postponeCount >= 2 || (t.isPriority && deadlineSoon) || policy(store, 'task.postponed_repeatedly') === 'never')) {
          return { status: 'needs_confirmation', summary, reason: 'repeated' };
        }
        const e = await postponeOneDay(store, t, tz, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'delete_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există.');
        const summary = `Șterg „${t.title}”${t.recurrenceId ? ' (doar această zi)' : ''}.`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'delete' };
        const e = await deleteTask(store, t, 'milo');
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'remember': {
        const content = str(input.content);
        if (!content) throw new Error('content lipsește.');
        const kind = String(input.kind) as MemoryItem['kind'];
        const basis = (['declared', 'observed', 'inferred'].includes(String(input.basis)) ? input.basis : 'declared') as MemoryItem['basis'];
        const expiresAt = input.expires_on ? localToInstant(checkDate(input.expires_on, 'expires_on'), '23:59', tz).toISOString() : null;
        const sensitive = !!input.sensitive;
        const dup = activeMemories(store.all('memory'), now).find((m) => m.content.trim().toLowerCase() === content.toLowerCase());
        if (dup) return { status: 'done', result: `Deja reținut ca [${dup.id}].`, summary: '' };
        const summary = `Rețin: „${content}”${sensitive ? ' (informație sensibilă)' : ''}.`;
        if (!confirmed && sensitive) return { status: 'needs_confirmation', summary, reason: 'sensitive' };
        const r = await remember(store, {
          content, kind, basis, provenance: confirmed ? 'din conversație, cu acordul tău' : 'din conversație',
          confidence: typeof input.confidence === 'number' ? input.confidence : null, expiresAt, sensitive,
          replacesId: str(input.replaces_id) ?? null,
        }, 'milo');
        return { status: 'done', result: { memory_id: r.item.id }, actionId: r.actionId, summary };
      }
      case 'forget': {
        const m = store.get('memory', String(input.memory_id));
        if (!m) throw new Error('Amintirea nu există.');
        const e = await forget(store, m, 'milo', now);
        return { status: 'done', result: 'ok', actionId: e.id, summary: 'Am șters amintirea.' };
      }
      default:
        return { status: 'error', message: `Instrument necunoscut: ${name}` };
    }
  } catch (err) {
    return { status: 'error', message: (err as Error).message };
  }
}

/** Contextul minim trimis lui Milo la fiecare mesaj: data, categoriile, următoarele 7 zile. */
export function buildContext(store: Store, profile: UserProfile, now: Date): string {
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);
  const cats = store.all('categories').filter((c) => !c.hidden).sort((a, b) => a.order - b.order);
  const days = Array.from({ length: 7 }, (_, i) => describeDay(store, addDays(today, i), profile));
  return [
    `ACUM: ${WD[weekday(today)]} ${today}, ora ${toLocalTime(now, tz)} (fus ${tz}).`,
    `Intervalul zilei utilizatoarei: ${profile.dayStart}–${profile.dayEnd}.`,
    `CATEGORII (id: nume): ${cats.map((c) => `${c.id}: ${c.name}`).join('; ')}`,
    `PROGRAMUL URMĂTOARELOR 7 ZILE (id-urile se folosesc în instrumente; „rec_…” = apariție recurentă):`,
    ...days,
    `Durate: ${formatDuration(60)} = 60 minute. Pentru alte zile folosește get_day.`,
    memoryContext(store.all('memory'), now),
  ].join('\n');
}
