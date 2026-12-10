import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { outbox } from '../db/schema';

import { DrizzleSystemHealthQuery } from './drizzle-system-health-query';

const db = useTestDatabase();
/** Un esquema propio con la forma de la tabla de jobs de pg-boss, para no depender de la librería. */
const BOSS_SCHEMA = 'health_boss_test';
const query = new DrizzleSystemHealthQuery(db, { bossSchema: BOSS_SCHEMA });
const PAGE = { offset: 0, limit: 10, direction: 'desc' } as const;

const id = (n: number) => `00000000-0000-7000-8000-${n.toString().padStart(12, '0')}`;
const at = (iso: string) => new Date(`2026-12-${iso}Z`);

async function createJobsTable() {
  await db.execute(
    sql.raw(`
    drop schema if exists ${BOSS_SCHEMA} cascade;
    create schema ${BOSS_SCHEMA};
    create table ${BOSS_SCHEMA}.job (
      id uuid not null,
      name text not null,
      state text not null,
      retry_limit integer not null default 2,
      retry_count integer not null default 0,
      created_on timestamptz not null,
      started_on timestamptz,
      completed_on timestamptz,
      output jsonb
    );
  `),
  );
}

async function insertJob(job: {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly createdOn: Date;
  readonly completedOn?: Date;
  readonly output?: unknown;
}) {
  const output = job.output === undefined ? null : JSON.stringify(job.output);
  await db.execute(sql`
    insert into ${sql.identifier(BOSS_SCHEMA)}.job
      (id, name, state, retry_count, created_on, started_on, completed_on, output)
    values (${job.id}, ${job.name}, ${job.state}, 2, ${job.createdOn}, ${job.createdOn},
            ${job.completedOn ?? null}, ${output}::jsonb)
  `);
}

async function insertEvent(n: number, values: Partial<typeof outbox.$inferInsert> = {}) {
  await db.insert(outbox).values({
    id: id(n),
    eventType: 'property.created',
    aggregateId: `agg-${n}`,
    payload: {},
    occurredAt: at('10T10:00:00'),
    recordedAt: at(`10T1${n}:00:00`),
    ...values,
  });
}

describe('DrizzleSystemHealthQuery', () => {
  beforeEach(async () => {
    await db.execute(sql.raw(`drop schema if exists ${BOSS_SCHEMA} cascade`));
  });

  it('counts the pending and failing events of the outbox', async () => {
    await insertEvent(1, { publishedAt: at('10T11:00:00') });
    await insertEvent(2);
    await insertEvent(3, { attempts: 2, lastError: 'connection refused' });

    const status = await query.outboxStatus();

    expect(status).toEqual({ pending: 2, failing: 1, oldestPendingAt: at('10T12:00:00') });
  });

  it('lists only the pending events that failed, newest first', async () => {
    await insertEvent(1, { attempts: 1, lastError: 'boom 1' });
    await insertEvent(2, { attempts: 3, lastError: 'boom 2', nextAttemptAt: at('10T20:00:00') });
    await insertEvent(3);
    await insertEvent(4, { lastError: 'old', publishedAt: at('10T15:00:00') });

    const page = await query.listOutboxFailures(PAGE);

    expect(page.total).toBe(2);
    expect(page.items.map((item) => [item.id, item.error])).toEqual([
      [id(2), 'boom 2'],
      [id(1), 'boom 1'],
    ]);
    expect(page.items[0]?.nextAttemptAt).toEqual(at('10T20:00:00'));
  });

  it('reports no jobs while the pg-boss schema does not exist', async () => {
    expect(await query.queueCounts(at('09T00:00:00'))).toBeUndefined();
    expect(
      await query.listFailedJobs({ since: at('09T00:00:00'), queue: undefined }, PAGE),
    ).toBeUndefined();
  });

  it('counts the jobs of each queue in the window', async () => {
    await createJobsTable();
    await insertJob({ id: id(11), name: 'mail', state: 'completed', createdOn: at('10T10:00:00') });
    await insertJob({
      id: id(12),
      name: 'mail',
      state: 'failed',
      createdOn: at('10T10:00:00'),
      completedOn: at('10T10:05:00'),
    });
    await insertJob({ id: id(13), name: 'mail', state: 'completed', createdOn: at('01T10:00:00') });
    await insertJob({ id: id(14), name: 'sync', state: 'active', createdOn: at('01T10:00:00') });

    const queues = await query.queueCounts(at('09T00:00:00'));

    expect(queues).toEqual([
      {
        queue: 'mail',
        created: 0,
        retry: 0,
        active: 0,
        completed: 1,
        failed: 1,
        lastFailedAt: at('10T10:05:00'),
      },
      {
        queue: 'sync',
        created: 0,
        retry: 0,
        active: 1,
        completed: 0,
        failed: 0,
        lastFailedAt: undefined,
      },
    ]);
  });

  it('lists the failed jobs by queue and window, with the error and its event', async () => {
    await createJobsTable();
    await insertEvent(21, {
      publishedAt: at('10T10:00:00'),
      recordedAt: at('10T09:00:00'),
      eventType: 'client.created',
    });
    await insertJob({
      id: id(21),
      name: 'notify',
      state: 'failed',
      createdOn: at('10T10:00:00'),
      completedOn: at('10T10:01:00'),
      output: { message: 'SMTP 550', stack: 'Error: SMTP 550\n at send' },
    });
    await insertJob({
      id: id(22),
      name: 'sync',
      state: 'failed',
      createdOn: at('10T11:00:00'),
      completedOn: at('10T11:01:00'),
      output: { message: 'timeout' },
    });
    await insertJob({
      id: id(23),
      name: 'sync',
      state: 'failed',
      createdOn: at('01T11:00:00'),
      completedOn: at('01T11:01:00'),
    });
    await insertJob({ id: id(24), name: 'sync', state: 'completed', createdOn: at('10T12:00:00') });

    const all = await query.listFailedJobs({ since: at('09T00:00:00'), queue: undefined }, PAGE);
    const notify = await query.listFailedJobs({ since: at('09T00:00:00'), queue: 'notify' }, PAGE);

    expect(all?.total).toBe(2);
    expect(all?.items.map((item) => item.id)).toEqual([id(22), id(21)]);
    expect(notify?.items).toEqual([
      {
        id: id(21),
        queue: 'notify',
        retryCount: 2,
        retryLimit: 2,
        createdAt: at('10T10:00:00'),
        startedAt: at('10T10:00:00'),
        failedAt: at('10T10:01:00'),
        error: 'SMTP 550',
        eventType: 'client.created',
      },
    ]);
  });
});
