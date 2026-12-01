import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./secret', () => ({ getAccessCode: () => 'cod', setAccessCode: () => undefined }));

import { createTask } from '@/domain/tasks';
import { MemoryAdapter } from './adapters/memory';
import { decode, encode, remoteStatus, restoreFrom, uploadBackup, userRecordCount } from './backup';
import { ensureDefaults } from './defaults';
import { Store } from './store';

/** Server fals, cu aceeași logică de bucăți ca /api/backup. */
let parts: Map<string, string>;
let meta: { rev: string; total: number; updated_at: string; meta: Record<string, unknown> } | null;
beforeEach(() => {
  parts = new Map();
  meta = null;
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    const b = JSON.parse(init.body);
    const ok = (o: unknown) => new Response(JSON.stringify(o), { status: 200 });
    if (b.op === 'status') return ok({ meta });
    if (b.op === 'put') { parts.set(`${b.rev}/${b.part}`, b.data); return ok({ ok: true }); }
    if (b.op === 'commit') {
      meta = { rev: b.rev, total: b.total, updated_at: new Date().toISOString(), meta: b.meta };
      for (const k of [...parts.keys()]) if (!k.startsWith(`${b.rev}/`)) parts.delete(k);
      return ok({ ok: true });
    }
    if (b.op === 'get') return ok({ data: parts.get(`${b.rev}/${b.part}`) });
    return new Response('{}', { status: 400 });
  });
});

async function newStore() {
  const s = new Store(new MemoryAdapter());
  await s.init();
  await ensureDefaults(s);
  return s;
}
const TZ = 'Europe/Bucharest';

describe('backup în cloud', () => {
  it('codare gzip ↔ text', async () => {
    const t = JSON.stringify({ a: 'ăîșț'.repeat(1000) });
    const e = await encode(t);
    expect(e.startsWith('gz:')).toBe(true);
    expect(e.length).toBeLessThan(t.length);
    expect(await decode(e)).toBe(t);
  });

  it('telefonul șters: o instalare nouă restaurează tot, fără datele despre ciclu', async () => {
    const a = await newStore();
    await createTask(a, { kind: 'task', title: 'Raport audit', isPriority: true, fixed: false, date: '2026-12-02', startTime: '10:00', durationMinutes: 60 }, TZ);
    await a.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection: 'cycleRecords', record: { ...a.base('manual'), startDate: '2026-11-20' } as never }] });
    expect(await uploadBackup(a)).toBe(true);
    expect(JSON.stringify(await decode([...parts.values()].join('')))).not.toContain('2026-11-20');

    const b = await newStore();
    expect(userRecordCount(b)).toBe(0);
    await restoreFrom(b, (await remoteStatus())!);
    expect(b.all('tasks').map((t) => t.title)).toEqual(['Raport audit']);
    expect(b.all('cycleRecords')).toHaveLength(0);
    expect(b.all('profile')).toHaveLength(1);
  });

  it('o instalare goală nu suprascrie un backup cu date', async () => {
    const a = await newStore();
    await createTask(a, { kind: 'task', title: 'X', isPriority: false, fixed: false, date: '2026-12-02', startTime: null, durationMinutes: null }, TZ);
    await uploadBackup(a);
    const rev = meta!.rev;
    const empty = await newStore();
    expect(await uploadBackup(empty, await remoteStatus())).toBe(false);
    expect(meta!.rev).toBe(rev);
  });

  it('backup mare: se împarte în bucăți și se reface identic', async () => {
    const a = await newStore();
    const big = Array.from({ length: 3_000_000 }, (_, i) => String.fromCharCode(33 + Math.floor(Math.random() * 90))).join('');
    await a.commit({ actor: 'user', kind: 'x', description: 'x', ops: [{ type: 'put', collection: 'notes', record: { ...a.base('manual'), title: 'Mare', body: big } as never }] });
    await uploadBackup(a);
    expect(meta!.total).toBeGreaterThan(1);
    const b = await newStore();
    await restoreFrom(b, meta as never);
    expect((b.all('notes')[0] as unknown as { body: string }).body).toBe(big);
  });
});
