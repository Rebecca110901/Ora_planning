/**
 * Așezarea proporțională a unei zile (spec cap. 4):
 *  - înălțimea = durata × scară (30/60/120 min → 1:2:4), fără deformări;
 *  - golurile păstrează scara;
 *  - activitățile suprapuse primesc coloane (benzi), conflictul rămâne vizibil;
 *  - o activitate scurtă cuprinsă într-una lungă (≥ 90 min și de cel puțin 2× mai lungă) se desenează
 *    deasupra ei, nu lângă: activitatea lungă rămâne pe toată lățimea, cea scurtă se vede clar peste.
 */
import { dayRange, localToInstant } from './time';
import type { LocalDate, Task } from './types';

export interface PlacedBlock {
  task: Task;
  top: number;
  height: number;
  lane: number;
  lanes: number;
  startMs: number;
  endMs: number;
  /** poziția orizontală, ca fracție din lățime (0–1) */
  left: number;
  width: number;
  /** activitate scurtă așezată PESTE una lungă care o cuprinde (ex. vitamina D în timpul programului) */
  overlay?: boolean;
}

export interface DayLayout {
  windowStart: number;
  windowEnd: number;
  height: number;
  blocks: PlacedBlock[];
  hours: { label: string; top: number }[];
}

/** Intervalul afișat în timeline (separat de intervalul zilei din profil, folosit pentru timp liber). */
export const TIMELINE_START = '06:00';
export const TIMELINE_END = '24:00';

export function layoutDay(
  tasks: Task[],
  date: LocalDate,
  tz: string,
  opts: { pxPerMinute: number; dayStart: string; dayEnd: string },
): DayLayout {
  const [d0, d1] = dayRange(date, tz);
  const dayStart = d0.getTime();
  const dayEnd = d1.getTime();
  const items = tasks
    .filter((t) => t.start && t.end && !t.deletedAt && !['cancelled', 'skipped'].includes(t.status))
    .map((t) => ({ t, s: Math.max(Date.parse(t.start!), dayStart), e: Math.min(Date.parse(t.end!), dayEnd) }))
    .filter((x) => x.e > x.s)
    .sort((a, b) => a.s - b.s || b.e - a.e);

  // Fereastra afișată: intervalul zilei din profil, extins cât să cuprindă orice activitate; aliniată la oră.
  let ws = localToInstant(date, opts.dayStart, tz).getTime();
  let we = opts.dayEnd === '24:00' || opts.dayEnd === '00:00' ? dayEnd : localToInstant(date, opts.dayEnd, tz).getTime();
  for (const x of items) {
    ws = Math.min(ws, x.s);
    we = Math.max(we, x.e);
  }
  const H = 3600000;
  ws = Math.max(dayStart, Math.floor((ws - dayStart) / H) * H + dayStart);
  we = Math.min(dayEnd, Math.ceil((we - dayStart) / H) * H + dayStart);
  const px = (ms: number) => (ms / 60000) * opts.pxPerMinute;

  // Activitățile scurte cuprinse într-una lungă stau deasupra ei (nu îi împart lățimea).
  type It = (typeof items)[number];
  const dur = (x: It) => x.e - x.s;
  const containerOf = new Map<It, It>();
  for (const it of items) {
    let best: It | null = null;
    for (const c of items) {
      if (c === it || c.s > it.s || c.e < it.e || dur(c) < 90 * 60000 || dur(c) < 2 * dur(it)) continue;
      if (!best || dur(c) < dur(best)) best = c;
    }
    if (best) containerOf.set(it, best);
  }
  // un container nu poate fi el însuși așezat peste altul (lanțurile se aplatizează)
  for (const [it, c] of containerOf) { let top = c; while (containerOf.has(top)) top = containerOf.get(top)!; containerOf.set(it, top); }
  const base = items.filter((x) => !containerOf.has(x));
  const over = items.filter((x) => containerOf.has(x));

  // Benzi: grupuri de activități care se suprapun tranzitiv.
  const blocks: PlacedBlock[] = [];
  const lanesFor = (list: It[], emit: (g: { item: It; lane: number }, lanes: number) => void) => {
    let group: { item: It; lane: number }[] = [];
    let groupEnd = -Infinity;
    const flush = () => {
      const lanes = Math.max(1, ...group.map((g) => g.lane + 1));
      for (const g of group) emit(g, lanes);
      group = [];
    };
    for (const it of list) {
      if (it.s >= groupEnd && group.length) flush();
      const laneEnds: number[] = [];
      for (const g of group) laneEnds[g.lane] = Math.max(laneEnds[g.lane] ?? -Infinity, g.item.e);
      let lane = laneEnds.findIndex((end) => end <= it.s);
      if (lane === -1) lane = laneEnds.length;
      group.push({ item: it, lane });
      groupEnd = Math.max(groupEnd, it.e);
    }
    if (group.length) flush();
  };
  const placed = new Map<It, PlacedBlock>();
  lanesFor(base, (g, lanes) => {
    const b: PlacedBlock = { task: g.item.t, top: px(g.item.s - ws), height: px(g.item.e - g.item.s), lane: g.lane, lanes, startMs: g.item.s, endMs: g.item.e, left: g.lane / lanes, width: 1 / lanes };
    placed.set(g.item, b);
    blocks.push(b);
  });
  // Peste container: retrase puțin de la marginea stângă, ca linia și titlul activității lungi să rămână vizibile.
  const byContainer = new Map<It, It[]>();
  for (const it of over) { const c = containerOf.get(it)!; byContainer.set(c, [...(byContainer.get(c) ?? []), it]); }
  for (const [c, list] of byContainer) {
    const cb = placed.get(c)!;
    const inset = cb.width * 0.1;
    const areaLeft = cb.left + inset, areaWidth = cb.width - inset - cb.width * 0.02;
    lanesFor(list, (g, lanes) => {
      blocks.push({ task: g.item.t, top: px(g.item.s - ws), height: px(g.item.e - g.item.s), lane: g.lane, lanes, startMs: g.item.s, endMs: g.item.e, left: areaLeft + (g.lane / lanes) * areaWidth, width: areaWidth / lanes, overlay: true });
    });
  }

  const hours: DayLayout['hours'] = [];
  const fmt = new Intl.DateTimeFormat('ro-RO', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let t = ws; t <= we; t += H) hours.push({ label: fmt.format(new Date(t)), top: px(t - ws) });

  return { windowStart: ws, windowEnd: we, height: px(we - ws), blocks, hours };
}
