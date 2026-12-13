import { FixedClock } from '@norde/core/shared/testing';
import { sql } from 'drizzle-orm';
import { describe, expect, inject, it } from 'vitest';

import { useTestDatabase } from '../../test/database';
import { outbox } from '../db/schema';
import { DrizzleOutboxPublisher } from '../shared/drizzle-outbox-publisher';
import { UuidV7IdGenerator } from '../shared/uuid-v7-id-generator';

import { OutboxRelay } from './outbox-relay';
import { PgBossEventBus } from './pg-boss-event-bus';
import type { PublishedEvent } from './published-event';

const db = useTestDatabase();
const clock = new FixedClock('2026-03-01T10:00:00Z');
const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

async function recordEvents(count: number) {
  const publisher = new DrizzleOutboxPublisher(db, new UuidV7IdGenerator(), clock);
  await publisher.publish(
    Array.from({ length: count }, (_, i) => ({
      type: 'clients.opportunity_created',
      aggregateId: `agg-${i}`,
      occurredAt: clock.now(),
      payload: { opportunityId: `opp-${i}`, cents: 150n },
    })),
  );
}

describe('OutboxRelay', () => {
  it('publishes pending events in order and marks them as published', async () => {
    await recordEvents(3);
    const published: PublishedEvent[] = [];
    const relay = new OutboxRelay({
      db,
      logger: silent,
      publish: (event) => {
        published.push(event);
        return Promise.resolve();
      },
    });

    expect(await relay.relayOnce()).toBe(3);
    expect(await relay.relayOnce()).toBe(0);
    expect(published.map((e) => e.aggregateId)).toEqual(['agg-0', 'agg-1', 'agg-2']);
    expect(published[0]?.payload).toEqual({ opportunityId: 'opp-0', cents: 150n });
    expect(published[0]?.occurredAt).toEqual(clock.now());
  });

  it('waits longer after each failure instead of retrying every second (#221)', async () => {
    await recordEvents(1);
    let calls = 0;
    const relay = new OutboxRelay({
      db,
      logger: silent,
      publish: () => {
        calls += 1;
        return Promise.reject(new Error('queue down'));
      },
    });
    const delaySeconds = async () => {
      const result = await db.execute<{ readonly seconds: number }>(sql`
        select round(extract(epoch from next_attempt_at - now()))::int as seconds from core.outbox
      `);
      return result.rows[0]?.seconds;
    };
    const timePasses = () => db.execute(sql`update core.outbox set next_attempt_at = now()`);

    await relay.relayOnce();
    await relay.relayOnce();
    expect(calls).toBe(1);
    expect(await delaySeconds()).toBe(2);

    await timePasses();
    await relay.relayOnce();
    expect(calls).toBe(2);
    expect(await delaySeconds()).toBe(4);

    await db.execute(sql`update core.outbox set attempts = 15, next_attempt_at = now()`);
    await relay.relayOnce();
    expect(await delaySeconds()).toBe(3600);
  });

  it('keeps failed events pending, counts the attempts and reports the exhausted ones', async () => {
    await recordEvents(2);
    const relay = new OutboxRelay({
      db,
      logger: silent,
      maxAttempts: 2,
      publish: () => Promise.reject(new Error('queue down')),
    });

    for (let i = 0; i < 3; i += 1) {
      await relay.relayOnce();
      await db.execute(sql`update core.outbox set next_attempt_at = now()`);
    }

    const rows = await db.select().from(outbox);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ publishedAt: null, attempts: 2, lastError: 'queue down' });
    }
    expect(await relay.exhaustedCount()).toBe(2);
  });
});

