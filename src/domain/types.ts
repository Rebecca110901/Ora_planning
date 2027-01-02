/**
 * Ora Planning — model de date (spec cap. 19).
 *
 * Convenții:
 * - Momentele în timp sunt ISO 8601 UTC (`Instant`), însoțite de fusul orar al utilizatorului din profil.
 * - Datele calendaristice locale (Cycle, Habit, zile all-day) sunt `LocalDate` = "YYYY-MM-DD".
 * - Sumele sunt întregi în subunități (bani/cenți) + monedă explicită — fără virgulă mobilă.
 * - Orice entitate are id stabil, createdAt/updatedAt, versiune și soft delete.
 * - `isDemo` marchează datele sintetice, care pot fi șterse fără a atinge datele reale.
 */

export type ID = string;
export type Instant = string; // ISO UTC, ex. 2026-12-01T10:00:00.000Z
export type LocalDate = string; // YYYY-MM-DD
export type LocalTime = string; // HH:mm
export type CurrencyCode = string; // ISO 4217, ex. RON
export type Minor = number; // sumă întreagă în subunități

export type Source =
  | 'manual'
  | 'milo'
  | 'demo'
  | 'import'
  | 'recipe'
  | 'meal_plan'
  | 'inventory'
  | 'conversation'
  | 'receipt'
  | 'routine'
  | 'system';

export interface BaseEntity {
  id: ID;
  createdAt: Instant;
  updatedAt: Instant;
  version: number;
  deletedAt?: Instant | null;
  source: Source;
  isDemo?: boolean;
}

/* ---------- Profil & preferințe ---------- */

export interface WorkWindow {
  weekday: number; // 0 = duminică … 6 = sâmbătă
  start: LocalTime;
  end: LocalTime;
}

export type PaletteId = 'warm_olive' | 'dusty_rose' | 'soft_mocha' | 'soft_blue' | 'lavender' | 'dark_editorial';

export interface UserProfile extends BaseEntity {
  displayName?: string;
  locale: 'ro' | 'en';
  timezone: string; // IANA, ex. Europe/Bucharest
  weekStartsOn: 0 | 1;
  dayStart: LocalTime; // intervalul zilei folosit pentru „timp liber”
  dayEnd: LocalTime;
  workSchedule: WorkWindow[];
  palette: PaletteId;
  appearance: 'light' | 'dark' | 'auto';
  miloName: string;
  hiddenModules: ModuleId[];
  moduleOrder: ModuleId[];
  aiMonthlyBudgetUsd: number;
  categoriesVersion?: number;
  budgetSetByUser?: boolean;
  /** seriile „zile lucrătoare” țin cont de tipul zilei (migrare făcută) */
  smartDays?: boolean;
  kitchen?: KitchenProfile;
  /** „Daily rituals.” de pe Today: ordinea și ce e ascuns (`hydration`… sau `h:<id obicei>`) */
  todayRituals?: { order: string[]; hidden: string[] };
}

/** Profilul alimentar (My kitchen). Alergiile sunt date sensibile — introduse doar de tine, nu deduse. */
export interface KitchenProfile {
  people: number;
  /** mesele pe care le planifici (micul dejun nu e impus) */
  meals: string[];
  exclusions: string[];
  preferences: string[];
  allergies?: string[];
  weeklyBudgetMinor?: number | null;
  stores: string[];
  maxCookMinutesWeekday?: number | null;
  maxCookMinutesWeekend?: number | null;
  appliances: string[];
  /** gătește pentru două zile (resturi) */
  leftovers: boolean;
  /** nu repeta aceeași rețetă mai des de N zile */
  varietyDays: number;
  inventoryEnabled: boolean;
  /** ora implicită de gătit pentru cină/prânz, când rezervi timp în planner */
  cookTimes?: Record<string, string>;
  /** porțiile implicite la cină (cină + prânzul de a doua zi) */
  dinnerServings?: number;
  /** cina devine automat prânzul zilei următoare */
  pairLunch?: boolean;
  /** lista de cumpărături ținută la zi după meniu */
  menuGrocery?: { enabled: boolean; from: LocalDate; to: LocalDate; excluded: string[] } | null;
}

export type ModuleId =
  | 'wellness'
  | 'movement'
  | 'skin'
  | 'reading'
  | 'projects'
  | 'goals'
  | 'finance'
  | 'kitchen'
  | 'shopping'
  | 'habits'
  | 'cycle'
  | 'notes'
  | 'inbox';

/** Permisiuni pe domeniu (autonomia C, cap. 15.1) — utilizatorul le poate ajusta. */
export type AutonomyLevel = 'auto' | 'auto_inform' | 'confirm' | 'never';

export interface Permissions extends BaseEntity {
  autonomy: Record<string, AutonomyLevel>;
  aiAccess: Record<ModuleId, boolean>; // cycle implicit false
  proactive: Record<string, boolean>;
  maxUnsolicitedPerDay: number;
  quietHours: { start: LocalTime; end: LocalTime };
}

/* ---------- Categorii ---------- */

export interface Category extends BaseEntity {
  name: string;
  color: string; // token sau hex
  icon: string; // nume icon liniar
  order: number;
  /** Ascunsă din alegeri; activitățile existente își păstrează categoria. */
  hidden?: boolean;
}

/* ---------- Task / Event ---------- */

export type TaskKind = 'task' | 'event'; // eveniment = angajament în timp, nu se „bifează”
export type TaskStatus =
  | 'inbox'
  | 'unscheduled'
  | 'planned'
  | 'in_progress'
  | 'done'
  | 'postponed'
  | 'skipped'
  | 'cancelled';
export type Priority = 'none' | 'low' | 'medium' | 'high';

export interface ChecklistItem {
  id: ID;
  text: string;
  done: boolean;
}

export interface Task extends BaseEntity {
  kind: TaskKind;
  title: string;
  description?: string;
  categoryId?: ID;
  status: TaskStatus;
  isPriority: boolean;
  priority: Priority;
  /** Termen-limită — separat de intervalul de execuție. */
  deadline?: Instant | null;
  deadlineIsExternal?: boolean; // Milo nu îl poate schimba
  /** Fix = nu se mută automat; flexibil = poate fi replanificat. */
  fixed: boolean;
  start?: Instant | null;
  end?: Instant | null;
  allDay?: boolean;
  allDayDate?: LocalDate | null;
  estimatedMinutes?: number | null;
  actualMinutes?: number | null; // doar din timer / confirmare
  recurrenceId?: ID | null;
  occurrenceKey?: string | null; // pentru excepții la recurențe
  projectId?: ID | null;
  /** grupul de sarcini din proiect (colecția `milestones`) */
  milestoneId?: ID | null;
  /** ordinea aleasă de utilizatoare în grupul din proiect; fără valoare = după data adăugării */
  projectOrder?: number | null;
  /** id-ul din fișierul JSON importat, ca reimportul să nu dubleze */
  importKey?: string | null;
  goalIds?: ID[];
  dependsOn?: ID[];
  checklist?: ChecklistItem[];
  shoppingListId?: ID | null;
  postponeCount: number;
  reminderMinutesBefore?: number | null;
  importantMonitoring?: boolean;
  /** Apariție calculată dintr-o recurență (nu e salvată ca atare). */
  virtual?: boolean;
  /** Blocul unei rutine (pașii se deschid la atingere). */
  routineId?: ID | null;
  /** Antrenament din Wellness afișat în planner (`${date}:${entryId}`). */
  workoutKey?: string | null;
  /** element Wellness oglindit în Planner: `dose|date|supp|slot`, `appt|id`, `evening|date` */
  wellnessKey?: string | null;
  /** sesiunea Movement (PlannedSession) pe care o reprezintă; id-ul activității e stabil: `mv-<sesiune>` */
  movementSessionId?: ID | null;
}

