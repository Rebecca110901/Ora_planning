/**
 * Numele instrumentelor lui Milo, pe grupuri. Fără importuri: e folosit și de funcția serverless,
 * care acceptă doar aceste nume (orice alt instrument trimis la proxy e refuzat).
 */
export const TOOL_GROUPS = {
  planner: ['get_day', 'find_free_slot', 'create_task', 'create_recurring', 'move_task', 'update_task', 'complete_task', 'postpone_task', 'delete_task', 'set_overlap'],
  projects: ['get_project', 'create_project_plan', 'add_project_task', 'update_project', 'get_goal', 'create_goal', 'update_goal'],
  habits: ['get_habits', 'log_habit', 'create_habit', 'create_routine'],
  notes: ['search_data', 'add_to_inbox', 'create_note'],
  finance: ['get_finance', 'add_transaction', 'add_obligation', 'settle_obligation', 'set_budget'],
  kitchen: ['get_kitchen', 'plan_meal', 'create_recipe', 'add_to_shopping', 'get_shopping'],
  cycle: ['get_cycle', 'log_cycle_day'],
  memory: ['remember', 'forget'],
} as const;

export type ToolGroup = keyof typeof TOOL_GROUPS;

/** Instrumente care doar citesc: nu cer confirmare. Toate celelalte modifică date → propunere. */
export const READ_TOOLS = new Set<string>(['get_day', 'find_free_slot', 'get_project', 'get_goal', 'get_habits', 'search_data', 'get_finance', 'get_kitchen', 'get_shopping', 'get_cycle']);

/** Instrumentul prin care Haiku cere ajutorul lui Sonnet (nu e un instrument de date). */
export const ESCALATE_TOOL = 'ask_senior';

export const ALL_TOOL_NAMES = new Set<string>([...Object.values(TOOL_GROUPS).flat(), ESCALATE_TOOL]);
