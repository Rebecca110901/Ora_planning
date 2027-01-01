/**
 * Instrumentele lui Milo (spec cap. 20): acțiuni tipizate, validate independent de model,
 * cu politica de autonomie C (cap. 15.1). Modelul NU scrie direct în date — cere acțiuni,
 * iar aici se decide dacă se execută automat sau devin propuneri care așteaptă confirmare.
 */
import { skinData, skinSummaryLine } from '../skin';
import { readingData, readingSummaryLine } from '../reading';
import { doseData, doseSummaryLine } from '../dose';
import { movementData, movementSummaryLine } from '../movement';
import type { Store } from '@/data/store';
import { createRecurrence, describeRule, occurrenceTask } from '../recurrence';
import {
  createTask, deleteTask, findConflicts, freeSlots, moveTask, normalizeTime, postponeOneDay, setDone, updateTask, taskToDraft,
  type TaskDraft,
} from '../tasks';
import { addDays, formatDuration, localToInstant, toLocalDate, toLocalTime, weekday } from '../time';
import { tasksForDay } from '../today';
import { containerOf, overlapMinutes, overlapPairs, relationOps, setRelation, unresolvedConflicts, type RelationScope } from '../parallel';
import type { AutonomyLevel, Category, ID, LocalDate, MemoryItem, OverlapMode, RepeatRule, Task, UserProfile } from '../types';
import { activeMemories, forget, memoryContext, remember, selectMemories } from '../memory';
import type { ModuleLine, Route } from './router';
import { ESCALATE_TOOL, TOOL_GROUPS, type ToolGroup } from './toolNames';
import { dayTypeText, storeCalendar, workBusy, workWindow } from '../dayType';
import { tasksWithOccurrences } from '../recurrence';
import {
  addProjectTask, blockersFor, computeProgress, createProjectPlan, dependencyViolation, nextStep, projectHealth, projectMilestones,
  projectTasks, setProjectStatus, taskEffort, updateProject, validateProject, type ProjectPlan,
} from '../projects';
import { createGoal, goalProgress, linkToGoal, MEASURE_LABEL, setGoalCurrent, setGoalStatus, toggleCheckpoint, updateGoal, validateGoal, type GoalDraft } from '../goals';
import { dayIndicators } from '../today';
import { capture } from '../inbox';
import { createNote } from '../notes';
import { searchAll, SOURCE_LABEL } from '../search';
import { newId } from '@/data/ids';
import { predictNext, saveDayLog, settings as cycleSettings, SYMPTOMS, today as cycleToday } from '../cycle';
import { createRecipe, kitchenProfile, parseIngredient, planMeal, recipeMinutes, weekMeals } from '../kitchen';
import { activeLists, addItems, defaultList, fmtQty, listItems, listTotals } from '../shopping';
import {
  addTransaction, afterObligations, balances, budgetStatus, categoryName, createObligation, fmtMoney, monthSummary, setBudget, settleObligation,
  txTypeLabel, upcomingObligations, validateTx,
} from '../finance';
import {
  addToHabit, confirmSuccess, createHabit, createRoutine, DAY_STATE_LABEL, dayState, habitStats, markMissed, routineMinutes, setHabitValue,
  todayValue, toggleHabit, validateHabit, type HabitDraft,
} from '../habits';
import type { GoalMeasure } from '../types';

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
    description: 'Creează o activitate. Fără start_time = neprogramată în ziua respectivă. kind=event pentru întâlniri/angajamente (nu se bifează). Dacă se suprapune cu altceva, va cere confirmare — cu excepția cazului în care ea a spus că le face simultan: atunci dai parallel_with + relation.',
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
        parallel_with: { type: 'string', description: 'Opțional: id-ul (din get_day) activității cu care se desfășoară SIMULTAN, când ea spune că le face în același timp' },
        relation: { type: 'string', enum: ['parallel', 'nested'], description: 'Cu parallel_with: parallel = importanță egală (carduri alăturate); nested = una secundară în timpul celei principale (cea scurtă trebuie să încapă complet în cea lungă)' },
      },
      required: ['title', 'date'],
    },
  },
  {
    name: 'create_recurring',
    description: 'Creează o activitate recurentă. freq: daily | weekdays (doar zilele lucrătoare efective: fără sărbători legale și concedii) | weekend | free_days (orice zi liberă) | weekly (cu weekdays: 0=duminică..6=sâmbătă) | monthly (în ziua lunii din start_date).',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        freq: { type: 'string', enum: ['daily', 'weekdays', 'weekend', 'free_days', 'weekly', 'monthly'] },
        weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        until: { type: 'string', description: 'YYYY-MM-DD (opțional)' },
        start_time: { type: 'string', description: 'HH:MM (opțional)' },
        duration_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
        kind: { type: 'string', enum: ['task', 'event'] },
        category_id: { type: 'string' },
        is_priority: { type: 'boolean' },
        parallel_with: { type: 'string', description: 'Opțional: id-ul (din get_day; poate fi și o apariție recurentă — relația se aplică tuturor aparițiilor) activității cu care se desfășoară SIMULTAN, când ea spune că le face în același timp' },
        relation: { type: 'string', enum: ['parallel', 'nested'], description: 'Cu parallel_with: parallel = importanță egală (carduri alăturate); nested = una secundară în timpul celei principale (cea scurtă trebuie să încapă complet în cea lungă)' },
      },
      required: ['title', 'start_date', 'freq'],
    },
  },
  {
    name: 'move_task',
    description: 'Mută o activitate la altă zi/oră (păstrează durata și termenul). Activitățile fixe, evenimentele sau mutările care creează suprapuneri cer confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' }, date: { type: 'string' }, start_time: { type: 'string' },
        parallel_with: { type: 'string', description: 'Opțional: id-ul (din get_day) activității cu care se desfășoară SIMULTAN, când ea spune că le face în același timp' },
        relation: { type: 'string', enum: ['parallel', 'nested'], description: 'Cu parallel_with: parallel = importanță egală (carduri alăturate); nested = una secundară în timpul celei principale (cea scurtă trebuie să încapă complet în cea lungă)' },
      },
      required: ['task_id', 'date', 'start_time'],
    },
  },
  {
    name: 'set_overlap',
    description: 'Stabilește cum se afișează două activități EXISTENTE care se suprapun: parallel (simultane, importanță egală), nested (secundara integrată în principală), conflict (rămâne marcat). scope: day (doar în ziua aceea) sau series (toate aparițiile viitoare, dacă una e recurentă).',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' }, other_task_id: { type: 'string' },
        relation: { type: 'string', enum: ['parallel', 'nested', 'conflict'] },
        scope: { type: 'string', enum: ['day', 'series'] },
      },
      required: ['task_id', 'other_task_id', 'relation'],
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
  {
    name: 'get_project',
    description: 'Detaliile unui proiect: grupuri de sarcini, sarcini (id, durată estimată, status, programare, ce le blochează), progres (sarcini finalizate din total), sănătate (planificat vs efectiv, capacitate până la termen), riscuri și următorul pas.',
    input_schema: { type: 'object', properties: { project_id: { type: 'string' } }, required: ['project_id'] },
  },
  {
    name: 'create_project_plan',
    description: 'Creează un proiect complet: grupuri de sarcini (milestones) și sarcini cu durată estimată. Folosește-l când utilizatoarea vrea să spargi un obiectiv/proiect în pași. Sarcinile se creează neprogramate; apoi le poți programa cu move_task, verificând ziua. Cere întotdeauna confirmare și raportează dacă efortul total încape până la termen.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        purpose: { type: 'string' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        deadline: { type: 'string', description: 'YYYY-MM-DD (opțional)' },
        category_id: { type: 'string' },
        goal_id: { type: 'string', description: 'Opțional: obiectivul la care contribuie' },
        milestones: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              due_date: { type: 'string', description: 'YYYY-MM-DD' },
              depends_on_previous: { type: 'boolean', description: 'Începe doar după grupul anterior' },
              tasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    estimated_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
                    sequential: { type: 'boolean', description: 'Depinde de sarcina anterioară din același grup' },
                  },
                  required: ['title'],
                },
              },
            },
            required: ['title', 'tasks'],
          },
        },
      },
      required: ['title', 'milestones'],
    },
  },
  {
    name: 'add_project_task',
    description: 'Adaugă o sarcină neprogramată într-un proiect existent (opțional într-un grup și cu dependențe). Pentru a o programa, folosește apoi move_task.',
    input_schema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        title: { type: 'string' },
        milestone_id: { type: 'string' },
        estimated_minutes: { type: 'integer', minimum: 5, maximum: 1440 },
        depends_on: { type: 'array', items: { type: 'string' }, description: 'id-uri de sarcini' },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'update_project',
    description: 'Modifică un proiect: titlu, scop, termen sau status (active | paused | done | archived | abandoned). Termenul și statusul cer confirmare; nu muți niciodată un termen fără acordul ei.',
    input_schema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        title: { type: 'string' },
        purpose: { type: 'string' },
        deadline: { type: 'string', description: 'YYYY-MM-DD; șir gol = fără termen' },
        status: { type: 'string', enum: ['active', 'paused', 'done', 'archived', 'abandoned'] },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'get_goal',
    description: 'Detaliile unui obiectiv: măsură, țintă, progres și formula, proiecte legate, etape, revizuiri.',
    input_schema: { type: 'object', properties: { goal_id: { type: 'string' } }, required: ['goal_id'] },
  },
  {
    name: 'create_goal',
    description: 'Creează un obiectiv. measure: percent | savings (cu target în RON) | milestones | frequency (cu target = de câte ori) | qualitative. period: year | quarter | month | ongoing. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        category: { type: 'string', description: 'Carieră, Finanțe, Dezvoltare, Sănătate, Viață personală, Relații, Casă, Altele' },
        period: { type: 'string', enum: ['year', 'quarter', 'month', 'ongoing'] },
        measure: { type: 'string', enum: ['percent', 'savings', 'milestones', 'frequency', 'qualitative'] },
        target: { type: 'number' },
      },
      required: ['title', 'category', 'period', 'measure'],
    },
  },
  {
    name: 'update_goal',
    description: 'Actualizează un obiectiv: current (progresul raportat de ea: procent, sumă economisită sau număr de ori), checkpoint_id (bifează/debifează o etapă), target sau status. Schimbarea țintei sau a statusului cere confirmare. link_project_id leagă un proiect de obiectiv (cere confirmare).',
    input_schema: {
      type: 'object',
      properties: {
        goal_id: { type: 'string' },
        current: { type: 'number' },
        checkpoint_id: { type: 'string' },
        target: { type: 'number' },
        status: { type: 'string', enum: ['active', 'paused', 'done', 'archived', 'abandoned'] },
        link_project_id: { type: 'string' },
      },
      required: ['goal_id'],
    },
  },
  {
    name: 'get_habits',
    description: 'Obiceiurile și rutinele: id, tip, frecvență, starea pentru ziua dată (realizat/parțial/neînregistrat/pauză…), valoarea, consecvența și seria.',
    input_schema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD (implicit azi)' } } },
  },
  {
    name: 'log_habit',
    description: 'Înregistrează un obicei când utilizatoarea spune că l-a făcut (azi sau într-o zi trecută). action: done (bifă), add (adaugă value la cantitate/durată, ex. 500 ml), set (corectează valoarea), success (zi reușită la renunțare/limitare), missed (nerealizat). Nu presupui nimic ce nu a spus.',
    input_schema: {
      type: 'object',
      properties: {
        habit_id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD (implicit azi)' },
        action: { type: 'string', enum: ['done', 'add', 'set', 'success', 'missed'] },
        value: { type: 'number' },
      },
      required: ['habit_id', 'action'],
    },
  },
  {
    name: 'create_habit',
    description: 'Creează un obicei. type: check | quantity (target + unit, ex. 2000 ml) | duration (target în minute) | frequency (times_per_week) | limit (target = maxim) | quit. weekdays (0=duminică..6) pentru anumite zile. reminder_times HH:MM opțional. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        type: { type: 'string', enum: ['check', 'quantity', 'duration', 'frequency', 'limit', 'quit'] },
        target: { type: 'number' },
        unit: { type: 'string' },
        quick_add: { type: 'number' },
        times_per_week: { type: 'integer', minimum: 1, maximum: 7 },
        weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        reminder_times: { type: 'array', items: { type: 'string' } },
        goal_id: { type: 'string' },
      },
      required: ['title', 'type'],
    },
  },
  {
    name: 'create_routine',
    description: 'Creează o rutină cu pași (titlu + minute). Cu start_time apare în planner ca un singur bloc, în zilele din weekdays (implicit zilnic). Verifică întâi ziua cu get_day ca să nu suprapui. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        time_of_day: { type: 'string', enum: ['morning', 'evening', 'custom'] },
        steps: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, minutes: { type: 'integer', minimum: 0, maximum: 240 } }, required: ['title', 'minutes'] } },
        start_time: { type: 'string', description: 'HH:MM (opțional)' },
        weekdays: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
      },
      required: ['title', 'steps'],
    },
  },
  {
    name: 'search_data',
    description: 'Caută în datele ei: notițe, planner, proiecte, obiective, obiceiuri, Inbox, conversații anterioare, memorie. Folosește-l când întreabă „unde am notat…”, „când am…”, „ce scria despre…”. Răspunde doar din rezultate și spune sursa; dacă nu găsești, spui asta.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'add_to_inbox',
    description: 'Pune în Inbox un gând nestructurat (brain dump) pe care ea vrea să-l organizeze mai târziu. Nu transforma singur ideile vagi în sarcini.',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'create_note',
    description: 'Creează o notiță (informație de păstrat, listă, idee) — NU o sarcină și fără alerte. Opțional cu checklist, etichete și legătură cu un proiect sau obiectiv.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string', description: 'Text; poți folosi „# ” pentru titluri și „- ” pentru liste' },
        checklist: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } },
        project_id: { type: 'string' },
        goal_id: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'get_finance',
    description: 'Situația financiară: conturi (id, sold), disponibil, rămas după obligații, venituri/cheltuieli pe lună și pe categorii, bugete, obligații apropiate (id), categorii financiare (id). Sumele sunt în lei.',
    input_schema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM (implicit luna curentă)' } } },
  },
  {
    name: 'add_transaction',
    description: 'Înregistrează o tranzacție pe care ea spune că a făcut-o (ex. „am dat 45 lei pe cafea”). type: expense | income | transfer (între conturile ei, ex. retragere numerar, plata cardului de credit — nu e cheltuială). amount în lei. Dacă nu e clar contul, întreabă. Nu înregistrezi cheltuieli estimate sau planificate.',
    input_schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['expense', 'income', 'transfer'] },
        amount: { type: 'number' },
        account_id: { type: 'string' },
        to_account_id: { type: 'string' },
        category_id: { type: 'string' },
        merchant: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD (implicit azi)' },
        note: { type: 'string' },
      },
      required: ['type', 'amount', 'account_id'],
    },
  },
  {
    name: 'add_obligation',
    description: 'Adaugă o obligație de plată (factură, abonament, rată) sau un venit așteptat (direction=in, ex. salariu). recurrence: monthly | quarterly | yearly | none. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' }, amount: { type: 'number' }, due_date: { type: 'string' },
        recurrence: { type: 'string', enum: ['monthly', 'quarterly', 'yearly', 'none'] },
        direction: { type: 'string', enum: ['out', 'in'] }, category_id: { type: 'string' }, variable: { type: 'boolean' },
      },
      required: ['title', 'amount', 'due_date'],
    },
  },
  {
    name: 'settle_obligation',
    description: 'Marchează o obligație ca plătită (sau un venit ca încasat) DOAR când ea spune că a plătit. Înregistrează o singură tranzacție și oprește reminderul. Cere confirmare.',
    input_schema: { type: 'object', properties: { obligation_id: { type: 'string' }, account_id: { type: 'string' }, amount: { type: 'number', description: 'suma efectivă, dacă diferă' } }, required: ['obligation_id', 'account_id'] },
  },
  {
    name: 'set_budget',
    description: 'Setează sau schimbă limita lunară pentru o categorie de cheltuieli (amount în lei; 0 = scoate bugetul). Cere confirmare.',
    input_schema: { type: 'object', properties: { category_id: { type: 'string' }, amount: { type: 'number' }, month: { type: 'string', description: 'YYYY-MM (implicit luna curentă)' } }, required: ['category_id', 'amount'] },
  },
  {
    name: 'add_to_shopping',
    description: 'Adaugă produse în lista de cumpărături (implicit prima listă activă). Același produs cu unitate compatibilă se însumează automat. Cumpărăturile NU sunt cheltuieli până la bon.',
    input_schema: {
      type: 'object',
      properties: {
        items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, quantity: { type: 'number' }, unit: { type: 'string', description: 'g, kg, ml, l, buc' }, estimated_price: { type: 'number', description: 'lei, opțional' } }, required: ['name'] } },
        list_id: { type: 'string' },
      },
      required: ['items'],
    },
  },
  {
    name: 'get_shopping',
    description: 'Listele de cumpărături cu produsele (nebifate/bifate), totalul estimat și bugetul Alimente rămas.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_kitchen',
    description: 'My kitchen: profilul alimentar (persoane, mese, excluderi, preferințe, alergii, buget, timp, aparate, varietate), rețetele (id, timp, porții, cost estimat), meniul următoarelor 7 zile și inventarul (dacă e activ).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'plan_meal',
    description: 'Pune o masă în meniu: recipe_id (din get_kitchen) sau title liber, ziua, masa (mic dejun/prânz/cină/gustare), porțiile; opțional adaugă în Shopping ce lipsește (fără dubluri) și rezervă timp de gătit în Planner la cook_at (verifică întâi ziua cu get_day). Respectă excluderile și alergiile. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string' }, meal: { type: 'string' }, recipe_id: { type: 'string' }, title: { type: 'string' }, servings: { type: 'integer', minimum: 1, maximum: 20 },
        add_missing_to_shopping: { type: 'boolean' }, cook_at: { type: 'string', description: 'HH:MM, opțional' },
      },
      required: ['date', 'meal', 'servings'],
    },
  },
  {
    name: 'create_recipe',
    description: 'Salvează o rețetă în Cookbook (ex. una pe care ți-a dat-o ea sau pe care i-o propui și o acceptă). ingredients: rânduri ca „500 g carne tocată”. Nu inventa o rețetă ca fiind „din link”. Cere confirmare.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' }, servings: { type: 'integer' }, ingredients: { type: 'array', items: { type: 'string' } }, steps: { type: 'array', items: { type: 'string' } },
        prep_minutes: { type: 'integer' }, cook_minutes: { type: 'integer' }, estimated_cost: { type: 'number', description: 'lei, estimare' }, tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['title', 'servings', 'ingredients', 'steps'],
    },
  },
  {
    name: 'get_cycle',
    description: 'Doar dacă ea ți-a dat acces separat la datele ciclului: ziua ciclului, faza orientativă, estimarea următoarei menstruații și ultimul check-in. Altfel întoarce eroare — atunci nu insiști.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'log_cycle_day',
    description: 'Doar cu acces separat: înregistrează check-in-ul de azi când ea spune cum se simte (energie 1–5, simptome din listă: crampe, balonare, oboseală, cefalee, acnee, pofte, dureri de spate, sensibilitate, somn dificil; flux: none/light/moderate/heavy/spotting). Nu faci deducții medicale.',
    input_schema: { type: 'object', properties: { energy: { type: 'integer', minimum: 1, maximum: 5 }, symptoms: { type: 'array', items: { type: 'string' } }, flow: { type: 'string', enum: ['none', 'light', 'moderate', 'heavy', 'spotting'] }, note: { type: 'string' } } },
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
  return tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), date, date, storeCalendar(store));
}

