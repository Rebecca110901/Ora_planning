/**
 * Routerul local al lui Milo (fără apeluri AI): alege modelul, instrumentele și contextul
 * potrivite mesajului. Haiku pentru conversații și cereri simple, Sonnet pentru planificare,
 * reorganizare, analiză sau cereri care ating mai multe module. Haiku poate escalada singur.
 */
import { TOOL_GROUPS, type ToolGroup } from './toolNames';

export type Tier = 'haiku' | 'sonnet';
export type Intent = 'casual' | 'support' | 'practical' | 'planning';

export interface Route {
  tier: Tier;
  intent: Intent;
  groups: ToolGroup[];
  /** câte zile de program intră în context (1 = azi, 2 = azi + mâine, 7 = săptămâna) */
  days: 1 | 2 | 7;
  /** rânduri de stare din alte module (proiecte, obiceiuri, wellness…) */
  modules: ModuleLine[];
  effort: 'low' | 'medium';
  maxSteps: number;
  /** de ce a ales așa (pentru teste și diagnostic, nu ajunge la model) */
  why: string;
}

export type ModuleLine = 'projects' | 'goals' | 'habits' | 'inbox' | 'wellness' | 'skin' | 'reading';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const KEYS: Record<ToolGroup, RegExp> = {
  planner: /\b(azi|astazi|maine|poimaine|ieri|program|agenda|ziua|zilei|dimineata|seara|seara asta|dupa-amiaza|weekend|luni|marti|miercuri|joi|vineri|sambata|duminica|saptaman|task|sarcin|activitat|eveniment|intalnire|programeaz|muta|amana|reprogram|termin|gata cu|am facut|liber|ora \d|la \d{1,2}(:\d\d)?\b|ce am de facut|ce am|in timp ce|in timpul|in paralel|simultan|in acelasi timp|cat (timp )?(creste|dospeste|fierbe|se coace))/,
  projects: /\b(proiect|obiectiv|goal|etap|milestone|deadline|termenul|termen limita|concurs|examen|lectii)/,
  habits: /\b(obicei|am baut|apa\b|am citit|meditat|rutina|streak|bifat)/,
  notes: /\b(nota|notit|inbox|idee|idei|unde am|cand am|cauta|gaseste|am notat|brain ?dump|scrie undeva)/,
  finance: /\b(bani|lei\b|ron\b|euro|cheltu|buget|platit|plata|plati|factur|salariu|economi|incasat|datorie|abonament)/,
  kitchen: /\b(gat|reteta|retete|mancare|cina|cinei|pranz|mic dejun|meniu|cumparatur|lista de|shopping|ingredient|frigider|kaufland|lidl|lapte|paine|oua)/,
  cycle: /\b(ciclu|menstru|period|ovulat|simptom)/,
  memory: /\b(tine minte|retine|sa stii|uita|nu mai tine|de acum (inainte|incolo)|prefer|nu-?mi place|imi place|nu vreau sa)/,
};

const PLANNING = /\b(organizeaz|reorganiz|planifica|planific|fa-mi (un )?plan|ajuta-ma sa (imi )?(organizez|planific)|saptamana (viitoare|urmatoare|asta)|urmatoarea saptamana|prea mult|prea multe|supraincarc|incarcat|nu reusesc|prioritiz|analiz|compar|strategie|de ce nu|cum sa|echilibr|restructur|imparte|ordine)/;
const SUPPORT = /\b(nu am energie|fara energie|obosit|epuizat|trist|stres|stresat|anxio|coplesit|nu mai pot|nu ma simt|ma doare|zi grea|zi proasta|demotivat|nu am chef|plang|singur)/;
const CASUAL = /^(buna|salut|hei|hey|neata|buna dimineata|buna seara|noapte buna|ce faci|ce mai faci|mersi|multumesc|ms|haha|hahaha|:\)|ok|super|perfect|wow)\b/;
const FOLLOW_UP = /^(da|nu|ok|okay|bine|sigur|exact|asa|mersi|multumesc|mai tarziu|nu asta|nu, |muta-?le|muta-?l|muta-?o|pe toate|doar|si |dar |atunci|perfect|hai|confirm|anuleaza|lasa)/;

export interface RouteInput {
  text: string;
  /** ruta mesajului anterior din aceeași conversație (pentru „da”, „mută-le pe mâine”) */
  previous?: Pick<Route, 'tier' | 'intent' | 'groups'> | null;
  /** permisiunile pe module (cycle e implicit false) */
  access?: Partial<Record<string, boolean>>;
}

