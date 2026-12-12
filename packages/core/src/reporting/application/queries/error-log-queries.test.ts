import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock, SequentialIdGenerator } from '../../../shared/testing';
import { InMemoryErrorLog } from '../../testing';
import { RecordErrorLog } from '../commands/record-error-log';

import { GetErrorLog } from './get-error-log';
import { ListErrorLogs } from './list-error-logs';

const admin = Actor.user('u-admin', ['system-health:read']);
const agent = Actor.user('u-agent', ['properties:read']);
const recorder = Actor.system('scheduler', ['system-health:record']);

function setup() {
  const errors = new InMemoryErrorLog();
  const clock = new FixedClock('2026-12-12T15:00:00Z');
  return {
    errors,
    clock,
    record: new RecordErrorLog({ errors, ids: new SequentialIdGenerator(), clock }),
    list: new ListErrorLogs({ errors }),
    get: new GetErrorLog({ errors }),
  };
}

describe('RecordErrorLog', () => {
  it('stores the error masked, with the time of the clock', async () => {
    const ctx = setup();

    const result = await ctx.record.execute(
      {
        app: 'gestion',
        level: 'error',
        message: 'Could not send the digest to ana@mail.com',
        errorType: 'TypeError',
        errorMessage: 'fetch failed',
        stack: 'TypeError: fetch failed\n    at send (mailer.ts:1:1)',
        context: { component: 'jobs', phone: '+5491140961746' },
      },
      recorder,
    );

    expect(result.ok).toBe(true);
    expect(ctx.errors.records).toEqual([
      {
        id: '00000000-0000-7000-8000-000000000001',
        occurredAt: new Date('2026-12-12T15:00:00Z'),
        app: 'gestion',
        level: 'error',
        message: 'Could not send the digest to [email]',
        errorType: 'TypeError',
        errorMessage: 'fetch failed',
        stack: 'TypeError: fetch failed\n    at send (mailer.ts:1:1)',
        context: { component: 'jobs', phone: '[número]' },
      },
    ]);
  });

  it('rejects an unknown app', async () => {
    const ctx = setup();

    const result = await ctx.record.execute(
      // @ts-expect-error: una app que no existe, como podría llegar de una línea de log.
      { app: 'otra', level: 'error', message: 'boom' },
      recorder,
    );

    expect(result).toMatchObject({ ok: false, error: { type: 'InvalidInput' } });
    expect(ctx.errors.records).toHaveLength(0);
  });

  it('needs the record permission', async () => {
    const ctx = setup();

    const result = await ctx.record.execute({ app: 'web', level: 'fatal', message: 'boom' }, admin);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});

async function seed(ctx: ReturnType<typeof setup>) {
  const rows = [
    { app: 'gestion', level: 'error', at: '2026-12-10T12:00:00Z', message: 'first' },
    { app: 'agent', level: 'fatal', at: '2026-12-11T12:00:00Z', message: 'second' },
    { app: 'web', level: 'error', at: '2026-12-12T02:30:00Z', message: 'third' },
  ] as const;
  for (const row of rows) {
    ctx.clock.advance(new Date(row.at).getTime() - ctx.clock.now().getTime());
    await ctx.record.execute({ app: row.app, level: row.level, message: row.message }, recorder);
  }
}

describe('ListErrorLogs', () => {
  it('lists the newest first, without stack or context', async () => {
    const ctx = setup();
    await seed(ctx);

    const result = await ctx.list.execute({}, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.total).toBe(3);
    expect(result.value.items.map((item) => item.message)).toEqual(['third', 'second', 'first']);
    expect(result.value.items[0]).toEqual({
      id: '00000000-0000-7000-8000-000000000003',
      occurredAt: '2026-12-12T02:30:00.000Z',
      app: 'web',
      level: 'error',
      message: 'third',
      errorType: undefined,
      errorMessage: undefined,
    });
  });

  it('filters by app, level and Buenos Aires days', async () => {
    const ctx = setup();
    await seed(ctx);

    const result = await ctx.list.execute(
      { app: ['agent', 'web'], level: 'error', from: '2026-12-11', to: '2026-12-11' },
      admin,
    );

    if (!result.ok) throw new Error('expected ok');
    // 02:30 UTC del 12 es el 11 a las 23:30 en Buenos Aires.
    expect(result.value.items.map((item) => item.message)).toEqual(['third']);
    expect(ctx.errors.lastCriteria).toEqual({
      apps: ['agent', 'web'],
      levels: ['error'],
      from: new Date('2026-12-11T03:00:00Z'),
      to: new Date('2026-12-12T03:00:00Z'),
    });
  });

  it('paginates', async () => {
    const ctx = setup();
    await seed(ctx);

    const result = await ctx.list.execute({ page: 2, pageSize: 2 }, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value).toMatchObject({ page: 2, pageSize: 2, total: 3 });
    expect(result.value.items.map((item) => item.message)).toEqual(['first']);
  });

  it('rejects a range that ends before it starts', async () => {
    const ctx = setup();

    const result = await ctx.list.execute({ from: '2026-12-11', to: '2026-12-10' }, admin);

    expect(result).toMatchObject({ ok: false, error: { type: 'InvalidInput' } });
  });

  it('is only for those who can read the system health', async () => {
    const ctx = setup();

    expect(await ctx.list.execute({}, agent)).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});

describe('GetErrorLog', () => {
  it('returns the error with its stack and context', async () => {
    const ctx = setup();
    await ctx.record.execute(
      {
        app: 'agent',
        level: 'error',
        message: 'Agent tool failed',
        stack: 'Error: boom',
        context: { tool: 'search_properties' },
      },
      recorder,
    );

    const result = await ctx.get.execute({ id: '00000000-0000-7000-8000-000000000001' }, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value).toMatchObject({
      app: 'agent',
      message: 'Agent tool failed',
      stack: 'Error: boom',
      context: { tool: 'search_properties' },
    });
  });

  it('says when the error is gone', async () => {
    const ctx = setup();

    const result = await ctx.get.execute({ id: '00000000-0000-7000-8000-000000000009' }, admin);

    expect(result).toEqual({ ok: false, error: { type: 'ErrorLogNotFound' } });
  });

  it('rejects an invalid id', async () => {
    const ctx = setup();

    const result = await ctx.get.execute({ id: 'nope' }, admin);

    expect(result).toMatchObject({ ok: false, error: { type: 'InvalidInput' } });
  });

  it('is only for those who can read the system health', async () => {
    const ctx = setup();

    const result = await ctx.get.execute({ id: '00000000-0000-7000-8000-000000000001' }, agent);

    expect(result).toEqual({ ok: false, error: { type: 'Forbidden' } });
  });
});