export function describeTask(t: Task, tz: string, cats: Category[]): string {
  const c = cats.find((x) => x.id === t.categoryId)?.name;
  const time = t.start && t.end ? `${toLocalTime(t.start, tz)}–${toLocalTime(t.end, tz)}` : 'fără oră';
  // Compact: implicitele (sarcină, flexibilă, planificată) nu se mai scriu — economie de tokeni la fiecare mesaj.
  const bits = [
    `[${t.id}]`, time, `„${t.title}”`, c ? `(${c})` : '', t.kind === 'event' ? 'eveniment' : '',
    t.fixed ? 'fix' : '', t.status === 'planned' || t.status === 'unscheduled' ? '' : t.status, t.isPriority ? 'prioritate' : '', t.recurrenceId ? 'recurent' : '',
    t.deadline ? `termen ${toLocalDate(t.deadline, tz)}` : '', t.postponeCount ? `amânat de ${t.postponeCount} ori` : '',
  ];
  return bits.filter(Boolean).join(' · ');
}

const DAY_TYPE_RULE = 'Tipul fiecărei zile e în paranteze drepte: în weekend, sărbători legale, concediu și zile libere nu presupune program de lucru și nu propune muncă; în zilele lucrătoare programul de lucru e ocupat. Activitățile simultane nu sunt conflicte decât dacă scrie ATENȚIE.';