/**
 * Parallel Activities: relația confirmată dintre două activități care se suprapun.
 * Referințele sunt stabile și la aparițiile recurente: `r:<recurrenceId>` (toată seria) sau `t:<taskId>`.
 * `date` = doar în acea zi; fără `date` = toate aparițiile (de la `from` încolo).
 */
export type OverlapMode = 'parallel' | 'nested' | 'conflict';
export interface OverlapLink extends BaseEntity {
  a: string;
  b: string;
  mode: OverlapMode;
  /** activitatea principală (doar pentru `nested`) */
  primary?: string | null;
  date?: LocalDate | null;
  from?: LocalDate | null;
}

export interface ScheduleBlock extends BaseEntity {
  kind: 'break' | 'travel' | 'focus' | 'group' | 'protected';
  title?: string;
  start: Instant;
  end: Instant;
  taskIds: ID[];
  locked: boolean;
}

export type RepeatRule =
  | { freq: 'daily'; interval: number }
  | { freq: 'weekly'; interval: number; weekdays: number[] } // 0 = duminică … 6 = sâmbătă
  /** după tipul zilei (dayType.ts): zile lucrătoare efective, weekend sau orice zi liberă */
  | { freq: 'daytype'; interval: number; days: 'work' | 'weekend' | 'free' }
  | { freq: 'monthly'; interval: number; monthDay: number }; // zilele 29–31 se mută pe ultima zi a lunilor scurte

/** Șablonul unei activități recurente; aparițiile se calculează, nu se copiază. */
export interface RecurrenceTemplate {
  kind: TaskKind;
  title: string;
  description?: string;
  categoryId?: ID;
  isPriority: boolean;
  fixed: boolean;
  startTime: LocalTime | null;
  durationMinutes: number | null;
  routineId?: ID | null;
}

export interface Recurrence extends BaseEntity {
  rule: RepeatRule;
  startDate: LocalDate;
  until?: LocalDate | null;
  timezone: string;
  template: RecurrenceTemplate;
  /** Excepții: o apariție sărită sau înlocuită de o activitate reală (modificată/finalizată). */
  exceptions: { occurrenceKey: LocalDate; type: 'skip' | 'override'; taskId?: ID }[];
  /** Regulile de dinainte, fiecare valabilă până la `until` inclusiv: trecutul nu se rescrie. */
  past?: { until: LocalDate; rule: RepeatRule }[];
}

/** Tipul ales manual pentru o zi sau un interval. */
export interface DayOverride extends BaseEntity {
  from: LocalDate;
  to: LocalDate;
  type: 'work' | 'vacation' | 'off';
  label?: string | null;
}

/* ---------- Proiecte & obiective ---------- */

export type ProjectStatus = 'active' | 'paused' | 'done' | 'archived' | 'abandoned';

export interface Project extends BaseEntity {
  title: string;
  purpose?: string;
  description?: string;
  status: ProjectStatus;
  startDate?: LocalDate | null;
  deadline?: LocalDate | null;
  categoryId?: ID;
  goalIds?: ID[];
  budgetEnabled: boolean;
  budgetMinor?: Minor;
  currency?: CurrencyCode;
  /** Bugetul proiectului, introdus manual; independent de Finance. */
  expenses?: ProjectExpense[];
  /** Resurse introduse explicit: notițe, linkuri. */
  resources?: { id: ID; kind: 'link' | 'note'; title: string; url?: string | null; text?: string | null; createdAt: Instant; importKey?: string | null }[];
  importKey?: string | null;
  /** Riscuri notate de utilizatoare (pe lângă cele calculate). */
  risks?: string;
  archivedAt?: Instant | null;
}

/**
 * O cheltuială din bugetul proiectului. `amountMinor`/`date`/`kind` sunt câmpurile vechi, păstrate;
 * `payments` absent = înregistrare veche (se citește prin `expenseView`).
 */
export interface ProjectExpense {
  id: ID;
  title: string;
  amountMinor: Minor;
  date: LocalDate;
  kind: 'spent' | 'reserved';
  estimateMinor?: Minor | null;
  /** avansuri și plăți finale, toate pentru aceeași cheltuială */
  payments?: { id: ID; amountMinor: Minor; date: LocalDate }[];
  category?: string | null;
  dueDate?: LocalDate | null;
  notes?: string | null;
  importKey?: string | null;
}

/** Fotografie sau document atașat unui proiect; rămâne pe dispozitiv. */
export interface ProjectFile extends Attachment, BaseEntity {
  projectId: ID;
}

/** Grup de sarcini (fostele „etape”). `weight`, `dueDate`, `dependsOn`, `done` se păstrează din datele vechi. */
export interface Milestone extends BaseEntity {
  projectId: ID;
  title: string;
  dueDate?: LocalDate | null;
  weight: number; // pondere explicită, editabilă
  dependsOn: ID[];
  done: boolean;
  order: number;
  importKey?: string | null;
}

export type GoalMeasure = 'percent' | 'savings' | 'milestones' | 'frequency' | 'qualitative';

export interface Goal extends BaseEntity {
  title: string;
  description?: string;
  category: string;
  period: 'year' | 'quarter' | 'month' | 'ongoing';
  periodStart?: LocalDate | null;
  periodEnd?: LocalDate | null;
  measure: GoalMeasure;
  target?: number | null;
  /** Valoarea curentă introdusă manual (procent, sumă economisită, număr de ori). */
  current?: number | null;
  unit?: string | null;
  /** Etape proprii ale obiectivului (măsura „milestones”). */
  checkpoints?: { id: ID; title: string; done: boolean; doneAt?: Instant | null }[];
  status: 'active' | 'paused' | 'done' | 'archived' | 'abandoned';
  reflection?: string;
  /** Revizuiri: intenție vs rezultat. */
  reviews?: { id: ID; date: LocalDate; intention: string; result: string; note?: string }[];
  /** De ce a fost abandonat (abandon asumat). */
  statusNote?: string | null;
}

export interface GoalLink extends BaseEntity {
  goalId: ID;
  targetType: 'project' | 'habit' | 'task' | 'saving_goal';
  targetId: ID;
  weight: number;
}

/* ---------- Finanțe ---------- */

export interface Account extends BaseEntity {
  name: string;
  type: 'cash' | 'bank' | 'card' | 'credit_card' | 'meal_voucher' | 'savings';
  currency: CurrencyCode;
  openingBalanceMinor: Minor;
  /** Data soldului inițial (tranzacțiile de dinainte nu-l modifică). */
  openingDate?: LocalDate;
  scope: 'personal' | 'couple' | 'shared';
  archived?: boolean;
  order?: number;
}