const GROUP_LINES: Partial<Record<ToolGroup, ModuleLine[]>> = {
  projects: ['projects', 'goals'], habits: ['habits'], notes: ['inbox'],
};

export function route(input: RouteInput): Route {
  const raw = input.text.trim();
  const t = fold(raw);
  const words = t.split(/\s+/).filter(Boolean).length;
  const allowed = (g: ToolGroup) => {
    const a = input.access ?? {};
    if (g === 'cycle') return a.cycle === true;
    const mod: Partial<Record<ToolGroup, string>> = { projects: 'projects', habits: 'habits', notes: 'notes', finance: 'finance', kitchen: 'kitchen' };
    return !mod[g] || a[mod[g]!] !== false;
  };
  const hits = (Object.keys(KEYS) as ToolGroup[]).filter((g) => g !== 'memory' && KEYS[g].test(t) && allowed(g));
  const memoryHit = KEYS.memory.test(t);
  const planning = PLANNING.test(t) || raw.length > 320 || hits.filter((g) => g !== 'planner').length >= 2;
  const support = SUPPORT.test(t);
  const prev = input.previous ?? null;

  // Continuarea unei discuții: „da”, „mută-le pe mâine”, „nu asta voiam” → aceeași rută (și același model).
  if (prev && words <= 6 && (FOLLOW_UP.test(t) || hits.length === 0)) {
    const groups = uniq<ToolGroup>([...prev.groups, ...hits, 'memory']);
    return build(prev.tier, prev.intent, groups, 'continuare');
  }

  if (planning) {
    const groups = uniq(['planner', ...hits, 'notes', 'memory'] as ToolGroup[]).filter(allowed);
    return build('sonnet', 'planning', groups, 'planificare / mai multe module');
  }
  if (support) {
    return build('haiku', 'support', uniq(['planner', ...hits, 'memory'] as ToolGroup[]), 'sprijin');
  }
  if (!hits.length && (CASUAL.test(t) || words <= 4)) {
    return build('haiku', 'casual', uniq(['planner', 'memory'] as ToolGroup[]), 'conversație');
  }
  const groups = uniq<ToolGroup>([...(hits.length ? hits : (['planner', 'notes'] as ToolGroup[])), 'memory']);
  return build('haiku', 'practical', groups, memoryHit ? 'practic + memorie' : 'practic');
}

function uniq<T>(xs: T[]) { return [...new Set(xs)]; }

function build(tier: Tier, intent: Intent, groups: ToolGroup[], why: string): Route {
  const modules = uniq(groups.flatMap((g) => GROUP_LINES[g] ?? []));
  if (intent === 'support' || intent === 'planning') modules.push('wellness', 'habits');
  if (intent === 'planning') modules.push('projects', 'goals');
  return {
    tier, intent, groups,
    days: intent === 'planning' ? 7 : intent === 'casual' ? 1 : 2,
    modules: uniq(modules),
    effort: intent === 'casual' ? 'low' : 'medium',
    maxSteps: tier === 'sonnet' ? 6 : 4,
    why,
  };
}

/** Ruta după escaladare: Sonnet, cu toate grupurile permise. */
export function escalated(r: Route, access?: Partial<Record<string, boolean>>): Route {
  const all = (Object.keys(TOOL_GROUPS) as ToolGroup[]).filter((g) => g !== 'cycle' || access?.cycle === true);
  return { ...r, tier: 'sonnet', intent: r.intent === 'casual' ? 'practical' : r.intent, groups: all, days: 7, modules: ['projects', 'goals', 'habits', 'inbox', 'wellness'], effort: 'medium', maxSteps: 6, why: `${r.why} → escaladat` };
}

/** Rânduri de stare din alte module pe care le pot cere cuvintele mesajului. */
export function extraModules(text: string): ModuleLine[] {
  const t = fold(text);
  const out: ModuleLine[] = [];
  if (/\b(somn|dormit|energie|miscare|plimbare|sala\b|sport|supliment|vitamin|fier\b|apa\b|hidrat|wellness)/.test(t)) out.push('wellness');
  if (/\b(carte|carti|citit|citesc|lectur|pagini)/.test(t)) out.push('reading');
  if (/\b(ten|skincare|crema|ser|spf)\b/.test(t)) out.push('skin');
  return out;
}