export function describeDay(store: Store, date: LocalDate, profile: UserProfile): string {
  const tz = profile.timezone;
  const { scheduled, unscheduled } = tasksForDay(dayTasks(store, date), date, tz);
  const cats = store.all('categories');
  // Elementele Wellness (suplimente, Evening Review, consultații) apar pe un singur rând, fără id-uri: nu se mută din chat.
  const well = [...scheduled, ...unscheduled].filter((t) => t.wellnessKey);
  const lines = [...scheduled, ...unscheduled].filter((t) => !t.wellnessKey).map((t) => '  ' + describeTask(t, tz, cats));
  if (well.length) lines.push(`  Wellness (fix, nu se mută din chat): ${well.map((t) => `${t.start ? toLocalTime(t.start, tz) + ' ' : ''}${t.title}${t.status === 'done' ? ' ✓' : ''}`).join(', ')}`);
  const links = store.all('overlapLinks');
  const rels = overlapPairs(scheduled.filter((t) => !t.wellnessKey), date, tz, links).filter((p) => p.mode === 'parallel' || p.mode === 'nested');
  if (rels.length) lines.push(`  Simultane (confirmat): ${rels.map((p) => p.mode === 'nested' ? `„${(p.relation?.primaryId === p.a.id ? p.b : p.a).title}” în „${(p.relation?.primaryId === p.a.id ? p.a : p.b).title}”` : `„${p.a.title}” ∥ „${p.b.title}”`).join('; ')}`);
  const conflicts = unresolvedConflicts(scheduled.filter((t) => !t.wellnessKey), tz, links);
  const cal = storeCalendar(store), work = workWindow(profile, date, cal);
  const kind = ` [${dayTypeText(cal(date))}${work ? `, program de lucru ${work.start}–${work.end}` : ''}]`;
  return `${WD[weekday(date)]} ${date}${kind}:${lines.length ? '\n' + lines.join('\n') : ' nimic planificat'}${conflicts.length ? `\n  ATENȚIE: ${conflicts.length} suprapuneri` : ''}`;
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

/** Activitatea simultană cerută de model (parallel_with + relation), validată. */
function parallelInput(store: Store, input: Record<string, unknown>): { other: Task; mode: 'parallel' | 'nested' } | null {
  if (!input.parallel_with) return null;
  const other = resolveTask(store, String(input.parallel_with));
  if (!other) throw new Error('Activitatea din parallel_with nu există (verifică id-ul cu get_day).');
  if (!other.start || !other.end) throw new Error(`„${other.title}” nu are oră, deci nu poate fi simultană. Întreab-o când o face.`);
  return { other, mode: input.relation === 'nested' ? 'nested' : 'parallel' };
}

/** Verifică intervalele înainte de propunere: la `nested`, una trebuie să încapă complet în cealaltă. */
function checkRelationFits(rel: { other: Task; mode: 'parallel' | 'nested' }, start: number, end: number) {
  const os = Date.parse(rel.other.start!), oe = Date.parse(rel.other.end!);
  if (start >= oe || end <= os) throw new Error(`Intervalul nu se suprapune cu „${rel.other.title}”. Verifică ora sau cere o clarificare scurtă.`);
  if (rel.mode === 'nested' && !((start >= os && end <= oe) || (os >= start && oe <= end))) {
    throw new Error(`Pentru „în interiorul activității”, intervalul trebuie să încapă complet în „${rel.other.title}”. Ajustează ora/durata sau folosește relation=parallel.`);
  }
}

function relationText(rel: { other: Task; mode: 'parallel' | 'nested' } | null) {
  if (!rel) return '';
  return rel.mode === 'nested' ? ` — integrată cu „${rel.other.title}”` : ` — în paralel cu „${rel.other.title}”`;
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
        // programul de lucru e ocupat în zilele lucrătoare, chiar dacă nu are o activitate proprie
        const slots = freeSlots([...dayTasks(store, date), ...workBusy(profile, date, storeCalendar(store))], date, tz, minutes, profile, now, 3, after);
        return { status: 'done', result: slots.length ? slots : `Nu există interval liber de ${minutes} min în ${date}.`, summary: '' };
      }
      case 'create_task': {
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const date = checkDate(input.date, 'date');
        const start = input.start_time ? checkTime(input.start_time) : null;
        const minutes = input.duration_minutes != null ? Number(input.duration_minutes) : start ? 60 : null;
        const kind = input.kind === 'event' ? 'event' : 'task';
        const rel = parallelInput(store, input);
        let startTime = start, durationMinutes = minutes;
        if (rel) {
          // fără oră: pornește odată cu activitatea principală; fără durată: cât ține aceea
          startTime = start ?? toLocalTime(rel.other.start!, tz);
          durationMinutes = input.duration_minutes != null ? Number(input.duration_minutes) : Math.round((Date.parse(rel.other.end!) - Date.parse(rel.other.start!)) / 60000);
          const s0 = localToInstant(date, startTime, tz).getTime();
          checkRelationFits(rel, s0, s0 + durationMinutes * 60000);
        }
        const draft: TaskDraft = {
          kind, title, date, startTime, durationMinutes,
          categoryId: checkCategory(store, input.category_id), isPriority: !!input.is_priority, fixed: !!input.fixed,
          deadline: input.deadline ? checkDate(input.deadline, 'deadline') : null, description: str(input.description),
        };
        if (date < toLocalDate(now, tz)) throw new Error('Data este în trecut. Verifică data.');
        const clash = startTime && durationMinutes ? overlapsWith(store, date, startTime, durationMinutes, tz).filter((x) => x.id !== rel?.other.id) : [];
        const summary = `Adaug „${title}” ${startTime ? `${WD[weekday(date)]} ${date}, ${startTime}–${toLocalTime(new Date(localToInstant(date, startTime, tz).getTime() + (durationMinutes ?? 60) * 60000), tz)}` : `${WD[weekday(date)]} ${date}, fără oră`}${draft.deadline ? `, termen ${draft.deadline}` : ''}${relationText(rel)}.`;
        if (!confirmed && (clash.length || policy(store, 'task.create_simple') === 'confirm')) {
          return { status: 'needs_confirmation', summary: clash.length ? `${summary} Se suprapune cu: ${clash.map((t) => t.title).join(', ')}.` : summary, reason: clash.length ? 'conflict' : 'policy' };
        }
        const t = await createTask(store, draft, tz, 'milo', rel ? (task) => relationOps(store, task, rel.other, rel.mode, 'day', date) : undefined);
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
        else if (freq === 'weekdays') rule = { freq: 'daytype', interval: 1, days: 'work' };
        else if (freq === 'weekend') rule = { freq: 'daytype', interval: 1, days: 'weekend' };
        else if (freq === 'free_days') rule = { freq: 'daytype', interval: 1, days: 'free' };
        else if (freq === 'weekly') {
          const wds = Array.isArray(input.weekdays) ? input.weekdays.map(Number).filter((n) => n >= 0 && n <= 6) : [weekday(startDate)];
          rule = { freq: 'weekly', interval: 1, weekdays: wds.length ? wds : [weekday(startDate)] };
        } else if (freq === 'monthly') rule = { freq: 'monthly', interval: 1, monthDay: Number(startDate.slice(8, 10)) };
        else throw new Error('freq invalid.');
        const until = input.until ? checkDate(input.until, 'until') : null;
        const rel = parallelInput(store, input);
        // ziua de referință a relației: ziua activității principale (o apariție sau o activitate unică)
        const relDate = rel ? (rel.other.recurrenceId ? startDate : toLocalDate(rel.other.start!, tz)) : startDate;
        if (rel) {
          if (!start) throw new Error('Pentru o activitate simultană am nevoie de oră (start_time). Dacă nu reiese din mesaj, întreab-o scurt.');
          const s0 = localToInstant(relDate, start, tz).getTime();
          const os = localToInstant(relDate, toLocalTime(rel.other.start!, tz), tz).getTime();
          const oe = os + (Date.parse(rel.other.end!) - Date.parse(rel.other.start!));
          checkRelationFits({ ...rel, other: { ...rel.other, start: new Date(os).toISOString(), end: new Date(oe).toISOString() } }, s0, s0 + (minutes ?? 60) * 60000);
        }
        const summary = `Adaug „${title}” ${describeRule(rule, until)}${start ? `, la ${start}` : ''}, începând cu ${startDate}${relationText(rel)}.`;
        if (!confirmed && policy(store, 'task.create_simple') === 'confirm') return { status: 'needs_confirmation', summary, reason: 'policy' };
        const e = await createRecurrence(store, {
          rule, startDate, until, timezone: tz,
          template: { kind: input.kind === 'event' ? 'event' : 'task', title, categoryId: checkCategory(store, input.category_id), isPriority: !!input.is_priority, fixed: input.kind === 'event', startTime: start, durationMinutes: minutes },
        }, 'milo', rel ? (rec) => {
          // relația se calculează pe aparițiile din ziua de referință (aceeași oră locală)
          const occ = occurrenceTask(rec, relDate);
          const other = rel.other.recurrenceId ? (resolveTask(store, `rec_${rel.other.recurrenceId}_${relDate}`) ?? rel.other) : rel.other;
          return relationOps(store, occ, other, rel.mode, 'series', relDate);
        } : undefined);
        return { status: 'done', result: 'ok', actionId: e.id, summary };
      }
      case 'move_task': {
        const t = resolveTask(store, String(input.task_id));
        if (!t) throw new Error('Activitatea nu există (verifică id-ul cu get_day).');
        const date = checkDate(input.date, 'date');
        const time = checkTime(input.start_time);
        const minutes = t.start && t.end ? Math.round((Date.parse(t.end) - Date.parse(t.start)) / 60000) : (t.estimatedMinutes ?? 60);
        const dep = t.projectId ? dependencyViolation(t, localToInstant(date, time, tz), store.all('tasks'), store.all('milestones'), tz) : null;
        if (dep) throw new Error(`${dep} Programeaz-o după ce se termină dependența.`);
        const rel = parallelInput(store, input);
        if (rel) { const s0 = localToInstant(date, time, tz).getTime(); checkRelationFits(rel, s0, s0 + minutes * 60000); }
        const clash = overlapsWith(store, date, time, minutes, tz, t.id).filter((x) => x.id !== rel?.other.id);
        const summary = `Mut „${t.title}” ${t.start ? `de la ${toLocalDate(t.start, tz)} ${toLocalTime(t.start, tz)} ` : ''}la ${WD[weekday(date)]} ${date}, ${time}${relationText(rel)}.`;
        const needs = t.fixed || t.kind === 'event' || clash.length > 0 || policy(store, 'task.move_flexible_overdue') === 'confirm';
        if (!confirmed && needs) {
          return { status: 'needs_confirmation', summary: clash.length ? `${summary} Se suprapune cu: ${clash.map((c) => c.title).join(', ')}.` : summary, reason: t.fixed || t.kind === 'event' ? 'fixed' : clash.length ? 'conflict' : 'policy' };
        }
        const e = await moveTask(store, t, date, time, tz, 'milo', rel ? (moved) => relationOps(store, moved, rel.other, rel.mode, 'day', date) : undefined);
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
      case 'set_overlap': {
        const t = resolveTask(store, String(input.task_id));
        const o = resolveTask(store, String(input.other_task_id));
        if (!t || !o) throw new Error('Activitatea nu există (verifică id-urile cu get_day).');
        if (!overlapMinutes(t, o)) throw new Error(`„${t.title}” și „${o.title}” nu se suprapun.`);
        const mode = (['parallel', 'nested', 'conflict'].includes(String(input.relation)) ? input.relation : 'parallel') as OverlapMode;
        const scope: RelationScope = input.scope === 'series' ? 'series' : 'day';
        const date = toLocalDate(t.start!, tz);
        const primary = mode === 'nested' ? containerOf(t, o) : null;
        if (mode === 'nested' && !primary) throw new Error('Pentru „în interiorul activității”, una trebuie să încapă complet în cealaltă.');
        const inner = primary ? (primary.id === t.id ? o : t) : null;
        const what = mode === 'parallel' ? `„${t.title}” și „${o.title}” în paralel` : mode === 'nested' ? `„${inner!.title}” în interiorul „${primary!.title}”` : `păstrez conflictul dintre „${t.title}” și „${o.title}”`;
        const summary = `Afișez ${what}${(t.recurrenceId || o.recurrenceId) ? (scope === 'series' ? ', pentru toate aparițiile viitoare' : ', doar pe ' + date) : ''}.`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'policy' };
        const e = await setRelation(store, t, o, mode, scope, date, primary, 'milo');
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
      case 'get_project': {
        requireAccess(store, 'projects');
        const p = store.get('projects', String(input.project_id));
        if (!p || p.deletedAt) throw new Error('Proiectul nu există.');
        return { status: 'done', result: describeProject(store, p.id, profile, now), summary: '' };
      }
      case 'create_project_plan': {
        requireAccess(store, 'projects');
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const rawMs = Array.isArray(input.milestones) ? input.milestones as Record<string, unknown>[] : [];
        if (!rawMs.length) throw new Error('Un plan are nevoie de cel puțin un grup de sarcini.');
        const plan: ProjectPlan = {
          title, purpose: str(input.purpose),
          startDate: input.start_date ? checkDate(input.start_date, 'start_date') : toLocalDate(now, tz),
          deadline: input.deadline ? checkDate(input.deadline, 'deadline') : null,
          categoryId: checkCategory(store, input.category_id),
          milestones: rawMs.map((m) => ({
            title: str(m.title) ?? '',
            dueDate: m.due_date ? checkDate(m.due_date, 'due_date') : null,
            dependsOnPrevious: !!m.depends_on_previous,
            tasks: (Array.isArray(m.tasks) ? m.tasks as Record<string, unknown>[] : []).map((t) => ({
              title: str(t.title) ?? '', estimatedMinutes: t.estimated_minutes != null ? Number(t.estimated_minutes) : null, sequential: !!t.sequential,
            })),
          })),
        };
        const err = validateProject(plan);
        if (err) throw new Error(err);
        if (plan.deadline && plan.deadline < toLocalDate(now, tz)) throw new Error('Termenul este în trecut.');
        const goal = input.goal_id ? store.get('goals', String(input.goal_id)) : undefined;
        if (input.goal_id && !goal) throw new Error('Obiectivul nu există.');
        const nTasks = plan.milestones.reduce((n, m) => n + m.tasks.length, 0);
        const effort = plan.milestones.reduce((n, m) => n + m.tasks.reduce((k, t) => k + (t.estimatedMinutes ?? 30), 0), 0);
        let fit = '';
        if (plan.deadline) {
          const cap = capacityUntil(store, profile, toLocalDate(now, tz), plan.deadline);
          fit = effort > cap
            ? ` ATENȚIE: efortul estimat (${formatDuration(effort)}) depășește timpul liber până la termen (~${Math.round(cap / 60)}h).`
            : ` Efort estimat ${formatDuration(effort)}; timp liber până la termen ~${Math.round(cap / 60)}h.`;
        }
        const summary = `Creez proiectul „${title}”${plan.deadline ? ` (termen ${plan.deadline})` : ''}: ${plan.milestones.length} grupuri (${plan.milestones.map((m) => m.title).join(', ')}), ${nTasks} sarcini neprogramate${goal ? `, legat de obiectivul „${goal.title}”` : ''}.${fit}`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'plan' };
        const p = await createProjectPlan(store, plan, 'milo');
        if (goal) await linkToGoal(store, goal, 'project', p.id, 1, 'milo');
        return { status: 'done', result: { project_id: p.id, details: describeProject(store, p.id, profile, now) }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'add_project_task': {
        requireAccess(store, 'projects');
        const p = store.get('projects', String(input.project_id));
        if (!p || p.deletedAt) throw new Error('Proiectul nu există.');
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const milestoneId = str(input.milestone_id) ?? null;
        if (milestoneId && store.get('milestones', milestoneId)?.projectId !== p.id) throw new Error('Grupul nu aparține proiectului.');
        const deps = Array.isArray(input.depends_on) ? input.depends_on.map(String) : [];
        for (const d of deps) if (!store.get('tasks', d)) throw new Error(`Sarcina ${d} nu există.`);
        const summary = `Adaug în „${p.title}”: „${title}”${input.estimated_minutes ? ` (~${formatDuration(Number(input.estimated_minutes))})` : ''}.`;
        if (!confirmed && policy(store, 'task.create_simple') === 'confirm') return { status: 'needs_confirmation', summary, reason: 'policy' };
        const t = await addProjectTask(store, p, { title, milestoneId, estimatedMinutes: input.estimated_minutes != null ? Number(input.estimated_minutes) : null, dependsOn: deps }, 'milo');
        return { status: 'done', result: { task_id: t.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'update_project': {
        requireAccess(store, 'projects');
        const p = store.get('projects', String(input.project_id));
        if (!p || p.deletedAt) throw new Error('Proiectul nu există.');
        const changes: Record<string, unknown> = {};
        if (input.title !== undefined) changes.title = str(input.title) ?? p.title;
        if (input.purpose !== undefined) changes.purpose = str(input.purpose);
        let big = false;
        if (input.deadline !== undefined) {
          const nd = input.deadline === '' || input.deadline === null ? null : checkDate(input.deadline, 'deadline');
          if (nd !== (p.deadline ?? null)) { changes.deadline = nd; big = true; }
        }
        const status = input.status ? String(input.status) as typeof p.status : undefined;
        if (status && status !== p.status) big = true;
        const summary = `Modific proiectul „${p.title}”${'deadline' in changes ? ` — termen nou: ${changes.deadline ?? 'fără termen'}` : ''}${status && status !== p.status ? ` — status: ${status}` : ''}.`;
        if (!confirmed && big) return { status: 'needs_confirmation', summary, reason: 'deadline' };
        let e;
        if (Object.keys(changes).length) e = await updateProject(store, p, changes, 'milo');
        if (status && status !== p.status) e = await setProjectStatus(store, store.get('projects', p.id)!, status, 'milo');
        return { status: 'done', result: 'ok', actionId: e?.id, summary };
      }
      case 'get_goal': {
        requireAccess(store, 'goals');
        const g = store.get('goals', String(input.goal_id));
        if (!g || g.deletedAt) throw new Error('Obiectivul nu există.');
        return { status: 'done', result: describeGoal(store, g.id, tz), summary: '' };
      }
      case 'create_goal': {
        requireAccess(store, 'goals');
        const d: GoalDraft = {
          title: str(input.title) ?? '', description: str(input.description), category: str(input.category) ?? 'Altele',
          period: (['year', 'quarter', 'month', 'ongoing'].includes(String(input.period)) ? input.period : 'ongoing') as GoalDraft['period'],
          measure: (['percent', 'savings', 'milestones', 'frequency', 'qualitative'].includes(String(input.measure)) ? input.measure : 'qualitative') as GoalMeasure,
          target: input.target != null ? Number(input.target) : null,
        };
        d.unit = d.measure === 'savings' ? 'RON' : d.measure === 'frequency' ? 'ori' : null;
        const err = validateGoal(d);
        if (err) throw new Error(err);
        const summary = `Creez obiectivul „${d.title}” (${d.category}, ${MEASURE_LABEL[d.measure].toLowerCase()}${d.target ? `, țintă ${d.target}` : ''}).`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'goal' };
        const g = await createGoal(store, d, toLocalDate(now, tz), 'milo');
        return { status: 'done', result: { goal_id: g.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'update_goal': {
        requireAccess(store, 'goals');
        const g = store.get('goals', String(input.goal_id));
        if (!g || g.deletedAt) throw new Error('Obiectivul nu există.');
        const parts: string[] = [];
        let big = false;
        if (input.current != null) parts.push(`progres: ${Number(input.current)}`);
        const cp = input.checkpoint_id ? (g.checkpoints ?? []).find((c) => c.id === String(input.checkpoint_id)) : undefined;
        if (input.checkpoint_id && !cp) throw new Error('Etapa nu există în acest obiectiv.');
        if (cp) parts.push(`etapa „${cp.title}” ${cp.done ? 'redeschisă' : 'bifată'}`);
        if (input.target != null && Number(input.target) !== g.target) { parts.push(`țintă nouă: ${Number(input.target)}`); big = true; }
        if (input.status && input.status !== g.status) { parts.push(`status: ${String(input.status)}`); big = true; }
        const proj = input.link_project_id ? store.get('projects', String(input.link_project_id)) : undefined;
        if (input.link_project_id && !proj) throw new Error('Proiectul nu există.');
        if (proj) { parts.push(`leg proiectul „${proj.title}”`); big = true; }
        if (!parts.length) throw new Error('Nimic de modificat.');
        const summary = `Actualizez obiectivul „${g.title}”: ${parts.join('; ')}.`;
        if (!confirmed && (big || policy(store, 'goal.change') === 'never')) return { status: 'needs_confirmation', summary, reason: 'goal' };
        let e;
        if (input.current != null) e = await setGoalCurrent(store, store.get('goals', g.id)!, Number(input.current), 'milo');
        if (cp) e = await toggleCheckpoint(store, store.get('goals', g.id)!, cp.id);
        if (input.target != null && Number(input.target) !== g.target) e = await updateGoal(store, store.get('goals', g.id)!, { target: Number(input.target) }, 'milo');
        if (input.status && input.status !== g.status) e = await setGoalStatus(store, store.get('goals', g.id)!, String(input.status) as typeof g.status, undefined, 'milo');
        if (proj) await linkToGoal(store, store.get('goals', g.id)!, 'project', proj.id, 1, 'milo');
        return { status: 'done', result: 'ok', actionId: (e as { id?: string } | undefined)?.id ?? store.history(1)[0]?.id, summary };
      }
      case 'get_habits': {
        requireAccess(store, 'habits');
        const date = input.date ? checkDate(input.date, 'date') : toLocalDate(now, tz);
        return { status: 'done', result: describeHabits(store, date, profile, now), summary: '' };
      }
      case 'log_habit': {
        requireAccess(store, 'habits');
        const h = store.get('habits', String(input.habit_id));
        if (!h || h.deletedAt) throw new Error('Obiceiul nu există (verifică id-ul cu get_habits).');
        const today = toLocalDate(now, tz);
        const date = input.date ? checkDate(input.date, 'date') : today;
        if (date > today) throw new Error('Nu se înregistrează zile din viitor.');
        const action = String(input.action);
        const v = input.value != null ? Number(input.value) : NaN;
        let e;
        let what = '';
        if (action === 'add') {
          if (!Number.isFinite(v)) throw new Error('value lipsește.');
          e = await addToHabit(store, h, date, v, 'milo'); what = `+${v}${h.unit ? ' ' + h.unit : ''}`;
        } else if (action === 'set') {
          if (!Number.isFinite(v)) throw new Error('value lipsește.');
          e = await setHabitValue(store, h, date, v, 'milo'); what = `${v}${h.unit ? ' ' + h.unit : ''}`;
        } else if (action === 'success') {
          e = await confirmSuccess(store, h, date, 'milo'); what = 'zi reușită';
        } else if (action === 'missed') {
          e = await markMissed(store, h, date, 'milo'); what = 'nerealizat';
        } else {
          if (h.type === 'quantity' || h.type === 'duration') {
            if (!h.target) throw new Error('Obiceiul nu are țintă.');
            e = await setHabitValue(store, h, date, Math.max(h.target, store.all('habitLogs').find((l) => l.habitId === h.id && l.date === date && !l.deletedAt)?.value ?? 0), 'milo');
          } else if (dayState(h, date, store.all('habitLogs'), today) === 'done') {
            return { status: 'done', result: 'Era deja bifat.', summary: '' };
          } else e = await toggleHabit(store, h, date, 'milo');
          what = 'realizat';
        }
        return { status: 'done', result: describeHabits(store, date, profile, now), actionId: e?.id, summary: `${h.title}: ${what}${date !== today ? ` (${date})` : ''}.` };
      }
      case 'create_habit': {
        requireAccess(store, 'habits');
        const type = String(input.type) as HabitDraft['type'];
        const weekdays = Array.isArray(input.weekdays) ? input.weekdays.map(Number).filter((n) => n >= 0 && n <= 6) : [];
        const times = Array.isArray(input.reminder_times) ? input.reminder_times.map((t) => checkTime(t)) : [];
        const d: HabitDraft = {
          title: str(input.title) ?? '', type, color: 'sea', icon: ({ quantity: 'droplet', duration: 'book', frequency: 'dumbbell', limit: 'coffee', quit: 'ban' } as Record<string, string>)[type] ?? 'sparkles',
          target: input.target != null ? Number(input.target) : null, unit: str(input.unit) ?? (type === 'duration' ? 'min' : null),
          quickAdd: input.quick_add != null ? Number(input.quick_add) : type === 'quantity' ? 250 : type === 'duration' ? 5 : null,
          frequency: type === 'frequency' ? { kind: 'per_week', times: Number(input.times_per_week ?? 3) } : weekdays.length ? { kind: 'weekdays', days: weekdays } : { kind: 'daily' },
          reminderTimes: times, goalId: str(input.goal_id) ?? null,
        };
        const err = validateHabit(d);
        if (err) throw new Error(err);
        const summary = `Creez obiceiul „${d.title}” (${type}${d.target ? `, țintă ${d.target}${d.unit ? ' ' + d.unit : ''}` : ''}${times.length ? `, remindere ${times.join(', ')}` : ''}).`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'habit' };
        const h = await createHabit(store, d, toLocalDate(now, tz), 'milo');
        return { status: 'done', result: { habit_id: h.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'create_routine': {
        requireAccess(store, 'habits');
        const steps = (Array.isArray(input.steps) ? input.steps as Record<string, unknown>[] : []).map((x) => ({ title: str(x.title) ?? '', minutes: Number(x.minutes ?? 5) }));
        const startTime = input.start_time ? checkTime(input.start_time) : null;
        const weekdays = Array.isArray(input.weekdays) && input.weekdays.length ? input.weekdays.map(Number) : [0, 1, 2, 3, 4, 5, 6];
        const draft = { title: str(input.title) ?? '', timeOfDay: (['morning', 'evening', 'custom'].includes(String(input.time_of_day)) ? input.time_of_day : 'custom') as 'morning', steps, startTime, weekdays };
        const total = routineMinutes(draft as never);
        const summary = `Creez rutina „${draft.title}”: ${steps.map((x) => `${x.title} (${x.minutes} min)`).join(', ')} — ${total} min${startTime ? `, în planner la ${startTime}` : ''}.`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'routine' };
        const r = await createRoutine(store, draft, toLocalDate(now, tz), tz, 'milo');
        return { status: 'done', result: { routine_id: r.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'search_data': {
        const q = str(input.query);
        if (!q) throw new Error('query lipsește.');
        const acc = store.all('permissions')[0]?.aiAccess;
        const res = searchAll(store, q, { tz, access: { projects: acc?.projects, goals: acc?.goals, habits: acc?.habits, notes: acc?.notes, inbox: acc?.inbox, shopping: acc?.shopping }, limit: 15 });
        if (!res.length) return { status: 'done', result: `Nimic găsit pentru „${q}”.`, summary: '' };
        return { status: 'done', result: res.map((r) => `[${SOURCE_LABEL[r.source]}${r.date ? ' · ' + r.date : ''}] ${r.title}${r.snippet ? ' — ' + r.snippet : ''}`).join('\n'), summary: '' };
      }
      case 'add_to_inbox': {
        if (store.all('permissions')[0]?.aiAccess.inbox === false) throw new Error('Nu ai acces la Inbox.');
        const text = str(input.text);
        if (!text) throw new Error('text lipsește.');
        const it = await capture(store, text, 'conversation', 'milo');
        return { status: 'done', result: { inbox_id: it.id }, actionId: store.history(1)[0]?.id, summary: `Pus în Inbox: „${text.slice(0, 80)}”.` };
      }
      case 'create_note': {
        if (store.all('permissions')[0]?.aiAccess.notes === false) throw new Error('Nu ai acces la notițe.');
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const projectId = str(input.project_id) ?? null;
        const goalId = str(input.goal_id) ?? null;
        if (projectId && !store.get('projects', projectId)) throw new Error('Proiectul nu există.');
        if (goalId && !store.get('goals', goalId)) throw new Error('Obiectivul nu există.');
        const checklist = Array.isArray(input.checklist) ? input.checklist.map((t) => ({ id: newId(), text: String(t).slice(0, 200), done: false })).filter((c) => c.text.trim()) : [];
        const summary = `Notiță nouă: „${title}”${checklist.length ? ` (${checklist.length} elemente)` : ''}.`;
        if (!confirmed && policy(store, 'task.create_simple') === 'confirm') return { status: 'needs_confirmation', summary, reason: 'policy' };
        const n = await createNote(store, { title, body: str(input.body) ?? '', tags: Array.isArray(input.tags) ? input.tags.map(String) : [], projectId, goalId, checklist }, 'milo');
        return { status: 'done', result: { note_id: n.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'get_finance': {
        requireAccess(store, 'finance');
        const month = typeof input.month === 'string' && /^\d{4}-\d{2}$/.test(input.month) ? input.month : toLocalDate(now, tz).slice(0, 7);
        return { status: 'done', result: describeFinance(store, month, toLocalDate(now, tz)), summary: '' };
      }
      case 'add_transaction': {
        requireAccess(store, 'finance');
        const type = String(input.type) as 'expense' | 'income' | 'transfer';
        if (!['expense', 'income', 'transfer'].includes(type)) throw new Error('type invalid.');
        const amount = Math.round(Number(input.amount) * 100);
        const date = input.date ? checkDate(input.date, 'date') : toLocalDate(now, tz);
        if (date > toLocalDate(now, tz)) throw new Error('Nu înregistrez tranzacții viitoare — pentru plăți viitoare folosește add_obligation.');
        const cat = str(input.category_id);
        if (cat && !store.get('financeCategories', cat)) throw new Error('Categoria financiară nu există (vezi get_finance).');
        const d = { type, amountMinor: amount, accountId: String(input.account_id), toAccountId: str(input.to_account_id) ?? null, date, categoryId: cat, merchant: str(input.merchant), note: str(input.note) };
        const err = validateTx(store, d);
        if (err) throw new Error(err);
        const t = await addTransaction(store, d, 'milo');
        return { status: 'done', result: { transaction_id: t.id }, actionId: t.actionId, summary: `${txTypeLabel(type)}: ${fmtMoney(amount)}${d.merchant ? ` · ${d.merchant}` : ''} (${date}).` };
      }
      case 'add_obligation': {
        requireAccess(store, 'finance');
        const title = str(input.title);
        if (!title) throw new Error('Titlul lipsește.');
        const amount = Math.round(Number(input.amount) * 100);
        if (!(amount > 0)) throw new Error('Suma lipsește.');
        const due = checkDate(input.due_date, 'due_date');
        const rec = ['monthly', 'quarterly', 'yearly'].includes(String(input.recurrence)) ? String(input.recurrence) as 'monthly' : null;
        const dir = input.direction === 'in' ? 'in' : 'out';
        const summary = `${dir === 'in' ? 'Venit așteptat' : 'Obligație'}: „${title}”, ${fmtMoney(amount)}, ${dir === 'in' ? 'pe' : 'scadentă pe'} ${due}${rec ? `, ${({ monthly: 'lunar', quarterly: 'trimestrial', yearly: 'anual' })[rec]}` : ''}.`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'finance' };
        const o = await createObligation(store, { title, amountMinor: amount, dueDate: due, recurrenceRule: rec, direction: dir, categoryId: str(input.category_id), variable: !!input.variable }, 'milo');
        return { status: 'done', result: { obligation_id: o.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'settle_obligation': {
        requireAccess(store, 'finance');
        const o = store.get('obligations', String(input.obligation_id));
        if (!o || o.deletedAt) throw new Error('Obligația nu există.');
        const acc = store.get('accounts', String(input.account_id));
        if (!acc) throw new Error('Contul nu există.');
        const amount = input.amount != null ? Math.round(Number(input.amount) * 100) : o.amountMinor;
        const summary = `${o.direction === 'in' ? 'Încasat' : 'Plătit'}: „${o.title}”, ${fmtMoney(amount)}, ${o.direction === 'in' ? 'în' : 'din'} ${acc.name}.`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'finance' };
        const r = await settleObligation(store, o, { accountId: acc.id, amountMinor: amount, date: toLocalDate(now, tz) }, 'milo');
        return { status: 'done', result: 'ok', actionId: r.entry.id, summary };
      }
      case 'set_budget': {
        requireAccess(store, 'finance');
        const cat = store.get('financeCategories', String(input.category_id));
        if (!cat) throw new Error('Categoria nu există.');
        const month = typeof input.month === 'string' && /^\d{4}-\d{2}$/.test(input.month) ? input.month : toLocalDate(now, tz).slice(0, 7);
        const amount = Math.round(Number(input.amount) * 100);
        const summary = amount > 0 ? `Buget ${cat.name} pentru ${month}: ${fmtMoney(amount)}.` : `Scot bugetul pentru ${cat.name} (${month}).`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'budget' };
        const e = await setBudget(store, cat.id, month, amount > 0 ? amount : null, 'milo');
        return { status: 'done', result: 'ok', actionId: e?.id, summary };
      }
      case 'add_to_shopping': {
        if (store.all('permissions')[0]?.aiAccess.shopping === false) throw new Error('Nu ai acces la Shopping.');
        const raw = Array.isArray(input.items) ? input.items as Record<string, unknown>[] : [];
        const drafts = raw.map((x) => ({
          name: String(x.name ?? '').trim().slice(0, 80), quantity: typeof x.quantity === 'number' && x.quantity > 0 ? x.quantity : null, unit: str(x.unit) ?? null,
          estimatedPriceMinor: typeof x.estimated_price === 'number' && x.estimated_price >= 0 ? Math.round(x.estimated_price * 100) : null, origin: { type: 'conversation' as const },
        })).filter((d) => d.name);
        if (!drafts.length) throw new Error('Niciun produs.');
        const listId = str(input.list_id);
        const list = listId ? store.get('shoppingLists', listId) : await defaultList(store);
        if (!list || list.deletedAt) throw new Error('Lista nu există.');
        const summary = `În „${list.title}”: ${drafts.map((d) => `${d.name}${d.quantity ? ` ${d.quantity}${d.unit ? ' ' + d.unit : ''}` : ''}`).join(', ')}.`;
        if (!confirmed && policy(store, 'shopping.add_item') === 'confirm') return { status: 'needs_confirmation', summary, reason: 'policy' };
        const r = await addItems(store, list.id, drafts, 'milo');
        return { status: 'done', result: { added: r.added, merged: r.merged }, actionId: r.entry.id, summary };
      }
      case 'get_shopping': {
        if (store.all('permissions')[0]?.aiAccess.shopping === false) throw new Error('Nu ai acces la Shopping.');
        const lists = activeLists(store.all('shoppingLists'));
        if (!lists.length) return { status: 'done', result: 'Nicio listă de cumpărături.', summary: '' };
        const lines = lists.map((l) => {
          const its = listItems(store.all('shoppingItems'), l.id);
          const t = listTotals(its);
          return `LISTA [${l.id}] „${l.title}”${l.store ? ` (${l.store})` : ''}: ${t.done}/${t.total} bifate, estimat ${fmtMoney(t.estimated)} (${t.priced} cu preț)\n` + its.map((i) => `  ${i.checked ? '✓' : '○'} ${i.name}${fmtQty(i) ? ' ' + fmtQty(i) : ''}${i.estimatedPriceMinor != null ? ` ~${fmtMoney(i.estimatedPriceMinor)}` : ''}`).join('\n');
        });
        const food = store.all('financeCategories').find((c) => c.name === 'Alimente');
        const bs = food ? budgetStatus(store.all('budgets'), store.all('transactions'), store.all('obligations'), toLocalDate(now, tz).slice(0, 7)).find((b) => b.categoryId === food.id) : undefined;
        return { status: 'done', result: lines.join('\n') + (bs ? `\nBuget Alimente: cheltuit ${fmtMoney(bs.spent)} din ${fmtMoney(bs.limit)}.` : '\nFără buget pentru Alimente.'), summary: '' };
      }
      case 'get_kitchen': {
        if (store.all('permissions')[0]?.aiAccess.kitchen === false) throw new Error('Nu ai acces la My kitchen.');
        return { status: 'done', result: describeKitchen(store, profile, now), summary: '' };
      }
      case 'plan_meal': {
        if (store.all('permissions')[0]?.aiAccess.kitchen === false) throw new Error('Nu ai acces la My kitchen.');
        const date = checkDate(input.date, 'date');
        if (date < toLocalDate(now, tz)) throw new Error('Data e în trecut.');
        const recipeId = str(input.recipe_id) ?? null;
        const r = recipeId ? store.get('recipes', recipeId) : undefined;
        if (recipeId && (!r || r.deletedAt)) throw new Error('Rețeta nu există (vezi get_kitchen).');
        const servings = Math.round(Number(input.servings));
        const cookAt = input.cook_at ? checkTime(input.cook_at) : null;
        const title = r?.title ?? str(input.title) ?? '';
        if (!title) throw new Error('Lipsește rețeta sau titlul.');
        const clash = cookAt ? overlapsWith(store, date, cookAt, Math.max(15, r ? recipeMinutes(r) || 45 : 45), tz) : [];
        const summary = `Meniu ${WD[weekday(date)]} ${date}, ${String(input.meal)}: ${title} (${servings} porții)${input.add_missing_to_shopping ? '; lipsurile în Shopping' : ''}${cookAt ? `; gătit la ${cookAt} în Planner` : ''}.${clash.length ? ` Se suprapune cu: ${clash.map((t) => t.title).join(', ')}.` : ''}`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: clash.length ? 'conflict' : 'meal' };
        const res = await planMeal(store, { date, meal: String(input.meal), recipeId, title: recipeId ? undefined : title, servings }, { addMissing: !!input.add_missing_to_shopping && !!r, cookAt, tz }, 'milo');
        return { status: 'done', result: { meal_id: res.meal.id, shopping_added: res.added, shopping_merged: res.merged }, actionId: res.entry.id, summary };
      }
      case 'create_recipe': {
        if (store.all('permissions')[0]?.aiAccess.kitchen === false) throw new Error('Nu ai acces la My kitchen.');
        const ingredients = (Array.isArray(input.ingredients) ? input.ingredients : []).map((x) => parseIngredient(String(x))).filter((i) => i.name);
        const steps = (Array.isArray(input.steps) ? input.steps : []).map(String);
        const d = { title: str(input.title) ?? '', servings: Number(input.servings) || 2, ingredients, steps, prepMinutes: input.prep_minutes ? Number(input.prep_minutes) : undefined, cookMinutes: input.cook_minutes ? Number(input.cook_minutes) : undefined, estimatedCostMinor: input.estimated_cost != null ? Math.round(Number(input.estimated_cost) * 100) : null, tags: Array.isArray(input.tags) ? input.tags.map(String) : [] };
        const summary = `Salvez rețeta „${d.title}” (${d.servings} porții, ${ingredients.length} ingrediente, ${steps.length} pași).`;
        if (!confirmed) return { status: 'needs_confirmation', summary, reason: 'recipe' };
        const r = await createRecipe(store, d, 'milo');
        return { status: 'done', result: { recipe_id: r.id }, actionId: store.history(1)[0]?.id, summary };
      }
      case 'get_cycle': {
        if (store.all('permissions')[0]?.aiAccess.cycle !== true) throw new Error('Nu ai acces la datele ciclului. Ea îl poate da din My cycle › Confidențialitate.');
        const today = toLocalDate(now, tz);
        const recs = store.all('cycleRecords');
        const t = cycleToday(recs, today, cycleSettings(store));
        const p = predictNext(recs);
        const last = store.all('symptomLogs').filter((l) => !l.deletedAt).sort((a, b) => b.date.localeCompare(a.date))[0];
        return { status: 'done', result: `Ziua ciclului: ${t.cycleDay ?? 'necunoscută'}; faza (orientativă, nu diagnostic): ${t.phase}; ${p ? `următoarea estimată ${p.next} (${p.earliest}–${p.latest})` : 'fără estimare'}; ultimul check-in: ${last ? `${last.date}${last.energy ? `, energie ${last.energy}/5` : ''}${last.symptoms.length ? `, ${last.symptoms.map((x) => x.name).join(', ')}` : ''}` : 'niciunul'}. Nu presupune scăderea productivității după fază.`, summary: '' };
      }
      case 'log_cycle_day': {
        if (store.all('permissions')[0]?.aiAccess.cycle !== true) throw new Error('Nu ai acces la datele ciclului.');
        const sym = (Array.isArray(input.symptoms) ? input.symptoms.map(String) : []).filter((x) => SYMPTOMS.includes(x)).map((name) => ({ name }));
        const energy = input.energy != null ? Math.min(5, Math.max(1, Math.round(Number(input.energy)))) as 1 : undefined;
        const flow = ['none', 'light', 'moderate', 'heavy', 'spotting'].includes(String(input.flow)) ? String(input.flow) as 'none' : undefined;
        await saveDayLog(store, toLocalDate(now, tz), { ...(energy ? { energy } : {}), ...(sym.length ? { symptoms: sym } : {}), ...(flow ? { flow } : {}), ...(str(input.note) ? { note: str(input.note) } : {}) });
        return { status: 'done', result: 'ok', actionId: store.history(1)[0]?.id, summary: 'Am notat check-in-ul de azi (privat).' };
      }
      default:
        return { status: 'error', message: `Instrument necunoscut: ${name}` };
    }
  } catch (err) {
    return { status: 'error', message: (err as Error).message };
  }
}

/* ---------- Proiecte și obiective ---------- */

function requireAccess(store: Store, module: 'projects' | 'goals' | 'habits' | 'finance') {
  const p = store.all('permissions')[0];
  if (p && p.aiAccess[module] === false) throw new Error(`Utilizatoarea nu ți-a dat acces la ${({ projects: 'proiecte', goals: 'obiective', habits: 'obiceiuri', finance: 'finanțe' })[module]}.`);
}

function hasAccess(store: Store, module: 'projects' | 'goals' | 'habits' | 'finance') {
  return store.all('permissions')[0]?.aiAccess[module] !== false;
}

/** Timpul liber real (din program) între două zile, inclusiv. Max. 120 de zile. */
function capacityUntil(store: Store, profile: UserProfile, from: LocalDate, to: LocalDate) {
  const tasks = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), from, to, storeCalendar(store));
  const blocks = store.all('scheduleBlocks');
  const cal = storeCalendar(store);
  let sum = 0;
  for (let i = 0, d = from; d <= to && i < 120; i++, d = addDays(d, 1)) sum += dayIndicators(tasks, blocks, d, profile, workWindow(profile, d, cal)).freeMinutes;
  return sum;
}

function freeFn(store: Store, profile: UserProfile, now: Date) {
  const today = toLocalDate(now, profile.timezone);
  const tasks = tasksWithOccurrences(store.all('tasks'), store.all('recurrences'), today, addDays(today, 120), storeCalendar(store));
  const blocks = store.all('scheduleBlocks');
  const cal = storeCalendar(store);
  return (d: LocalDate) => dayIndicators(tasks, blocks, d, profile, workWindow(profile, d, cal)).freeMinutes;
}

const pct = (x: number | null) => (x == null ? 'fără date' : `${Math.round(x * 100)}%`);

export function describeProject(store: Store, id: ID, profile: UserProfile, now: Date): string {
  const tz = profile.timezone;
  const p = store.get('projects', id)!;
  const ms = projectMilestones(store.all('milestones'), id);
  const all = store.all('tasks');
  const tks = projectTasks(all, id);
  const prog = computeProgress(p, store.all('milestones'), all);
  const h = projectHealth(p, store.all('milestones'), all, now, tz, p.status === 'active' ? freeFn(store, profile, now) : undefined);
  const next = p.status === 'active' ? nextStep(p, store.all('milestones'), all, { today: toLocalDate(now, tz), tz }) : null;
  const lines = [
    `PROIECT [${p.id}] „${p.title}” · status=${p.status}${p.deadline ? ` · termen ${p.deadline}` : ' · fără termen'}${p.purpose ? ` · scop: ${p.purpose}` : ''}`,
    `Progres ${pct(prog.fraction)} (${prog.tasksDone}/${prog.tasksTotal} sarcini finalizate). ${h.label}`,
    h.capacityMinutes != null ? `Efort rămas ${formatDuration(h.remainingMinutes)}; timp liber până la termen ~${Math.round(h.capacityMinutes / 60)}h; ritm necesar ~${formatDuration(h.minutesPerDay ?? 0)}/zi.` : '',
    h.risks.length ? `Riscuri: ${h.risks.join(' ')}` : '',
    next ? `Următorul pas: [${next.id}] „${next.title}”` : '',
    ...ms.map((m) => {
      const st = prog.stages.find((x) => x.milestoneId === m.id);
      const deps = m.dependsOn.map((d) => ms.find((x) => x.id === d)?.title).filter(Boolean);
      return `GRUP [${m.id}] „${m.title}”${m.dueDate ? ` · până pe ${m.dueDate}` : ''} · ${pct(st?.fraction ?? null)}${deps.length ? ` · după: ${deps.join(', ')}` : ''}`;
    }),
    ...tks.map((t) => {
      const b = t.status !== 'done' ? blockersFor(t, all, store.all('milestones')) : [];
      const m = ms.find((x) => x.id === t.milestoneId);
      const when = t.start ? `programată ${toLocalDate(t.start, tz)} ${toLocalTime(t.start, tz)}` : t.allDayDate ? `în ziua ${t.allDayDate}` : 'neprogramată';
      return `  SARCINĂ [${t.id}] „${t.title}”${m ? ` (${m.title})` : ''} · ~${formatDuration(taskEffort(t))} · status=${t.status} · ${when}${b.length ? ` · BLOCATĂ de: ${b.map((x) => x.title).join(', ')}` : ''}`;
    }),
  ];
  return lines.filter(Boolean).join('\n');
}

export function describeGoal(store: Store, id: ID, tz: string): string {
  const g = store.get('goals', id)!;
  const data = { links: store.all('goalLinks'), projects: store.all('projects'), milestones: store.all('milestones'), tasks: store.all('tasks'), habits: store.all('habits'), habitLogs: store.all('habitLogs'), today: toLocalDate(new Date(), tz) };
  const pr = goalProgress(g, data, tz);
  return [
    `OBIECTIV [${g.id}] „${g.title}” · ${g.category} · perioadă ${g.period}${g.periodStart ? ` (${g.periodStart}–${g.periodEnd})` : ''} · status=${g.status} · măsură ${g.measure}${g.target != null ? ` · țintă ${g.target}${g.unit ? ' ' + g.unit : ''}` : ''}`,
    `Progres: ${pr.label}. Formula: ${pr.formula}`,
    ...pr.contributions.map((c) => `  ${c.type} [${c.id}] „${c.title}” · pondere ${c.weight} · ${pct(c.fraction)}`),
    ...(g.checkpoints ?? []).map((c) => `  etapă [${c.id}] „${c.title}” · ${c.done ? 'atinsă' : 'neatinsă'}`),
    ...(g.reviews ?? []).slice(-3).map((r) => `  revizuire ${r.date}: intenție „${r.intention}” → rezultat „${r.result}”`),
  ].join('\n');
}

export function describeFinance(store: Store, month: string, today: LocalDate): string {
  const accounts = store.all('accounts');
  const txs = store.all('transactions');
  const obl = store.all('obligations');
  const cats = store.all('financeCategories').filter((c) => !c.deletedAt);
  const b = balances(accounts, txs);
  const after = afterObligations(b, obl, today);
  const sum = monthSummary(txs, month);
  const bs = budgetStatus(store.all('budgets'), txs, obl, month);
  return [
    `FINANȚE (lei; evidență manuală, nu sold bancar în timp real):`,
    `Conturi: ${b.byAccount.map((x) => `[${x.account.id}] ${x.account.name} (${x.account.type}) ${fmtMoney(x.balance)}`).join('; ') || 'niciunul'}`,
    `Disponibil ${fmtMoney(b.available)}; după obligațiile până la final de lună ${fmtMoney(after.remaining)} (estimare).${b.vouchers ? ` Tichete ${fmtMoney(b.vouchers)}.` : ''}${b.savings ? ` Economii ${fmtMoney(b.savings)}.` : ''}`,
    `${month}: venituri ${fmtMoney(sum.income)}, cheltuieli ${fmtMoney(sum.expense)}. Pe categorii: ${sum.byCategory.map((c) => `${categoryName(cats, c.categoryId)} ${fmtMoney(c.amount)}`).join(', ') || '—'}`,
    `Bugete ${month}: ${bs.map((x) => `${categoryName(cats, x.categoryId)} ${fmtMoney(x.spent)}/${fmtMoney(x.limit)} (${x.level})`).join('; ') || 'niciunul'}`,
    `Obligații următoare 30 zile: ${upcomingObligations(obl, today, 30).map((o) => `[${o.id}] ${o.title} ${fmtMoney(o.amountMinor)} ${o.direction === 'in' ? 'încasare' : 'scadent'} ${o.dueDate}`).join('; ') || 'niciuna'}`,
    `Categorii financiare: ${cats.map((c) => `${c.id}: ${c.name} (${c.kind === 'income' ? 'venit' : 'cheltuială'})`).join('; ')}`,
  ].join('\n');
}

export function describeKitchen(store: Store, profile: UserProfile, now: Date): string {
  const k = kitchenProfile(profile);
  const today = toLocalDate(now, profile.timezone);
  const recipes = store.all('recipes').filter((r) => !r.deletedAt);
  const meals = weekMeals(store.all('mealPlans'), today, addDays(today, 6));
  const inv = store.all('inventory').filter((x) => !x.deletedAt);
  return [
    `PROFIL ALIMENTAR: ${k.people} persoane; mese: ${k.meals.join(', ')}; evită: ${k.exclusions.join(', ') || '—'}; îi place: ${k.preferences.join(', ') || '—'}; ALERGII (obligatoriu de respectat): ${(k.allergies ?? []).join(', ') || 'niciuna declarată'}; buget/săpt.: ${k.weeklyBudgetMinor != null ? fmtMoney(k.weeklyBudgetMinor) : '—'}; timp gătit: ${k.maxCookMinutesWeekday} min în săptămână, ${k.maxCookMinutesWeekend} min în weekend; aparate: ${k.appliances.join(', ')}; resturi: ${k.leftovers ? 'da' : 'nu'}; varietate: ${k.varietyDays} zile; inventar ${k.inventoryEnabled ? 'activ' : 'inactiv'}.`,
    `REȚETE: ${recipes.map((r) => `[${r.id}] ${r.title} (${r.servings} porții, ${recipeMinutes(r) || '?'} min${r.estimatedCostMinor != null ? `, ~${fmtMoney(r.estimatedCostMinor)}` : ''}${r.tags.length ? `, ${r.tags.join('/')}` : ''})`).join('; ') || 'niciuna'}`,
    `MENIU 7 ZILE: ${meals.map((m) => `${m.date} ${m.meal}: ${m.title} (${m.servings} p.)${m.prepared ? ' gătit' : ''}`).join('; ') || 'nimic planificat'}`,
    k.inventoryEnabled ? `INVENTAR: ${inv.map((x) => `${x.name}${x.quantity != null ? ` ${x.quantity}${x.unit ? ' ' + x.unit : ''}` : ''}${x.confidence === 'unconfirmed' ? ' (neconfirmat)' : ''}${x.expiresOn ? ` exp. ${x.expiresOn}` : ''}`).join('; ') || 'gol'}` : '',
  ].filter(Boolean).join('\n');
}

export function describeHabits(store: Store, date: LocalDate, profile: UserProfile, now: Date): string {
  const today = toLocalDate(now, profile.timezone);
  const logs = store.all('habitLogs');
  const hs = store.all('habits').filter((h) => !h.deletedAt && !h.archived);
  const lines = hs.map((h) => {
    const st = dayState(h, date, logs, today);
    const tv = todayValue(h, logs, date);
    const stats = habitStats(h, logs, today, profile.weekStartsOn, 30);
    const freq = h.frequency.kind === 'per_week' ? `${h.frequency.times}×/săpt.` : h.frequency.kind === 'weekdays' ? `zilele ${h.frequency.days.join(',')}` : 'zilnic';
    return `  [${h.id}] „${h.title}” · ${h.type} · ${freq} · ${date}: ${DAY_STATE_LABEL[st]}${tv.label ? ` (${tv.label})` : ''} · consecvență 30z ${stats.consistency == null ? 'fără date' : Math.round(stats.consistency * 100) + '%'} · serie ${stats.streak} ${stats.streakUnit}${h.reminderTimes?.length ? ` · remindere ${h.reminderTimes.join(',')}` : ''}`;
  });
  const rs = store.all('routines').filter((r) => !r.deletedAt && !r.archived).map((r) => `  RUTINĂ [${r.id}] „${r.title}” · ${r.steps.length} pași, ${routineMinutes(r)} min${r.startTime ? ` · în planner la ${r.startTime}` : ''}`);
  return [`OBICEIURI (${date}):`, ...(lines.length ? lines : ['  niciunul']), ...rs].join('\n');
}

function plansContext(store: Store, profile: UserProfile, now: Date, only?: ModuleLine[]): string {
  const out: string[] = [];
  const tz = profile.timezone;
  const want = (m: ModuleLine) => !only || only.includes(m);
  if (want('projects') && hasAccess(store, 'projects')) {
    const ps = store.all('projects').filter((p) => !p.deletedAt && (p.status === 'active' || p.status === 'paused'));
    if (ps.length) {
      out.push('PROIECTE (detalii cu get_project):');
      for (const p of ps.slice(0, 15)) {
        const prog = computeProgress(p, store.all('milestones'), store.all('tasks'));
        out.push(`  [${p.id}] „${p.title}” · ${p.status}${p.deadline ? ` · termen ${p.deadline}` : ''} · ${pct(prog.fraction)}`);
      }
    }
  }
  if (want('goals') && hasAccess(store, 'goals')) {
    const gs = store.all('goals').filter((g) => !g.deletedAt && (g.status === 'active' || g.status === 'paused'));
    if (gs.length) {
      const data = { links: store.all('goalLinks'), projects: store.all('projects'), milestones: store.all('milestones'), tasks: store.all('tasks'), habits: store.all('habits'), habitLogs: store.all('habitLogs'), today: toLocalDate(new Date(), tz) };
      out.push('OBIECTIVE (detalii cu get_goal):');
      for (const g of gs.slice(0, 15)) out.push(`  [${g.id}] „${g.title}” · ${g.category} · ${goalProgress(g, data, tz).label}`);
    }
  }
  const inboxOpen = store.all('inbox').filter((i) => !i.deletedAt && i.status === 'open').length;
  if (want('inbox') && inboxOpen && store.all('permissions')[0]?.aiAccess.inbox !== false) out.push(`INBOX: ${inboxOpen} elemente neorganizate (ea le organizează din ecranul Inbox).`);
  if (want('habits') && hasAccess(store, 'habits') && store.all('habits').some((h) => !h.deletedAt && !h.archived)) {
    const today = toLocalDate(now, tz);
    const logs = store.all('habitLogs');
    const hs = store.all('habits').filter((h) => !h.deletedAt && !h.archived);
    out.push(`OBICEIURI AZI (detalii cu get_habits): ${hs.map((h) => `[${h.id}] ${h.title}: ${DAY_STATE_LABEL[dayState(h, today, logs, today)]}`).join('; ')}`);
  }
  // Skin Ritual: doar un rând de stare (fără pași, produse sau jurnalul tenului).
  if (want('skin') && store.all('permissions')[0]?.aiAccess.skin !== false) {
    const line = skinSummaryLine(skinData((k) => store.all(k)), toLocalDate(now, tz));
    if (line) out.push(line);
  }
  if (want('wellness') && store.all('permissions')[0]?.aiAccess.wellness !== false) {
    const day = toLocalDate(now, tz);
    for (const line of [store.all('permissions')[0]?.aiAccess.movement === false ? '' : movementSummaryLine(movementData((k) => store.all(k)), day), doseSummaryLine(doseData((k) => store.all(k)), day)]) if (line) out.push(line);
  }
  if (want('reading') && store.all('permissions')[0]?.aiAccess.reading !== false) {
    const line = readingSummaryLine(readingData((k) => store.all(k)), toLocalDate(now, tz));
    if (line) out.push(line);
  }
  return out.join('\n');
}

/**
 * Contextul ales de router: partea stabilă (programul zilelor cerute, rândurile modulelor relevante,
 * memoria selectată) poate fi pusă în cache; ora exactă stă separat, la final.
 */
export function buildRoutedContext(store: Store, profile: UserProfile, now: Date, r: Pick<Route, 'days' | 'modules' | 'groups'>, text = ''): { stable: string; volatile: string } {
  const tz = profile.timezone;
  const today = toLocalDate(now, tz);
  const cats = store.all('categories').filter((c) => !c.hidden).sort((a, b) => a.order - b.order);
  const days = Array.from({ length: r.days }, (_, i) => describeDay(store, addDays(today, i), profile));
  const label = r.days === 1 ? 'AZI' : r.days === 2 ? 'AZI ȘI MÂINE' : 'URMĂTOARELE 7 ZILE';
  const stable = [
    `ZIUA: ${WD[weekday(today)]} ${today} (fus ${tz}). Intervalul zilei utilizatoarei: ${profile.dayStart}–${profile.dayEnd}.`,
    r.groups.includes('planner') ? `CATEGORII (id: nume): ${cats.map((c) => `${c.id}: ${c.name}`).join('; ')}` : '',
    DAY_TYPE_RULE,
    `PROGRAM ${label} (id-urile se folosesc în instrumente; „rec_…” = apariție recurentă; pentru alte zile folosește get_day):`,
    ...days,
    plansContext(store, profile, now, r.modules),
    memoryContext(selectMemories(store.all('memory'), text, now), now),
  ].filter(Boolean).join('\n');
  const volatile = `ACUM: ora ${toLocalTime(now, tz)}.`;
  return { stable, volatile };
}

/** Definițiile instrumentelor pentru grupurile alese (+ escaladarea, pentru Haiku). */
export function toolsFor(groups: ToolGroup[], withEscalation: boolean) {
  const names = new Set<string>(groups.flatMap((g) => [...TOOL_GROUPS[g]]));
  const defs: unknown[] = TOOL_DEFS.filter((d) => names.has(d.name));
  if (withEscalation) defs.push(ESCALATE_DEF);
  return defs;
}

export const ESCALATE_DEF = {
  name: ESCALATE_TOOL,
  description: 'Predă cererea unui coleg mai experimentat (același Milo, mai atent la planificare). Folosește-l DOAR când cererea cere reorganizarea mai multor activități sau zile, planificarea unei săptămâni ori a unui proiect, o analiză care leagă mai multe module, sau când îți lipsește instrumentul potrivit. Nu-l folosi pentru conversații, întrebări simple sau o singură adăugare.',
  input_schema: { type: 'object', properties: { reason: { type: 'string', description: 'pe scurt, de ce' } }, required: ['reason'] },
};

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
    DAY_TYPE_RULE,
    `PROGRAMUL URMĂTOARELOR 7 ZILE (id-urile se folosesc în instrumente; „rec_…” = apariție recurentă):`,
    ...days,
    `Durate: ${formatDuration(60)} = 60 minute. Pentru alte zile folosește get_day.`,
    plansContext(store, profile, now),
    memoryContext(store.all('memory'), now),
  ].filter(Boolean).join('\n');
}