/** Categorie de bani (separată de categoriile de timp). */
export interface FinanceCategory extends BaseEntity {
  name: string;
  kind: 'expense' | 'income';
  color: string;
  order: number;
  hidden?: boolean;
}

export interface Transaction extends BaseEntity {
  /** adjustment = reconciliere de sold (nu e venit/cheltuială) */
  type: 'income' | 'expense' | 'transfer' | 'refund' | 'adjustment';
  accountId: ID;
  toAccountId?: ID | null; // pentru transfer
  amountMinor: Minor; // întotdeauna pozitiv; semnul derivă din tip
  currency: CurrencyCode;
  date: LocalDate;
  categoryId?: ID;
  merchant?: string;
  note?: string;
  receiptId?: ID | null;
  obligationId?: ID | null;
  refundOfId?: ID | null;
  sharedSplit?: { mineMinor: Minor } | null;
  savingGoalId?: ID | null;
  /** Pentru ajustări: semnul (+ crește soldul, − îl scade). */
  sign?: 1 | -1;
}

export interface Budget extends BaseEntity {
  categoryId: ID;
  month: string; // YYYY-MM
  limitMinor: Minor;
  currency: CurrencyCode;
}

export interface Obligation extends BaseEntity {
  title: string;
  amountMinor: Minor;
  currency: CurrencyCode;
  dueDate: LocalDate;
  /** monthly | yearly | null (o singură dată) */
  recurrenceRule?: string | null;
  accountId?: ID;
  status: 'pending' | 'paid' | 'cancelled';
  paidTransactionId?: ID | null;
  /** out = factură/abonament/rată; in = venit așteptat (ex. salariu) */
  direction?: 'out' | 'in';
  categoryId?: ID;
  kind?: 'bill' | 'subscription' | 'loan' | 'income' | 'other';
  /** suma variază (ex. curent) — atunci suma e estimată */
  variable?: boolean;
  seriesId?: ID;
}

export interface SavingGoal extends BaseEntity {
  title: string;
  targetMinor: Minor;
  currency: CurrencyCode;
  deadline?: LocalDate | null;
  accountId?: ID;
  contributions?: { id: ID; date: LocalDate; amountMinor: Minor; note?: string; transactionId?: ID | null }[];
  status?: 'active' | 'done' | 'archived';
}

/* ---------- Bucătărie & cumpărături ---------- */

export interface Ingredient {
  id: ID;
  name: string;
  quantity: number | null;
  unit: string | null;
  note?: string;
}

export interface Recipe extends BaseEntity {
  title: string;
  servings: number;
  ingredients: Ingredient[];
  steps: string[];
  prepMinutes?: number;
  cookMinutes?: number;
  estimatedCostMinor?: Minor | null;
  currency?: CurrencyCode;
  /** imaginea pusă de utilizatoare; are prioritate față de ilustrație */
  imageUri?: string | null;
  /** ilustrația aleasă manual; absent = potrivită după ID sau titlu, null = fără ilustrație */
  illustration?: string | null;
  sourceUrl?: string | null;
  tags: string[];
  rating?: number | null;
  notes?: string;
  /** importată fără ingrediente/pași — trebuie completată */
  needsCompletion?: boolean;
  favorite?: boolean;
  /** Recipe Library */
  category?: RecipeCategory | null;
  /** sursa principală de proteine (dedusă din ingrediente sau aleasă) */
  protein?: string | null;
  /** timpul total, când rețeta nu împarte pregătirea de gătire */
  totalMinutes?: number | null;
  /** condimente de cămară — nu intră în lista de cumpărături */
  pantry?: string[];
  storage?: string | null;
  safety?: string | null;
  nutrition?: { kcal?: number | null; protein?: number | null; carbs?: number | null; fat?: number | null } | null;
  lastCookedOn?: LocalDate | null;
  /** id-ul din fișierul importat — previne dublurile la reimport */
  externalId?: string | null;
}

export type RecipeCategory = 'breakfast' | 'traditional' | 'italian' | 'oven' | 'bowl' | 'salad' | 'modern' | 'snack';

export interface MealPlan extends BaseEntity {
  date: LocalDate;
  meal: string; // „prânz”, „cină”, configurabil
  recipeId?: ID | null;
  title?: string;
  servings: number;
  cookTaskId?: ID | null;
  prepared: boolean;
  /** prânzul de a doua zi care folosește porțiile gătite la această cină */
  leftoverOf?: ID | null;
}

export interface ShoppingList extends BaseEntity {
  title: string;
  store?: string;
  archived: boolean;
}

export interface ShoppingItem extends BaseEntity {
  listId: ID;
  name: string;
  quantity?: number | null;
  unit?: string | null;
  category?: string;
  note?: string;
  checked: boolean;
  estimatedPriceMinor?: Minor | null;
  actualPriceMinor?: Minor | null;
  origin: { type: Source; refId?: ID }[];
}

export interface Receipt extends BaseEntity {
  imageUri?: string | null;
  merchant?: string;
  date?: LocalDate;
  totalMinor?: Minor;
  currency?: CurrencyCode;
  status: 'proposed' | 'confirmed' | 'rejected';
  transactionId?: ID | null;
  listId?: ID | null;
  contentHash?: string; // previne importul dublu
}

export interface InventoryItem extends BaseEntity {
  name: string;
  quantity?: number | null;
  unit?: string | null;
  confidence: 'confirmed' | 'unconfirmed';
  expiresOn?: LocalDate | null;
  /** de câte ori a apărut pe un bon / în cumpărăturile confirmate („de obicei în casă” de la 2) */
  purchases?: number;
  lastBought?: LocalDate | null;
  /** produs obișnuit care s-a terminat (rămâne în listă ca să-l poți repune pe Shopping) */
  out?: boolean;
}

/* ---------- Obiceiuri & rutine ---------- */

export type HabitType = 'check' | 'quantity' | 'duration' | 'frequency' | 'limit' | 'quit' | 'routine';

export interface Habit extends BaseEntity {
  title: string;
  description?: string;
  type: HabitType;
  color: string;
  icon: string;
  /** Cheia ilustrației (assets/habits/manifest.json); null = iconița clasică, absent = neconfigurat. */
  illustration?: string | null;
  /** Ținta zilnică (cantitate/durată), maximul (limitare) sau — la frecvență — de câte ori pe săptămână. */
  target?: number | null;
  unit?: string | null;
  /** Pasul butonului rapid, ex. +250 (ml). */
  quickAdd?: number | null;
  frequency: { kind: 'daily' } | { kind: 'weekdays'; days: number[] } | { kind: 'per_week'; times: number };
  reminderTime?: LocalTime | null;
  /** Mai multe remindere pe zi (ex. hidratare). */
  reminderTimes?: LocalTime[];
  goalId?: ID | null;
  /** Pentru tipul „rutină”: rutina a cărei finalizare înseamnă reușita zilei. */
  routineId?: ID | null;
  /** La bifare simplă: din această zi, o zi încheiată fără bifă înseamnă „nerealizat” (absent = rămâne „neînregistrat”). */
  uncheckedFrom?: LocalDate | null;
  pauses: { from: LocalDate; to: LocalDate; reason?: string }[];
  archived: boolean;
  /** De când se urmărește (zilele de dinainte nu intră în statistici). */
  startDate?: LocalDate;
  order?: number;
  /** Legat de o altă secțiune (o singură sursă, fără dubluri): apa din Wellness, suplimentele, lectura, Skin Ritual sau mersul. `none` = ținut separat de utilizatoare. */
  linkedTo?: 'hydration' | 'supplements' | 'reading' | 'skin' | 'walk' | 'none' | null;
}