describe('PgBossEventBus', () => {
  it('applies the current options to a queue that already exists', async () => {
    // Una cola por corrida: el esquema de pg-boss no se vacía entre tests.
    const eventType = `tests.queue_options_${new UuidV7IdGenerator().next().replaceAll('-', '')}`;
    async function startWith(options: { retryLimit?: number; expireInSeconds?: number }) {
      const bus = new PgBossEventBus({
        connectionString: inject('databaseUrl'),
        logger: silent,
        applicationName: 'norde-infra-tests',
        schema: 'pgboss_test',
        ...(options.retryLimit === undefined ? {} : { retryLimit: options.retryLimit }),
      });
      bus.subscribe({
        eventType,
        name: 'handler',
        handle: () => Promise.resolve(),
        ...(options.expireInSeconds === undefined
          ? {}
          : { expireInSeconds: options.expireInSeconds }),
      });
      await bus.start();
      await bus.stop();
      const result = await db.execute<{ retry_limit: number; expire_seconds: number }>(
        sql`select retry_limit, expire_seconds from pgboss_test.queue where name = ${`${eventType}.handler`}`,
      );
      return result.rows[0];
    }

    expect(await startWith({ expireInSeconds: 600 })).toEqual({
      retry_limit: 5,
      expire_seconds: 600,
    });
    expect(await startWith({ retryLimit: 3, expireInSeconds: 1800 })).toEqual({
      retry_limit: 3,
      expire_seconds: 1800,
    });
    // Sin vencimiento propio vuelve al de pg-boss, no se queda con el anterior.
    expect(await startWith({})).toEqual({ retry_limit: 5, expire_seconds: 900 });
  });

  it('spaces the retries so a portal outage of minutes does not exhaust them', async () => {
    const eventType = `tests.queue_retry_${new UuidV7IdGenerator().next().replaceAll('-', '')}`;
    const bus = new PgBossEventBus({
      connectionString: inject('databaseUrl'),
      logger: silent,
      applicationName: 'norde-infra-tests',
      schema: 'pgboss_test',
    });
    bus.subscribe({ eventType, name: 'handler', handle: () => Promise.resolve() });
    await bus.start();
    await bus.stop();
    const result = await db.execute<{
      retry_backoff: boolean;
      retry_delay: number;
      retry_delay_max: number;
    }>(
      sql`select retry_backoff, retry_delay, retry_delay_max from pgboss_test.queue where name = ${`${eventType}.handler`}`,
    );
    expect(result.rows[0]).toEqual({ retry_backoff: true, retry_delay: 30, retry_delay_max: 600 });
  });

  it('delivers an event once to each subscriber, even if published twice', async () => {
    const received: string[] = [];
    const bus = new PgBossEventBus({
      connectionString: inject('databaseUrl'),
      logger: silent,
      applicationName: 'norde-infra-tests',
      schema: 'pgboss_test',
    });
    let resolveDone: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (resolveDone = resolve));
    for (const name of ['notify-team', 'audit-trail']) {
      bus.subscribe({
        eventType: 'clients.opportunity_created',
        name,
        handle: (event) => {
          received.push(`${name}:${event.aggregateId}`);
          if (received.length === 2) resolveDone();
          return Promise.resolve();
        },
      });
    }
    await bus.start();

    const event: PublishedEvent = {
      id: new UuidV7IdGenerator().next(),
      type: 'clients.opportunity_created',
      aggregateId: 'agg-1',
      occurredAt: clock.now(),
      payload: {},
    };
    await bus.publish(event);
    await bus.publish(event);
    await Promise.race([done, new Promise((r) => setTimeout(r, 10_000))]);
    await new Promise((r) => setTimeout(r, 1500));
    await bus.stop();

    expect(received.sort()).toEqual(['audit-trail:agg-1', 'notify-team:agg-1']);
  });

  it('delays each subscription from occurrence even if the outbox publishes it twice', async () => {
    const event: PublishedEvent = {
      id: new UuidV7IdGenerator().next(),
      type: 'tests.delayed',
      aggregateId: 'agg-1',
      occurredAt: new Date(Date.now() - 10_000),
      payload: {},
    };
    const bus = new PgBossEventBus({
      connectionString: inject('databaseUrl'),
      logger: silent,
      applicationName: 'norde-infra-tests',
      schema: 'pgboss_test',
    });
    for (const delaySeconds of [120, 300]) {
      bus.subscribe({
        eventType: event.type,
        name: 'after-' + String(delaySeconds),
        delaySeconds,
        retryLimit: 0,
        handle: () => Promise.resolve(),
      });
    }
    await bus.start();
    try {
      await bus.publish(event);
      await bus.publish(event);
      const jobs = await db.execute<{ start_ms: number; retry_limit: number }>(
        sql`select (extract(epoch from start_after) * 1000)::float8 as start_ms, retry_limit
            from pgboss_test.job where id = ${event.id} order by start_after`,
      );
      expect(jobs.rows).toEqual(
        [120, 300].map((seconds) => ({
          start_ms: event.occurredAt.getTime() + seconds * 1000,
          retry_limit: 0,
        })),
      );
    } finally {
      await bus.stop();
    }
  });

  it('gathers a burst of events of the same aggregate when the handler throttles', async () => {
    const eventType = `tests.throttled_${new UuidV7IdGenerator().next().replaceAll('-', '')}`;
    const bus = new PgBossEventBus({
      connectionString: inject('databaseUrl'),
      logger: silent,
      applicationName: 'norde-infra-tests',
      schema: 'pgboss_test',
    });
    bus.subscribe({
      eventType,
      name: 'handler',
      throttleSeconds: 60,
      handle: () => Promise.resolve(),
    });
    await bus.start();
    for (let n = 0; n < 5; n += 1) {
      await bus.publish({
        id: new UuidV7IdGenerator().next(),
        type: eventType,
        aggregateId: 'mercadolibre',
        occurredAt: clock.now(),
        payload: {},
      });
    }
    await bus.stop();

    const result = await db.execute<{ jobs: number }>(
      sql`select count(*)::int as jobs from pgboss_test.job where name = ${`${eventType}.handler`}`,
    );
    // Uno en este minuto y uno en el siguiente, que junta el resto de la ráfaga.
    expect(result.rows[0]?.jobs).toBe(2);
  });
  it('moves an event that exhausts its retries to the dead letter queue and logs it', async () => {
    const eventType = `tests.dead_letter_${new UuidV7IdGenerator().next().replaceAll('-', '')}`;
    const errors: { details: object; message: string }[] = [];
    let resolveLogged: () => void = () => undefined;
    const logged = new Promise<void>((resolve) => (resolveLogged = resolve));
    const bus = new PgBossEventBus({
      connectionString: inject('databaseUrl'),
      logger: {
        ...silent,
        error: (details, message) => {
          errors.push({ details, message });
          resolveLogged();
        },
      },
      applicationName: 'norde-infra-tests',
      schema: 'pgboss_test',
      retryLimit: 0,
    });
    bus.subscribe({
      eventType,
      name: 'handler',
      handle: () => Promise.reject(new Error('portal down')),
    });
    await bus.start();
    const event: PublishedEvent = {
      id: new UuidV7IdGenerator().next(),
      type: eventType,
      aggregateId: 'agg-1',
      occurredAt: clock.now(),
      payload: { phone: '+5491100000000' },
    };
    await bus.publish(event);
    await Promise.race([logged, new Promise((r) => setTimeout(r, 15_000))]);
    await bus.stop();

    const queue = `${eventType}.handler`;
    const result = await db.execute<{ dead_letter: string }>(
      sql`select dead_letter from pgboss_test.queue where name = ${queue}`,
    );
    expect(result.rows[0]?.dead_letter).toBe(`${queue}.dead`);
    expect(errors).toEqual([
      {
        details: { queue, eventId: event.id, eventType, aggregateId: 'agg-1' },
        message: 'Event handler exhausted its retries: event moved to the dead letter queue',
      },
    ]);
    // El payload no se loguea: puede traer datos personales.
    expect(JSON.stringify(errors)).not.toContain('+5491100000000');
  }, 20_000);
});
