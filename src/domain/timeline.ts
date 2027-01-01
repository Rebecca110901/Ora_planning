/**
 * Așezarea proporțională a unei zile (spec cap. 4) + Parallel Activities:
 *  - înălțimea = durata × scară (30/60/120 min → 1:2:4); golurile păstrează scara;
 *  - o activitate foarte scurtă primește o înălțime minimă (`minCard`), cât să i se citească titlul;
 *  - activitatea secundară (`nested`, sau implicit: suplimentul în timpul programului) se desenează
 *    ÎN cardul celei principale, la intervalul ei real, ușor retrasă;
 *  - activitățile simultane (în paralel sau în conflict) se STIVUIESC pe verticală, pe toată lățimea,
 *    fără să le trunchiem titlurile; orele reale nu se schimbă — doar spațierea timeline-ului se
 *    lărgește local, ca grupul să nu acopere activitățile următoare;
 *  - modul `lanes` (vederea săptămânală, coloane înguste) păstrează benzile alăturate.
 */
import { overlapPairs, relationBetween } from './parallel';
import { dayRange, localToInstant } from './time';
import type { LocalDate, OverlapLink, Task } from './types';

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
  /** activitate secundară integrată în cardul alteia (ex. vitamina D în timpul programului) */
  overlay?: boolean;
  /** id-ul activității principale (pentru `overlay`) */
  nestedIn?: string;
  /** grupul stivuit din care face parte */
  group?: string;
  /** conflict păstrat ca atare */
  conflict?: boolean;
  /** confirmată „în paralel” cu altă activitate */
  parallel?: boolean;
  /** are activități integrate */
  hasNested?: boolean;
}

export interface BlockGroup {
  id: string;
  /** `overlap` = suprapunere fără conflict activ (ex. una e deja finalizată) */
  kind: 'parallel' | 'conflict' | 'overlap';
  top: number;
  height: number;
  count: number;
  startMs: number;
  endMs: number;
  taskIds: string[];
}

export interface DayLayout {
  windowStart: number;
  windowEnd: number;
  height: number;
  blocks: PlacedBlock[];
  groups: BlockGroup[];
  hours: { label: string; top: number }[];
  /** poziția verticală a unui moment (ține cont de grupurile stivuite) */
  yAt: (ms: number) => number;
}

/** Intervalul afișat în timeline (separat de intervalul zilei din profil, folosit pentru timp liber). */
export const TIMELINE_START = '06:00';
export const TIMELINE_END = '24:00';

/** Geometria grupurilor stivuite (px). */
export const STACK = { header: 26, card: 58, nestedExtra: 40, gap: 6, pad: 6 };

