/**
 * Așezarea proporțională a unei zile (spec cap. 4):
 *  - înălțimea = durata × scară (30/60/120 min → 1:2:4), fără deformări;
 *  - golurile păstrează scara;
 *  - activitățile suprapuse primesc coloane (benzi), conflictul rămâne vizibil.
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

  // Benzi: grupuri de activități care se suprapun tranzitiv.
  const blocks: PlacedBlock[] = [];
  let group: { item: (typeof items)[number]; lane: number }[] = [];
  let groupEnd = -Infinity;
  const flush = () => {
    const lanes = Math.max(1, ...group.map((g) => g.lane + 1));
    for (const g of group) {
      blocks.push({ task: g.item.t, top: px(g.item.s - ws), height: px(g.item.e - g.item.s), lane: g.lane, lanes, startMs: g.item.s, endMs: g.item.e });
    }
    group = [];
  };
  for (const it of items) {
    if (it.s >= groupEnd && group.length) flush();
    const laneEnds: number[] = [];
    for (const g of group) laneEnds[g.lane] = Math.max(laneEnds[g.lane] ?? -Infinity, g.item.e);
    let lane = laneEnds.findIndex((end) => end <= it.s);
    if (lane === -1) lane = laneEnds.length;
    group.push({ item: it, lane });
    groupEnd = Math.max(groupEnd, it.e);
  }
  if (group.length) flush();

  const hours: DayLayout['hours'] = [];
  const fmt = new Intl.DateTimeFormat('ro-RO', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let t = ws; t <= we; t += H) hours.push({ label: fmt.format(new Date(t)), top: px(t - ws) });

  return { windowStart: ws, windowEnd: we, height: px(we - ws), blocks, hours };
}
