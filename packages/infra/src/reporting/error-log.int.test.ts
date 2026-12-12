import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';

import { DrizzleErrorLogQuery, DrizzleErrorLogRepository } from './drizzle-error-log';

const db = useTestDatabase();
const repository = new DrizzleErrorLogRepository(db);
const query = new DrizzleErrorLogQuery(db);

const id = (n: number) => `00000000-0000-7000-8000-${n.toString().padStart(12, '0')}`;
const NO_FILTER = { apps: undefined, levels: undefined, from: undefined, to: undefined };

async function append(
  n: number,
  values: {
    readonly app?: 'gestion' | 'agent' | 'web';
    readonly level?: 'error' | 'fatal';
    readonly at?: string;
  } = {},
) {
  await repository.append({
    id: id(n),
    occurredAt: new Date(values.at ?? '2026-12-12T10:00:00Z'),
    app: values.app ?? 'gestion',
    level: values.level ?? 'error',
    message: `error ${String(n)}`,
    errorType: undefined,
    errorMessage: undefined,
    stack: undefined,
    context: undefined,
  });
}

describe('DrizzleErrorLogRepository', () => {
  it('stores and finds an error with its stack and context', async () => {
    await repository.append({
      id: id(1),
      occurredAt: new Date('2026-12-12T10:00:00Z'),
      app: 'agent',
      level: 'fatal',
      message: 'Agent crashed',
      errorType: 'TypeError',
      errorMessage: 'x is undefined',
      stack: 'TypeError: x is undefined\n    at run (a.ts:1:1)',
      context: { component: 'whatsapp', attempts: 2, nested: { ok: true, list: [1, null] } },
    });

    expect(await query.find(id(1))).toEqual({
      id: id(1),
      occurredAt: new Date('2026-12-12T10:00:00Z'),
      app: 'agent',
      level: 'fatal',
      message: 'Agent crashed',
      errorType: 'TypeError',
      errorMessage: 'x is undefined',
      stack: 'TypeError: x is undefined\n    at run (a.ts:1:1)',
      context: { component: 'whatsapp', attempts: 2, nested: { ok: true, list: [1, null] } },
    });
    expect(await query.find(id(9))).toBeUndefined();
  });
});

describe('DrizzleErrorLogQuery.list', () => {
  it('filters by app, level and time window', async () => {
    await append(1, { app: 'gestion', level: 'error', at: '2026-12-10T10:00:00Z' });
    await append(2, { app: 'agent', level: 'fatal', at: '2026-12-11T10:00:00Z' });
    await append(3, { app: 'web', level: 'error', at: '2026-12-11T20:00:00Z' });
    await append(4, { app: 'web', level: 'error', at: '2026-12-12T10:00:00Z' });

    const page = await query.list(
      {
        apps: ['agent', 'web'],
        levels: ['error'],
        from: new Date('2026-12-11T03:00:00Z'),
        to: new Date('2026-12-12T03:00:00Z'),
      },
      { offset: 0, limit: 10, direction: 'desc' },
    );

    expect(page.total).toBe(1);
    expect(page.items.map((item) => item.id)).toEqual([id(3)]);
  });

  it('orders by time and pages without losing or repeating rows', async () => {
    // Cinco errores del mismo instante y dos más: el ID desempata.
    for (const n of [1, 2, 3, 4, 5]) await append(n, { at: '2026-12-12T10:00:00Z' });
    await append(6, { at: '2026-12-12T11:00:00Z' });
    await append(7, { at: '2026-12-12T09:00:00Z' });

    const seen: string[] = [];
    for (let offset = 0; offset < 7; offset += 3) {
      const page = await query.list(NO_FILTER, { offset, limit: 3, direction: 'desc' });
      expect(page.total).toBe(7);
      seen.push(...page.items.map((item) => item.id));
    }

    expect(seen).toEqual([id(6), id(5), id(4), id(3), id(2), id(1), id(7)]);
    const ascending = await query.list(NO_FILTER, { offset: 0, limit: 2, direction: 'asc' });
    expect(ascending.items.map((item) => item.id)).toEqual([id(7), id(1)]);
  });

  it('uses an index for each filter and the order', async () => {
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      for (const filter of [
        sql`order by occurred_at desc, id desc`,
        sql`where app = 'web' order by occurred_at desc`,
        sql`where level = 'fatal' order by occurred_at desc`,
      ]) {
        const plan = await tx.execute(
          sql`explain select id from core.error_logs ${filter} limit 25`,
        );
        const text = plan.rows.map((row) => JSON.stringify(row)).join('\n');
        expect(text).toContain('error_logs_');
      }
    });
  });
});