export interface HabitLog extends BaseEntity {
  habitId: ID;
  date: LocalDate;
  value: number; // bifă = 1; cantitate/durată = sumă
  status: 'done' | 'partial' | 'missed' | 'success_confirmed';
  note?: string;
  /** Ce a contribuit deja (ex. „routine:<id>”), ca să nu se numere de două ori. */
  sources?: string[];
}

export interface Routine extends BaseEntity {
  title: string;
  steps: { id: ID; title: string; minutes: number; habitId?: ID | null }[];
  timeOfDay: 'morning' | 'evening' | 'custom';
  reminderTime?: LocalTime | null;
  /** Programare în Planner ca un singur bloc (prin recurență). */
  startTime?: LocalTime | null;
  weekdays?: number[];
  recurrenceId?: ID | null;
  archived?: boolean;
}

/** Pașii bifați dintr-o rutină într-o zi. */
export interface RoutineLog extends BaseEntity {
  routineId: ID;
  date: LocalDate;
  doneStepIds: ID[];
  completedAt?: Instant | null;
}

/* ---------- Ciclu (date sensibile, criptate end-to-end) ---------- */

export interface CycleRecord extends BaseEntity {
  periodStart: LocalDate;
  periodEnd?: LocalDate | null;
}

/** Setările modulului Cycle (o singură înregistrare). */
export interface CycleSettings extends BaseEntity {
  /** fereastra fertilă estimată — implicit oprită */
  fertilityPredictions: boolean;
  /** notificare discretă înainte de menstruația estimată */
  notifyBeforePeriod: boolean;
  /** check-in zilnic opțional */
  checkInTime?: LocalTime | null;
  /** text discret pe ecranul blocat */
  discreetNotifications: boolean;
}

export interface SymptomLog extends BaseEntity {
  date: LocalDate;
  flow?: 'none' | 'light' | 'moderate' | 'heavy' | 'spotting' | null;
  energy?: 1 | 2 | 3 | 4 | 5 | null;
  mood?: string | null;
  symptoms: { name: string; intensity?: 1 | 2 | 3 }[];
  note?: string;
}

/* ---------- Notițe & Inbox ---------- */

export interface Attachment {
  id: ID;
  kind: 'image' | 'audio' | 'file';
  name: string;
  mime: string;
  size: number;
  /** Conținutul, local (data URL). Nu pleacă nicăieri fără o acțiune explicită. */
  dataUrl: string;
  createdAt: Instant;
}

export interface Note extends BaseEntity {
  title: string;
  body: string; // text cu formatare simplă (# titlu, - listă, **îngroșat**)
  tags: string[];
  pinned: boolean;
  archived: boolean;
  projectId?: ID | null;
  goalId?: ID | null;
  checklist?: ChecklistItem[];
  attachments?: Attachment[];
}

export type InboxTarget = 'task' | 'obligation' | 'shopping' | 'note' | 'idea' | 'project' | 'goal';

export interface InboxSegment {
  id: ID;
  type: InboxTarget;
  title: string;
  /** ziua propusă pentru execuție (sarcini) */
  date?: LocalDate | null;
  time?: LocalTime | null;
  durationMinutes?: number | null;
  /** termen-limită, separat de ziua execuției */
  deadline?: LocalDate | null;
  /** dorință vs angajament */
  commitment: 'intention' | 'commitment';
  reason?: string;
  quantity?: string | null;
}

export interface InboxItem extends BaseEntity {
  text: string;
  captureMode: 'text' | 'voice' | 'conversation';
  status: 'open' | 'organized' | 'dismissed';
  proposal?: { segments: InboxSegment[]; generatedAt: Instant } | null;
  resultRefs?: { type: InboxTarget; id: ID; collection: CollectionName }[];
  /** Din ce element a rămas (propunere neconfirmată la organizare). */
  splitFrom?: ID | null;
}

/* ---------- Milo ---------- */

export interface Conversation extends BaseEntity {
  title: string;
  context: 'main' | 'project' | 'finance' | 'kitchen' | 'goals' | 'ritual' | 'inbox';
  contextRefId?: ID | null;
  /** Mesajele dinaintea acestui moment nu mai sunt trimise lui Milo (după „uită asta”). */
  historyFrom?: Instant | null;
}

export interface ActionProposal {
  id: ID;
  tool: string;
  input: Record<string, unknown>;
  summary: string;
  status: 'pending' | 'confirmed' | 'rejected' | 'failed';
  actionId?: ID | null;
  error?: string | null;
  /** Milo 2.0: modificările exacte pregătite la previzualizare; confirmarea le aplică întocmai. */
  commits?: { actor: string; kind: string; description: string; ops: unknown[]; idempotencyKey?: string }[] | null;
  actionIds?: ID[] | null;
}

