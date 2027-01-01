/** Catalogul modulelor din My Life și etapa în care sunt livrate (spec cap. 3, 21). */
import type { ModuleId } from './types';

export interface ModuleInfo {
  id: ModuleId;
  title: string;
  group: 'plans' | 'daily' | 'me';
  icon: string;
  stage: number;
  description: string;
}

export const MODULES: ModuleInfo[] = [
  { id: 'projects', title: 'Projects', group: 'plans', icon: 'folder', stage: 3, description: 'Proiecte cu etape, sarcini, resurse și buget opțional.' },
  { id: 'goals', title: 'Goals', group: 'plans', icon: 'target', stage: 3, description: 'Obiective anuale, trimestriale și lunare, legate de proiecte și obiceiuri.' },
  { id: 'finance', title: 'Finance', group: 'daily', icon: 'wallet', stage: 4, description: 'Conturi, tranzacții, bugete, obligații și economii — evidență manuală.' },
  { id: 'kitchen', title: 'My kitchen', group: 'daily', icon: 'utensils', stage: 4, description: 'Meniu săptămânal, rețete și inventar opțional.' },
  { id: 'shopping', title: 'Shopping', group: 'daily', icon: 'shopping-bag', stage: 4, description: 'Liste pe magazine, shopping mode și bonuri.' },
  { id: 'habits', title: 'My habits', group: 'me', icon: 'sprout', stage: 3, description: 'Obiceiuri, rutine și tracker lunar.' },
  { id: 'wellness', title: 'Wellness', group: 'me', icon: 'activity', stage: 5, description: 'Suplimente, hidratare, somn și recuperare.' },
  { id: 'movement', title: 'Movement', group: 'me', icon: 'dumbbell', stage: 5, description: 'Antrenamente, plan, provocări și progres.' },
  { id: 'skin', title: 'Skin Ritual', group: 'me', icon: 'sparkles', stage: 5, description: 'Rutina de îngrijire a tenului: dimineața, seara, produse și jurnal.' },
  { id: 'reading', title: 'Reading Room', group: 'me', icon: 'book', stage: 5, description: 'Lecturi, bibliotecă, idei de păstrat și challenge-ul anual.' },
  { id: 'cycle', title: 'My cycle', group: 'me', icon: 'flower', stage: 5, description: 'Calendar menstrual privat, criptat end-to-end.' },
  { id: 'notes', title: 'My notes', group: 'me', icon: 'notebook', stage: 3, description: 'Notițe, idei și atașamente introduse explicit.' },
  { id: 'inbox', title: 'Inbox', group: 'me', icon: 'inbox', stage: 3, description: 'Brain dump: captură rapidă, organizată apoi cu Milo.' },
];

export const GROUP_TITLES: Record<ModuleInfo['group'], string> = {
  plans: 'Planuri și aspirații',
  daily: 'Viața de zi cu zi',
  me: 'Pentru mine',
};
