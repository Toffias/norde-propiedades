import { describe, expect, it } from 'vitest';

import { Actor } from '../../../shared';
import { FixedClock } from '../../../shared/testing';
import { FakeSystemHealthQuery } from '../../testing';

import { GetSystemHealth } from './get-system-health';
import { ListFailedJobs } from './list-failed-jobs';
import { ListOutboxFailures } from './list-outbox-failures';

const admin = Actor.user('u-admin', ['system-health:read']);
const agent = Actor.user('u-agent', ['properties:read']);

function setup() {
  const health = new FakeSystemHealthQuery();
  const clock = new FixedClock('2026-12-10T15:00:00Z');
  return {
    health,
    summary: new GetSystemHealth({ health, clock }),
    failedJobs: new ListFailedJobs({ health, clock }),
    outbox: new ListOutboxFailures({ health }),
  };
}

function failedJob(id: string, queue: string, failedAt: string, error?: string) {
  return {
    id,
    queue,
    retryCount: 3,
    retryLimit: 3,
    createdAt: new Date('2026-12-09T10:00:00Z'),
    startedAt: new Date('2026-12-09T10:00:01Z'),
    failedAt: new Date(failedAt),
    error,
    eventType: 'property.created',
  };
}

describe('GetSystemHealth', () => {
  it('summarizes the outbox and the job queues of the last day', async () => {
    const ctx = setup();
    ctx.health.outbox = {
      pending: 4,
      failing: 1,
      oldestPendingAt: new Date('2026-12-10T14:58:00Z'),
    };
    ctx.health.queues = [
      {
        queue: 'portal.sync-listing',
        created: 1,
        retry: 0,
        active: 0,
        completed: 30,
        failed: 2,
        lastFailedAt: new Date('2026-12-10T12:00:00Z'),
      },
    ];

    const result = await ctx.summary.execute({}, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value).toEqual({
      checkedAt: '2026-12-10T15:00:00.000Z',
      outbox: { pending: 4, failing: 1, oldestPendingAt: '2026-12-10T14:58:00.000Z' },
      jobs: {
        windowHours: 24,
        queues: [
          {
            queue: 'portal.sync-listing',
            created: 1,
            retry: 0,
            active: 0,
            completed: 30,
            failed: 2,
            lastFailedAt: '2026-12-10T12:00:00.000Z',
          },
        ],
      },
    });
    expect(ctx.health.lastQueueSince?.toISOString()).toBe('2026-12-09T15:00:00.000Z');
  });

  it('reports no jobs while pg-boss has not created its schema', async () => {
    const ctx = setup();
    ctx.health.queues = undefined;

    const result = await ctx.summary.execute({}, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.jobs).toBeUndefined();
  });

  it('requires system-health:read', async () => {
    const result = await setup().summary.execute({}, agent);

    expect(result.ok ? undefined : result.error).toEqual({ type: 'Forbidden' });
  });
});

describe('ListFailedJobs', () => {
  it('lists the failed jobs of the window, newest first, with the error redacted', async () => {
    const ctx = setup();
    ctx.health.failedJobs = [
      failedJob('j-old', 'portal.sync-listing', '2026-12-01T10:00:00Z'),
      failedJob('j-1', 'portal.sync-listing', '2026-12-10T09:00:00Z', 'Falló para juan@mail.com'),
      failedJob('j-2', 'mail.send', '2026-12-10T11:00:00Z', 'SMTP 550'),
    ];

    const result = await ctx.failedJobs.execute({}, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.items.map((item) => item.id)).toEqual(['j-2', 'j-1']);
    expect(result.value.total).toBe(2);
    expect(result.value.items[1]?.error).toBe('Falló para [email]');
    expect(ctx.health.lastFailedJobsCriteria?.since.toISOString()).toBe('2026-12-07T15:00:00.000Z');
  });

  it('filters by queue and window', async () => {
    const ctx = setup();
    ctx.health.failedJobs = [
      failedJob('j-1', 'portal.sync-listing', '2026-12-10T09:00:00Z'),
      failedJob('j-2', 'mail.send', '2026-12-10T11:00:00Z'),
    ];

    const result = await ctx.failedJobs.execute({ queue: 'mail.send', hours: 6 }, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.items.map((item) => item.id)).toEqual(['j-2']);
  });

  it('fails when pg-boss never started', async () => {
    const ctx = setup();
    ctx.health.failedJobs = undefined;

    const result = await ctx.failedJobs.execute({}, admin);

    expect(result.ok ? undefined : result.error).toEqual({ type: 'JobsNotStarted' });
  });

  it('rejects a window longer than the pg-boss retention', async () => {
    const result = await setup().failedJobs.execute({ hours: 24 * 30 }, admin);

    expect(result.ok ? undefined : result.error.type).toBe('InvalidInput');
  });

  it('requires system-health:read', async () => {
    const result = await setup().failedJobs.execute({}, agent);

    expect(result.ok ? undefined : result.error).toEqual({ type: 'Forbidden' });
  });
});

describe('ListOutboxFailures', () => {
  it('lists the failing events with the error redacted and paginated', async () => {
    const ctx = setup();
    ctx.health.outboxFailures = [1, 2, 3].map((n) => ({
      id: `e-${n}`,
      eventType: 'client.created',
      aggregateId: `c-${n}`,
      attempts: n,
      recordedAt: new Date(`2026-12-10T1${n}:00:00Z`),
      nextAttemptAt: undefined,
      error: n === 3 ? 'queue down; contacto 1140961746' : undefined,
    }));

    const result = await ctx.outbox.execute({ pageSize: 2 }, admin);

    if (!result.ok) throw new Error('expected ok');
    expect(result.value.total).toBe(3);
    expect(result.value.items.map((item) => item.id)).toEqual(['e-3', 'e-2']);
    expect(result.value.items[0]?.error).toBe('queue down; contacto [número]');
  });

  it('requires system-health:read', async () => {
    const result = await setup().outbox.execute({}, agent);

    expect(result.ok ? undefined : result.error).toEqual({ type: 'Forbidden' });
  });
});