export interface UsageRecord {
  model: 'sonnet' | 'haiku';
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Message extends BaseEntity {
  conversationId: ID;
  role: 'user' | 'milo';
  text: string;
  actionIds: ID[];
  links: { type: string; id: ID }[];
  /** Turele brute (tool_use / tool_result) — pentru continuitatea conversației cu modelul. */
  apiTurns?: unknown[];
  proposals?: ActionProposal[];
  usage?: UsageRecord[];
  error?: string | null;
  /** Pentru ritualuri: ex. „morning:2026-12-01”. */
  ritualKey?: string | null;
  /** Milo 2.0: ruta aleasă (model, intenție, grupuri de instrumente) — pentru continuări și diagnostic */
  route?: { tier: 'haiku' | 'sonnet'; intent: string; groups: string[]; escalated?: boolean } | null;
}

export interface MemoryItem extends BaseEntity {
  content: string;
  kind: 'permanent' | 'dynamic' | 'temporary' | 'learned';
  provenance: string;
  basis: 'declared' | 'observed' | 'inferred';
  confidence?: number | null;
  expiresAt?: Instant | null;
  sensitive: boolean;
  enabled: boolean;
  supersededById?: ID | null;
  /** Milo Memory 2.0 (pregătit, încă fără migrare): secțiunea în care stă elementul */
  section?: MemorySection | null;
}

export type MemorySection = 'profile' | 'preferences' | 'style' | 'routines' | 'goals' | 'projects' | 'rules' | 'summaries' | 'learned';

/* ---------- Notificări, ritualuri, focus ---------- */

export interface NotificationRecord extends BaseEntity {
  kind: 'reminder' | 'ritual' | 'proactive' | 'warning';
  title: string;
  body: string;
  fireAt: Instant;
  taskId?: ID | null;
  taskVersion?: number | null; // invalidare când sarcina se schimbă
  dedupKey: string;
  status: 'scheduled' | 'delivered' | 'read' | 'cancelled';
  sensitive: boolean;
  url?: string | null;
}

export interface Ritual extends BaseEntity {
  kind: 'morning' | 'midday' | 'evening' | 'weekly' | 'monthly' | 'quarterly';
  enabled: boolean;
  time?: LocalTime | null;
  weekday?: number | null;
}

export interface FocusSession extends BaseEntity {
  taskId: ID;
  startedAt: Instant;
  pausedMs: number;
  pausedAt?: Instant | null;
  endedAt?: Instant | null;
}

/* ---------- Propuneri, jurnal, sincronizare ---------- */

export interface ExternalMapping extends BaseEntity {
  provider: 'apple_calendar' | 'apple_reminders' | 'apple_health';
  externalId: string;
  internalType: string;
  internalId: ID;
  externalVersion?: string;
}

/** Hartă colecție → tip, folosită de stocare. */

/* ---------- Skin Ritual ---------- */

export type SkinSlot = 'morning' | 'evening';
export type SkinCategory = 'cleanser' | 'micellar' | 'exfoliant' | 'mask' | 'toner' | 'essence' | 'ampoule' | 'serum' | 'eye' | 'moisturizer' | 'sleeping_pack' | 'spf' | 'makeup' | 'other';
export type SkinActive =
  | 'retinoid' | 'exfoliant' | 'azelaic' | 'vitamin_c' | 'niacinamide' | 'tranexamic' | 'arbutin' | 'zinc' | 'ferulic' | 'vitamin_e'
  | 'hyaluronic' | 'peptides' | 'ceramides' | 'centella' | 'caffeine' | 'collagen';
export type SkinProductStatus = 'in_use' | 'occasional' | 'reserve' | 'paused' | 'finished' | 'expired';

export interface SkinProduct extends BaseEntity {
  name: string;
  brand?: string | null;
  category: SkinCategory;
  actives: SkinActive[];
  /** Concentrații/ingrediente ca text liber (ex. „acid azelaic 8%, arbutină 1%”). */
  activesText?: string | null;
  benefits?: string | null;
  usage?: string | null;
  amount?: string | null;
  photo?: Attachment | null;
  /** ilustrația aleasă manual; absent = potrivită după brand și nume, null = fără ilustrație */
  illustration?: string | null;
  openedOn?: LocalDate | null;
  paoMonths?: number | null;
  status: SkinProductStatus;
  notes?: string | null;
  /** Momentul preferat (doar preferință, nu regulă). */
  preferredSlot?: SkinSlot | null;
  /** Produs pe care îl poate înlocui (ex. Purito Retinal ↔ CeraVe Retinol). */
  alternativeOf?: ID | null;
  /** Cheie stabilă pentru produsele preîncărcate. */
  seedKey?: string | null;
}

export interface SkinStep {
  id: ID;
  productId: ID;
  optional?: boolean;
  note?: string | null;
}

export interface SkinDayTemplate {
  theme: string;
  /** Titlul serii, când diferă de cel al dimineții. */
  eveningTheme?: string | null;
  morning: SkinStep[];
  evening: SkinStep[];
  /** Varianta de seară cu exfoliere (se folosește doar când exfolierea e activată manual). */
  eveningAlt?: SkinStep[] | null;
}

/** O seară care alternează cu cea obișnuită (ex. masca, o dată la două săptămâni). */
export interface SkinAlternate {
  /** Ziua săptămânii (0 = duminică). */
  weekday: number;
  intervalWeeks: number;
  /** Prima dată cu varianta alternativă (null = încă nealeasă). Amânarea nu o schimbă. */
  anchor: LocalDate | null;
  theme: string;
  steps: SkinStep[];
  /** Când se sare peste ea (text afișat). */
  skipNote?: string | null;
}

/** Ce însoțește un program importat: acomodare, alternare, produse în așteptare, reguli. */
export interface SkinPlan {
  title: string;
  startedOn: LocalDate;
  /** Până la această dată (exclusiv), serile cu exfoliant devin seară de hidratare. */
  transitionUntil?: LocalDate | null;
  transitionNote?: string | null;
  alternate?: SkinAlternate | null;
  /** Produse din program care încă nu se folosesc (de reintrodus mai târziu). */
  held: ID[];
  rules: string[];
  photoIntervalDays?: number | null;
  reviewOn?: LocalDate | null;
}

/** Versiune a programului săptămânal; modificările se aplică de la `validFrom`, istoricul rămâne neatins. */
export interface SkinSchedule extends BaseEntity {
  validFrom: LocalDate;
  /** Indexat după weekday(): 0 = duminică … 6 = sâmbătă. */
  days: SkinDayTemplate[];
  /** Seara de hidratare care înlocuiește retinoidul în ziua de după exfoliere. */
  hydrationEvening: SkinStep[];
  hydrationTheme?: string | null;
  plan?: SkinPlan | null;
}

/** Rutină alternativă salvată (ex. „Seară calmă”). */
export interface SkinRoutine extends BaseEntity {
  name: string;
  slot: SkinSlot;
  steps: SkinStep[];
}

export interface SkinSlotLog {
  /** Rutina modificată doar pentru această dată (null = programul). */
  steps?: SkinStep[] | null;
  done: ID[];
  skipped: ID[];
}

export interface SkinDayLog extends BaseEntity {
  date: LocalDate;
  morning?: SkinSlotLog | null;
  evening?: SkinSlotLog | null;
}

export interface SkinPeriod { from: LocalDate; to: LocalDate | null }

export interface SkinSettings extends BaseEntity {
  exfoliation: SkinPeriod[];
  recovery: SkinPeriod[];
  /** Serile alternative amânate (piele sensibilă). */
  postponed?: LocalDate[];
  reminders: { morning: LocalTime | null; evening: LocalTime | null };
}

export type SkinMetric = 'hydration' | 'sebum' | 'blemishes' | 'comedones' | 'redness' | 'sensitivity' | 'comfort' | 'texture';

export interface SkinDiaryEntry extends BaseEntity {
  date: LocalDate;
  photos: Attachment[];
  scores: Partial<Record<SkinMetric, number>>;
  notes?: string | null;
}


/* ---------- Reading Room ---------- */

export type BookStatus = 'reading' | 'want' | 'finished' | 'on_hold' | 'dnf';

export interface Book extends BaseEntity {
  title: string;
  author?: string | null;
  pages?: number | null;
  genre?: string | null;
  status: BookStatus;
  startedOn?: LocalDate | null;
  finishedOn?: LocalDate | null;
  rating?: number | null;
  favorite?: boolean;
  toBuy?: boolean;
  /** 1 = mare, 2 = normală, 3 = mică. */
  priority?: 1 | 2 | 3 | null;
  plannedYear?: number | null;
  /** Pagina de la care am început să înregistrez (cărți începute înainte de Ora). */
  startPage?: number | null;
  why?: string | null;
  recommendedBy?: string | null;
  buyLink?: string | null;
  priceMinor?: number | null;
  owned?: boolean | null;
  impression?: string | null;
  wouldRecommend?: boolean | null;
  wouldReread?: boolean | null;
  impactful?: boolean | null;
  isbn?: string | null;
}

export interface ReadingSession extends BaseEntity {
  bookId: ID;
  date: LocalDate;
  fromPage: number;
  toPage: number;
  minutes?: number | null;
}

export type ThoughtType = 'quote' | 'idea' | 'reflection' | 'takeaway';

export interface Thought extends BaseEntity {
  text: string;
  type: ThoughtType;
  bookId?: ID | null;
  author?: string | null;
  page?: number | null;
  date: LocalDate;
  tags: string[];
  favorite?: boolean;
}

export interface BookCollection extends BaseEntity {
  name: string;
  bookIds: ID[];
}

/** Challenge-ul și retrospectiva unui an. */
export interface ReadingYear extends BaseEntity {
  year: number;
  booksGoal?: number | null;
  pagesGoal?: number | null;
  plannedBookIds: ID[];
  favoriteBookId?: ID | null;
}

export interface ReadingSettings extends BaseEntity {
  reminder: { time: LocalTime | null; weekdays: number[] };
  showOnToday: boolean;
  habitId?: ID | null;
  /** obiectivul zilnic de lectură, când obiceiul legat nu are deja o țintă */
  dailyGoal?: { unit: 'pages' | 'minutes'; value: number } | null;
}


/* ---------- Wellness ---------- */

export type MovementType = 'strength' | 'pilates' | 'cardio' | 'stretching' | 'mobility' | 'yoga' | 'walking' | 'running' | 'cycling' | 'other';

export interface ExerciseTemplate {
  id: ID;
  name: string;
  sets: number;
  reps?: number | null;
  /** kg; null = fără greutate */
  weight?: number | null;
  restSec?: number | null;
  notes?: string | null;
  /* --- Movement: exercițiu din bibliotecă și detaliile programului --- */
  exerciseId?: ID | null;
  section?: EntrySection;
  /** `reps` = minimul; `repsMax` = maximul intervalului */
  repsMax?: number | null;
  secondsMin?: number | null;
  secondsMax?: number | null;
  minutesMin?: number | null;
  minutesMax?: number | null;
  perSide?: boolean;
  optional?: boolean;
  restMaxSec?: number | null;
  effort?: string | null;
  alternativeIds?: ID[];
  loadMode?: LoadMode | null;
  /** omis doar în sesiunea asta; exercițiul rămâne în plan */
  skip?: boolean;
  /** valorile alese înainte de începere, serie cu serie; au întâietate față de ultima sesiune */
  setPlan?: { reps?: number | null; weight?: number | null; seconds?: number | null; minutes?: number | null }[] | null;
}

export type EntrySection = 'warmup' | 'main' | 'cooldown';
/** Cum se citește greutatea: kilogramele din moduri (sau aparate) diferite nu se compară între ele. */
export type LoadMode = 'machine_displayed_kg' | 'cable_stack_kg' | 'dumbbell_each_kg' | 'single_dumbbell_kg' | 'total_kg' | 'plate_total_kg' | 'bodyweight_reps' | 'bodyweight_hold' | 'cardio_time';

export type Intensity = 'light' | 'moderate' | 'vigorous';

export interface WorkoutRoutine extends BaseEntity {
  name: string;
  type: MovementType;
  estMinutes?: number | null;
  intensity?: Intensity | null;
  /** grupele musculare alese de tine; lipsa lor = deduse din exerciții */
  muscles?: string[] | null;
  exercises: ExerciseTemplate[];
  notes?: string | null;
  archived?: boolean;
  /** My Workouts: raftul, inima și ilustrația cardului */
  category?: WorkoutCategory | null;
  favorite?: boolean;
  coverExerciseId?: ID | null;
  /** pornește și se programează cu 2 serii la forță; seriile din șablon rămân */
  beginner?: boolean;
}
export type WorkoutCategory = 'booty' | 'legs' | 'upper' | 'core' | 'cardio' | 'full_body' | 'recovery' | 'quick';

export interface PlanEntry {
  id: ID;
  /** weekday(): 0 = duminică … 6 = sâmbătă */
  weekday: number;
  routineId: ID;
  time?: LocalTime | null;
  showInPlanner: boolean;
}

/** Schimbare doar pentru o dată: sărit, mutat sau adăugat. */
export interface PlanOverride extends BaseEntity {
  date: LocalDate;
  type: 'skip' | 'add';
  /** pentru skip: intrarea din plan; pentru add: intrarea mutată (dacă e o mutare) */
  entryId?: ID | null;
  routineId?: ID | null;
  time?: LocalTime | null;
  movedFrom?: LocalDate | null;
}

export interface SetLog { id: ID; reps?: number | null; weight?: number | null; done: boolean; doneAt?: Instant | null; seconds?: number | null; minutes?: number | null }

export interface ExerciseLog {
  id: ID;
  name: string;
  /** numele normalizat — leagă istoricul aceluiași exercițiu între rutine */
  key: string;
  sets: SetLog[];
  skipped?: boolean;
  restSec?: number | null;
  /* --- Movement: instantanee, ca istoricul să nu depindă de bibliotecă sau program --- */
  exerciseId?: ID | null;
  section?: EntrySection;
  machineProfileId?: ID | null;
  loadMode?: LoadMode | null;
  perSide?: boolean;
  optional?: boolean;
  /** ce era planificat */
  plan?: ExerciseTemplate | null;
  /** notița ta la exercițiul ăsta, în sesiunea asta */
  note?: string | null;
}

export interface Workout extends BaseEntity {
  kind: 'workout' | 'activity';
  type: MovementType;
  name: string;
  date: LocalDate;
  routineId?: ID | null;
  /** `${date}:${entryId}` — antrenamentul din plan pe care îl realizează */
  planKey?: string | null;
  status: 'active' | 'paused' | 'done';
  startedAt?: Instant | null;
  endedAt?: Instant | null;
  pausedAt?: Instant | null;
  pausedMs?: number;
  /** pentru activități rapide (sau durata finală a unui antrenament) */
  minutes?: number | null;
  /** light = mișcare ușoară-medie (obiectivul zilnic), moderate/vigorous = efort mediu-mare (obiectivul săptămânal) */
  intensity?: Intensity | null;
  /** creat automat din bifarea activității în Planner */
  fromTask?: boolean;
  exercises: ExerciseLog[];
  restUntil?: Instant | null;
  notes?: string | null;
  /* --- Movement --- */
  plannedSessionId?: ID | null;
  locationId?: ID | null;
  /** încheiat, dar lăsat ca sesiune parțială */
  partial?: boolean;
  /** cât de greu a fost, 1–5 (sesiunile mai vechi) */
  difficulty?: number | null;
  /** cum te-ai simțit, 1–5 (Greu … Excelent) */
  feel?: number | null;
  /** calorii active introduse de tine; null = estimate, dacă se poate (movementMinutes.ts) */
  calories?: number | null;
  distanceKm?: number | null;
  /** greutatea corporală la data sesiunii, pentru estimarea caloriilor */
  bodyKg?: number | null;
  /** pregătit pentru o sursă externă (ex. Apple Health): id-ul ei, ca un import viitor să nu dubleze */
  external?: { provider: string; id: string } | null;
}

/* ---------- Movement ---------- */

export interface ExerciseFrame { label: string; x: number; y: number; width: number; height: number }
export interface ExerciseIllustration {
  asset: string;
  mode: 'two_pose' | 'hold' | 'static_reference';
  width: number;
  height: number;
  frames: ExerciseFrame[];
  verificationStatus: string;
  note?: string | null;
}

/** Un exercițiu din bibliotecă; `id` e stabil (ex. `leg-press`), nu se schimbă la reimport. */
export interface ExerciseDefinition extends BaseEntity {
  name: string;
  nameRo: string;
  category: 'lower' | 'upper' | 'core' | 'cardio' | 'recovery' | 'other';
  equipment: string;
  initialConfidence: string;
  muscles: string[];
  setup: string[];
  execution: string[];
  commonMistakes: string[];
  alternativeIds: ID[];
  alternativeNote?: string | null;
  loadMode: LoadMode;
  restSeconds: { min: number; max: number };
  settingsFields: string[];
  /** exercițiu unilateral: repetările se planifică pe fiecare parte */
  perSideDefault?: boolean;
  illustration?: ExerciseIllustration | null;
  equipmentVerification?: string | null;
  sourceLinks: string[];
  custom?: boolean;
}

export type Confidence = 'learn' | 'familiar' | 'confident';

/** Un aparat anume, într-o sală anume (reglajele și greutățile lui). */
export interface MachineProfile extends BaseEntity {
  exerciseId: ID;
  locationId: ID;
  name: string;
  brand?: string | null;
  model?: string | null;
  qrUrl?: string | null;
  settings: Record<string, string>;
  notes?: string | null;
  photo?: Attachment | null;
  confidence?: Confidence | null;
}

export interface MovementSettings extends BaseEntity {
  locations: { id: ID; name: string }[];
  defaultLocationId: ID | null;
  /** starea aleasă de tine; lipsa ei = starea inițială din bibliotecă */
  confidence: Record<ID, { level: Confidence; at: Instant }>;
  /** opțional, doar pentru estimarea caloriilor */
  bodyWeightKg?: number | null;
  /** ultimul aparat folosit: `${exerciseId}|${locationId}` → profil */
  lastProfile?: Record<string, ID | null>;
  /** pachetele de antrenamente puse deja o dată */
  packs?: string[];
}

export interface ProgramSession {
  id: string;
  code: string;
  dayOffset: number;
  title: string;
  kind: 'strength' | 'recovery';
  required: boolean;
  estimatedMinutes: [number, number];
  entries: ExerciseTemplate[];
  warmupSets?: string | null;
  notes?: string | null;
  newMachineId?: ID | null;
  targetRir?: { min: number; max: number } | null;
}
export interface ProgramWeek { week: number; phase: string; goal: string; sessions: ProgramSession[] }
export interface ProgramShortVersion { title: string; minutes: [number, number]; entries: ExerciseTemplate[]; countsAs: string; note?: string | null }

/** Șablonul unui program importat. Sesiunile datate apar în `plannedSessions` abia la activare. */
export interface TrainingProgram extends BaseEntity {
  name: string;
  schemaVersion: number;
  suggestedStartDate?: LocalDate | null;
  startDate: LocalDate | null;
  timezone: string;
  durationWeeks: number;
  requiredPerWeek: number;
  optionalPerWeek: number;
  activationNote?: string | null;
  scheduleNote?: string | null;
  progression: Record<string, string>;
  short?: ProgramShortVersion | null;
  weeks: ProgramWeek[];
  /** câmpuri informative păstrate pentru export (surse, șabloane de provocări) */
  extras: { challengeTemplates: unknown[]; sources: { title: string; url: string }[]; weekStartsOnProgramStart: boolean; units: string; locale: string };
  status: 'imported' | 'active' | 'paused';
  /** sesiunile opționale apar și ele în agendă */
  agendaOptional?: boolean;
  /** zilele de forță din planul săptămânal vechi sunt înlocuite cât ține programul */
  replacesWeekly?: boolean;
}

export interface PlannedSession extends BaseEntity {
  /** null = sesiune adăugată de tine, în afara unui program */
  programId: ID | null;
  /** id-ul din program (ex. `w01-a`) */
  sourceId: string | null;
  week: number | null;
  code: string | null;
  date: LocalDate;
  time: LocalTime | null;
  title: string;
  kind: 'strength' | 'recovery';
  required: boolean;
  estimatedMinutes: [number, number];
  entries: ExerciseTemplate[];
  warmupSets?: string | null;
  notes?: string | null;
  newMachineId?: ID | null;
  targetRir?: { min: number; max: number } | null;
  locationId: ID | null;
  /** `removed` = ștearsă de tine din program; revine doar la restaurarea programului */
  status: 'planned' | 'skipped' | 'removed';
  /** șablonul din care a fost programată */
  routineId?: ID | null;
  /** felul mișcării, copiat din șablon; lipsa lui = după `kind` */
  type?: MovementType | null;
  intensity?: Intensity | null;
  /** sesiunile adăugate de tine: conținutul și data de dinainte de prima modificare */
  original?: { title: string; estimatedMinutes: [number, number]; entries: ExerciseTemplate[] } | null;
  originDate?: LocalDate | null;
  /** modificată de tine → reimportul programului nu o mai schimbă */
  customized?: boolean;
  moved?: boolean;
  /** varianta scurtă aleasă; sesiunea întreagă rămâne aici */
  fullVersion?: { title: string; estimatedMinutes: [number, number]; entries: ExerciseTemplate[] } | null;
  /** ultima stare comună cu agenda; `hidden` = ai șters evenimentul din agendă */
  agenda?: { hidden?: boolean; synced?: { date: LocalDate; time: LocalTime | null; title: string } | null } | null;
}

/** primele trei și `check_ins` sunt forma veche, păstrată pentru provocările existente */
export type ChallengeMetric = 'active_days' | 'workouts' | 'total_minutes' | 'streak' | 'custom' | 'strength_sessions' | 'walking_minutes' | 'cardio_minutes' | 'machines_learned' | 'check_ins';
export interface MovementChallenge extends BaseEntity {
  title: string;
  metric: ChallengeMetric;
  /** sesiuni / aparate / bifări / zile, după metrică */
  target: number;
  /** pentru minute: câte într-o zi ca ziua să conteze */
  dailyMinutes?: number | null;
  /** pentru bifări: pe zi sau de N ori pe săptămână */
  cadence?: 'daily' | 'weekly' | null;
  perWeek?: number | null;
  startDate: LocalDate;
  durationDays: number;
  /** zile libere (0 = duminică) */
  restWeekdays: number[];
  pauses: { from: LocalDate; to: LocalDate | null }[];
  status: 'active' | 'ended';
  endedOn?: LocalDate | null;
  /** doar pentru `check_ins`; restul se calculează din activități */
  checkIns: LocalDate[];
  templateId?: string | null;
  /** activitățile eligibile; null = orice mișcare */
  types?: MovementType[] | null;
  /** înregistrezi tu progresul, în loc să vină din activități */
  manual?: boolean;
  /** înregistrările manuale pentru un total (antrenamente, minute, unitatea ta) */
  entries?: { id: ID; date: LocalDate; value: number }[];
  unitLabel?: string | null;
}

/** Fotografii și măsurători opționale — rămân doar pe acest telefon. */
export interface BodyEntry extends BaseEntity {
  date: LocalDate;
  photos: Attachment[];
  measurements: Record<string, number>;
  notes?: string | null;
}

export type DoseMoment = 'morning' | 'midday' | 'evening' | 'bed';

export interface DoseSlot { id: ID; moment: DoseMoment; time: LocalTime }

export interface Supplement extends BaseEntity {
  name: string;
  brand?: string | null;
  dose: number;
  doseUnit: string;
  slots: DoseSlot[];
  frequency: { kind: 'daily' } | { kind: 'weekdays'; days: number[] } | { kind: 'every_n'; n: number };
  instructions?: string | null;
  reason?: string | null;
  startDate: LocalDate;
  endDate?: LocalDate | null;
  notify: boolean;
  stock?: { enabled: boolean; qty: number; unit: string; perDose: number; threshold: number; alertDays?: number | null } | null;
  status: 'active' | 'archived';
  pauses: { from: LocalDate; to: LocalDate | null }[];
  /** Doze uitate mutate de utilizator (doar „o dată la N zile”): de la `to` programul se numără din nou; `missed` rămâne omisă. */
  shifts?: { missed: LocalDate; to: LocalDate }[];
  /** Tratament: categorie (fier, vitamina D…), culoare de accent, text de notificare propriu. */
  category?: string | null;
  accent?: 'rose' | 'gold' | 'sage' | 'blue' | 'lavender' | null;
  notifyText?: string | null;
  /** Etapa următoare a aceluiași tratament (ex. D3 întreținere după D3 + K2). */
  phaseOf?: ID | null;
  /** Produsul trebuie confirmat înainte de începere; până atunci etapa nu se programează. */
  needsConfirmation?: boolean;
  /** „Fără …” în intervalul din jurul administrării (doar avertisment, nu mută nimic). */
  spacing?: { beforeMin: number; afterMin: number; avoid: string } | null;
}

export interface DoseLog extends BaseEntity {
  date: LocalDate;
  supplementId: ID;
  slotId: ID;
  status: 'taken' | 'skipped';
  at: Instant;
  /** cât s-a scăzut din stoc la confirmare (se adaugă înapoi la anulare) */
  stockDeducted: number;
}

export interface WellnessSettings extends BaseEntity {
  plan: PlanEntry[];
  weeklyGoal?: number | null;
  autoRest: boolean;
  defaultRestSec: number;
  workoutReminder?: LocalTime | null;
  /** „Remind me later” pentru un grup de suplimente */
  doseSnoozes: { date: LocalDate; time: LocalTime; until: Instant }[];
  /** Planuri pe perioade (ex. decembrie „Building the habit”, din ianuarie „Strength & Energy”). */
  planPhases?: { id: ID; from: LocalDate; label: string; plan: PlanEntry[] }[];
  moveGoals?: { dailyMin: number; weeklyIntenseMin: number } | null;
  hydration?: { goalMl: number; glassMl: number; ramp: { from: LocalDate; ml: number }[]; reminders: LocalTime[] } | null;
  sleep?: { targetHours: number; bedtime: LocalTime; wake: LocalTime; windDown: LocalTime | null } | null;
  /** Elementele Wellness care apar în Planner (suplimente, mișcare, consultații, rutina de seară). */
  timeline?: { doses: boolean; evening: boolean; eveningTime: LocalTime } | null;
}

export interface HydrationLog extends BaseEntity { date: LocalDate; ml: number; at: Instant }

export interface SleepLog extends BaseEntity {
  /** ziua trezirii */
  date: LocalDate;
  bed: LocalTime;
  wake: LocalTime;
  quality?: number | null;
  screensOff?: boolean | null;
}

export type CheckinKey = 'energy' | 'sleep' | 'focus' | 'mood' | 'stress' | 'effort' | 'digestion' | 'bloating' | 'transit';

export interface WellnessCheckin extends BaseEntity {
  /** duminica săptămânii evaluate */
  date: LocalDate;
  scores: Partial<Record<CheckinKey, number>>;
  note?: string | null;
}

export interface HealthItem extends BaseEntity {
  title: string;
  kind: 'consult' | 'investigation' | 'milestone' | 'tests';
  date?: LocalDate | null;
  time?: LocalTime | null;
  location?: string | null;
  doctor?: string | null;
  notes?: string | null;
  done: boolean;
  doneOn?: LocalDate | null;
  /** calculat automat (ex. analize la ~4 săptămâni după ultima doză de fier) până îl setezi tu */
  auto?: 'iron_end' | 'd3_end' | 'd3_maint_start' | 'tests_after_iron' | 'd3_maint_end' | null;
  attachments?: { id: ID; name: string; uri: string; mime?: string | null }[];
  remindDays?: number | null;
  order: number;
}

export interface Collections {
  profile: UserProfile;
  permissions: Permissions;
  categories: Category;
  tasks: Task;
  scheduleBlocks: ScheduleBlock;
  recurrences: Recurrence;
  overlapLinks: OverlapLink;
  projects: Project;
  milestones: Milestone;
  projectFiles: ProjectFile;
  goals: Goal;
  goalLinks: GoalLink;
  accounts: Account;
  transactions: Transaction;
  financeCategories: FinanceCategory;
  budgets: Budget;
  obligations: Obligation;
  savingGoals: SavingGoal;
  recipes: Recipe;
  mealPlans: MealPlan;
  shoppingLists: ShoppingList;
  shoppingItems: ShoppingItem;
  receipts: Receipt;
  inventory: InventoryItem;
  habits: Habit;
  habitLogs: HabitLog;
  routines: Routine;
  routineLogs: RoutineLog;
  cycleRecords: CycleRecord;
  cycleSettings: CycleSettings;
  symptomLogs: SymptomLog;
  notes: Note;
  inbox: InboxItem;
  conversations: Conversation;
  messages: Message;
  memory: MemoryItem;
  notifications: NotificationRecord;
  rituals: Ritual;
  focusSessions: FocusSession;
  externalMappings: ExternalMapping;
  skinProducts: SkinProduct;
  skinSchedules: SkinSchedule;
  skinRoutines: SkinRoutine;
  skinDayLogs: SkinDayLog;
  skinSettings: SkinSettings;
  skinDiary: SkinDiaryEntry;
  books: Book;
  readingSessions: ReadingSession;
  thoughts: Thought;
  bookCollections: BookCollection;
  readingYears: ReadingYear;
  readingSettings: ReadingSettings;
  workoutRoutines: WorkoutRoutine;
  planOverrides: PlanOverride;
  workouts: Workout;
  exercises: ExerciseDefinition;
  machineProfiles: MachineProfile;
  movementSettings: MovementSettings;
  trainingPrograms: TrainingProgram;
  plannedSessions: PlannedSession;
  movementChallenges: MovementChallenge;
  bodyEntries: BodyEntry;
  supplements: Supplement;
  doseLogs: DoseLog;
  wellnessSettings: WellnessSettings;
  hydrationLogs: HydrationLog;
  dayOverrides: DayOverride;
  sleepLogs: SleepLog;
  wellnessCheckins: WellnessCheckin;
  healthItems: HealthItem;
}

export type CollectionName = keyof Collections;

/** Colecții sensibile: izolate de Milo/căutare/notificări fără permisiune; criptate E2E la sincronizare. */
export const SENSITIVE_COLLECTIONS: readonly CollectionName[] = ['cycleRecords', 'symptomLogs', 'cycleSettings', 'bodyEntries'];
