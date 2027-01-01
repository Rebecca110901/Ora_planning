/** Catalogul modulelor din My Life și etapa în care sunt livrate (spec cap. 3, 21). */
import type { ModuleId } from './types';

export interface ModuleInfo {
  id: ModuleId;
  title: string;
  icon: string;
  stage: number;
  description: string;
}

export const MODULES: ModuleInfo[] = [
  { id: 'projects', title: 'Projects', icon: 'folder', stage: 3, description: 'Proiecte personale: pași, sarcini grupate, notițe și buget opțional.' },
  { id: 'goals', title: 'Goals', icon: 'target', stage: 3, description: 'Obiective anuale, trimestriale și lunare, legate de proiecte și obiceiuri.' },
  { id: 'finance', title: 'Finance', icon: 'wallet', stage: 4, description: 'Conturi, tranzacții, bugete, obligații și economii — evidență manuală.' },
  { id: 'kitchen', title: 'My kitchen', icon: 'utensils', stage: 4, description: 'Meniu săptămânal, rețete și inventar opțional.' },
  { id: 'shopping', title: 'Shopping', icon: 'shopping-bag', stage: 4, description: 'Liste pe magazine, shopping mode și bonuri.' },
  { id: 'habits', title: 'My habits', icon: 'sprout', stage: 3, description: 'Obiceiuri, rutine și tracker lunar.' },
  { id: 'wellness', title: 'Wellness', icon: 'activity', stage: 5, description: 'Suplimente, hidratare, somn și recuperare.' },
  { id: 'movement', title: 'Movement', icon: 'dumbbell', stage: 5, description: 'Antrenamente, plan, provocări și progres.' },
  { id: 'skin', title: 'Skin Ritual', icon: 'sparkles', stage: 5, description: 'Rutina de îngrijire a tenului: dimineața, seara, produse și jurnal.' },
  { id: 'reading', title: 'Reading Room', icon: 'book', stage: 5, description: 'Lecturi, bibliotecă, idei de păstrat și challenge-ul anual.' },
  { id: 'cycle', title: 'My cycle', icon: 'flower', stage: 5, description: 'Calendar menstrual privat, criptat end-to-end.' },
  { id: 'notes', title: 'My notes', icon: 'notebook', stage: 3, description: 'Notițe, idei și atașamente introduse explicit.' },
  { id: 'inbox', title: 'Inbox', icon: 'inbox', stage: 3, description: 'Brain dump: captură rapidă, organizată apoi cu Milo.' },
];

/**
 * Meniul My Life: grupele și ordinea lor. Finance, Inbox și Goals nu mai apar aici, dar datele, ecranele
 * și legăturile lor (Insights, rapoarte, notificări, Milo) rămân neschimbate.
 */
export const LIFE_MENU: { title: string; items: ModuleId[] }[] = [
  { title: 'Ritualuri și echilibru', items: ['habits', 'movement', 'wellness', 'skin', 'cycle'] },
  { title: 'Viața de zi cu zi', items: ['kitchen', 'shopping'] },
  { title: 'Planuri și pasiuni', items: ['projects', 'reading', 'notes'] },
];

/** Modulele scoase din meniu nu apar nici în rezultatele căutării (Milo le vede în continuare, după permisiuni). */
export const SEARCH_ACCESS = { goals: false, inbox: false } as const;