export function layoutDay(
  tasks: Task[],
  date: LocalDate,
  tz: string,
  opts: {
    pxPerMinute: number; dayStart: string; dayEnd: string; links?: OverlapLink[]; mode?: 'stack' | 'lanes';
    /** înălțimea titlului cardului principal: o activitate integrată care începe în dreptul lui se mută spre dreapta, ca titlul să rămână lizibil */
    titleStrip?: number;
    /** înălțimea vizuală minimă a unei activități (px), ca titlul să se vadă; durata și orele rămân cele reale */
    minCard?: number;
    minOverlay?: number;
  },
): DayLayout {
  const links = opts.links ?? [];
  const mode = opts.mode ?? 'stack';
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

  // 1. Activitățile secundare: în cardul celei principale (relație `nested` sau implicită — suplimentele).
  type It = (typeof items)[number];
  const dur = (x: It) => x.e - x.s;
  const holds = (c: It, it: It) => c.s <= it.s && c.e >= it.e;
  const containerOf = new Map<It, It>();
  for (const it of items) {
    let best: It | null = null;
    for (const c of items) {
      if (c === it || !holds(c, it)) continue;
      const r = relationBetween(c.t, it.t, date, links);
      if (r?.mode !== 'nested' || r.primaryId !== c.t.id) continue;
      if (!best || dur(c) < dur(best)) best = c;
    }
    if (best) containerOf.set(it, best);
  }
  // un container nu poate fi el însuși integrat în altul (lanțurile se aplatizează)
  for (const [it, c] of containerOf) {
    let top = c;
    const seen = new Set<It>([it]);
    while (containerOf.has(top) && !seen.has(top)) { seen.add(top); top = containerOf.get(top)!; }
    if (top === it) containerOf.delete(it); else containerOf.set(it, top);
  }
  const base = items.filter((x) => !containerOf.has(x));
  const over = items.filter((x) => containerOf.has(x));
  const childCount = new Map<It, number>();
  for (const it of over) childCount.set(containerOf.get(it)!, (childCount.get(containerOf.get(it)!) ?? 0) + 1);

  // 2. Conflicte și paralele (perechi active care se suprapun).
  const pairs = overlapPairs(tasks, date, tz, links);
  const conflictIds = new Set<string>();
  const parallelIds = new Set<string>();
  for (const p of pairs) {
    if (p.mode === 'conflict') { conflictIds.add(p.a.id); conflictIds.add(p.b.id); }
    if (p.mode === 'parallel') { parallelIds.add(p.a.id); parallelIds.add(p.b.id); }
  }

  // 3. Grupuri: activități principale care se suprapun tranzitiv.
  const clusters: It[][] = [];
  {
    let cur: It[] = [];
    let end = -Infinity;
    for (const it of base) {
      if (cur.length && it.s >= end) { clusters.push(cur); cur = []; end = -Infinity; }
      cur.push(it);
      end = Math.max(end, it.e);
    }
    if (cur.length) clusters.push(cur);
  }

  // 4. Spațiere: un grup stivuit primește înălțimea de care are nevoie; restul zilei rămâne proporțional.
  const stacked = mode === 'stack' ? clusters.filter((c) => c.length > 1) : [];
  const seg = stacked.map((c) => {
    const S = Math.min(...c.map((x) => x.s)), E = Math.max(...c.map((x) => x.e));
    const cards = c.map((x) => STACK.card + ((childCount.get(x) ?? 0) > 0 ? STACK.nestedExtra : 0));
    const need = STACK.header + cards.reduce((a, b) => a + b, 0) + STACK.gap * (c.length - 1) + STACK.pad;
    return { c, S, E, cards, need, extra: Math.max(0, need - px(E - S)) };
  });
  // O activitate scurtă, singură: dacă până la următoarea nu e loc pentru un card lizibil, timeline-ul se lărgește local.
  const minCard = opts.minCard ?? 0;
  if (mode === 'stack' && minCard) clusters.forEach((c, i) => {
    const E = Math.max(...c.map((x) => x.e));
    if (c.length > 1 || px(E - c[0].s) >= minCard) return;
    const next = clusters[i + 1]?.[0].s ?? we;
    seg.push({ c, S: c[0].s, E, cards: [], need: minCard, extra: Math.max(0, minCard - px(next - c[0].s)) });
  });
  seg.sort((a, b) => a.S - b.S);
  const yAt = (ms: number) => {
    let y = px(ms - ws);
    for (const g of seg) {
      if (ms >= g.E) y += g.extra;
      else if (ms > g.S) y += (g.extra * (ms - g.S)) / (g.E - g.S);
    }
    return y;
  };

  const blocks: PlacedBlock[] = [];
  const groups: BlockGroup[] = [];
  const placed = new Map<It, PlacedBlock>();
  const flags = (t: Task) => ({ conflict: conflictIds.has(t.id), parallel: parallelIds.has(t.id) });

  /** `minMs` = cât ține vizual cea mai scurtă activitate: cele aproape una de alta stau alăturate, nu una peste alta */
  const lanesFor = (list: It[], emit: (g: { item: It; lane: number }, lanes: number) => void, minMs = 0) => {
    const shownEnd = (x: It) => Math.max(x.e, x.s + minMs);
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
      for (const g of group) laneEnds[g.lane] = Math.max(laneEnds[g.lane] ?? -Infinity, shownEnd(g.item));
      let lane = laneEnds.findIndex((end) => end <= it.s);
      if (lane === -1) lane = laneEnds.length;
      group.push({ item: it, lane });
      groupEnd = Math.max(groupEnd, shownEnd(it));
    }
    if (group.length) flush();
  };

  const stackedSet = new Set(stacked);
  for (const c of clusters) {
    if (stackedSet.has(c)) {
      const g = seg.find((x) => x.c === c)!;
      const top = yAt(g.S);
      const height = yAt(g.E) - top;
      const id = `g_${c[0].t.id}`;
      const kind: BlockGroup['kind'] = c.some((x) => conflictIds.has(x.t.id)) ? 'conflict' : c.some((x) => parallelIds.has(x.t.id)) ? 'parallel' : 'overlap';
      groups.push({ id, kind, top, height, count: c.length, startMs: g.S, endMs: g.E, taskIds: c.map((x) => x.t.id) });
      // spațiul rămas (când grupul e mai înalt decât minimul) se împarte proporțional cu durata
      const spare = Math.max(0, height - g.need);
      const total = c.reduce((a, x) => a + dur(x), 0);
      let y = top + STACK.header;
      c.forEach((x, i) => {
        const h = g.cards[i] + (spare * dur(x)) / total;
        const b: PlacedBlock = { task: x.t, top: y, height: h, lane: i, lanes: c.length, startMs: x.s, endMs: x.e, left: 0, width: 1, group: id, hasNested: (childCount.get(x) ?? 0) > 0, ...flags(x.t) };
        placed.set(x, b);
        blocks.push(b);
        y += h + STACK.gap;
      });
    } else {
      lanesFor(c, (gl, lanes) => {
        const x = gl.item;
        let top = yAt(x.s);
        let height = yAt(x.e) - top;
        if (height < minCard) {
          // pe coloanele înguste (săptămână) orele rămân aliniate între zile: cardul crește în sus cât e liber, apoi în jos
          if (mode === 'lanes') {
            const before = Math.max(ws, ...base.filter((o) => o !== x && o.e <= x.s).map((o) => o.e));
            const after = Math.min(we, ...base.filter((o) => o !== x && o.s >= x.e).map((o) => o.s));
            top -= Math.min(Math.max(0, minCard - (yAt(after) - top)), top - yAt(before));
          }
          height = minCard;
        }
        const b: PlacedBlock = { task: x.t, top, height, lane: gl.lane, lanes, startMs: x.s, endMs: x.e, left: gl.lane / lanes, width: 1 / lanes, hasNested: (childCount.get(x) ?? 0) > 0, ...flags(x.t) };
        placed.set(x, b);
        blocks.push(b);
      });
    }
  }

  // 5. Activitățile integrate: la intervalul lor real, în interiorul cardului principal, ușor retrase.
  const minOverlay = opts.minOverlay ?? 0;
  const byContainer = new Map<It, It[]>();
  for (const it of over) { const c = containerOf.get(it)!; byContainer.set(c, [...(byContainer.get(c) ?? []), it]); }
  for (const [c, list] of byContainer) {
    const cb = placed.get(c)!;
    const scale = cb.height / Math.max(1, c.e - c.s);
    const strip = opts.titleStrip ?? 0;
    // retragere mică; dacă vreo activitate integrată începe în dreptul titlului, toate stau în dreapta lui
    const underTitle = strip > 0 && list.some((it) => (it.s - c.s) * scale < strip);
    const inset = underTitle ? cb.width * 0.44 : mode === 'stack' ? cb.width * 0.12 : cb.width * 0.1;
    const areaLeft = cb.left + inset, areaWidth = cb.width - inset - cb.width * 0.02;
    lanesFor(list, (g, lanes) => {
      const real = (g.item.e - g.item.s) * scale;
      const height = Math.max(real, minOverlay);
      // centrat pe ora reală, fără să iasă din cardul principal
      const top = Math.max(cb.top, Math.min(cb.top + (g.item.s - c.s) * scale - (height - real) / 2, cb.top + cb.height - height));
      blocks.push({
        task: g.item.t, top, height, lane: g.lane, lanes, startMs: g.item.s, endMs: g.item.e,
        left: areaLeft + (g.lane / lanes) * areaWidth, width: areaWidth / lanes, overlay: true, nestedIn: c.t.id, group: cb.group, ...flags(g.item.t),
      });
    }, minOverlay / scale);
  }

  const hours: DayLayout['hours'] = [];
  const fmt = new Intl.DateTimeFormat('ro-RO', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let t = ws; t <= we; t += H) hours.push({ label: fmt.format(new Date(t)), top: yAt(t) });

  return { windowStart: ws, windowEnd: we, height: yAt(we), blocks, groups, hours, yAt };
}
