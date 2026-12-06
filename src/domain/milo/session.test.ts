import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { buildHistory, sessionStart } from './agent';

const TZ = 'Europe/Bucharest';
let n = 0;
const msg = (role: 'user' | 'milo', at: string, extra: Partial<Message> = {}): Message => ({
  id: `m${n++}`, createdAt: at, updatedAt: at, deletedAt: null, source: 'manual', conversationId: 'c', role, text: role, actionIds: [], links: [],
  ...(role === 'milo' ? { apiTurns: [{ role: 'assistant', content: [{ type: 'text', text: 'ok' }] }] } : {}), ...extra,
} as unknown as Message);

describe('conversații separate pentru Milo', () => {
  const yesterday = [msg('user', '2026-12-05T18:00:00Z'), msg('milo', '2026-12-05T18:00:05Z')];
  it('discuția de ieri nu mai e trimisă ca istoric azi', () => {
    const now = new Date('2026-12-06T09:00:00Z');
    const from = sessionStart(yesterday, now, TZ)!;
    expect(buildHistory(yesterday.filter((m) => m.createdAt >= from))).toHaveLength(0);
  });
  it('în aceeași discuție (pauze scurte) istoricul rămâne', () => {
    const today = [...yesterday, msg('user', '2026-12-06T08:00:00Z'), msg('milo', '2026-12-06T08:00:04Z'), msg('user', '2026-12-06T08:40:00Z'), msg('milo', '2026-12-06T08:40:03Z')];
    const from = sessionStart(today, new Date('2026-12-06T09:00:00Z'), TZ)!;
    expect(from).toBe('2026-12-06T08:00:00Z');
    expect(buildHistory(today.filter((m) => m.createdAt >= from))).toHaveLength(4);
  });
  it('o pauză de peste 3 ore în aceeași zi începe o conversație nouă; briefingul nu contează', () => {
    const today = [msg('user', '2026-12-06T06:00:00Z'), msg('milo', '2026-12-06T06:00:04Z'), msg('milo', '2026-12-06T08:30:00Z', { ritualKey: 'morning', apiTurns: undefined })];
    const now = new Date('2026-12-06T10:00:00Z');
    expect(sessionStart(today, now, TZ)).toBe(now.toISOString());
  });
});
