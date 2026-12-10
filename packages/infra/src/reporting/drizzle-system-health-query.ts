import type {
  FailedJobRecord,
  OutboxFailureRecord,
  OutboxStatusRecord,
  QueueJobCountsRecord,
  SystemHealthPageRequest,
  SystemHealthQuery,
} from '@norde/core/reporting';
import type { PageSlice } from '@norde/core/shared';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';

// Diagnóstico del sistema (ADR 0060): lee el outbox y la tabla de jobs de pg-boss. La de pg-boss la
// maneja la librería (no tiene índice por estado y no se le agregan): se purga sola por retención y
// el volumen es chico, así que se recorre la ventana pedida.

const count = z.coerce.number().int().min(0);
const optionalDate = z.coerce.date().nullable();

const OutboxStatusRow = z.object({
  pending: count,
  failing: count,
  oldest_pending_at: optionalDate,
});

const QueueRow = z.object({
  queue: z.string(),
  created: count,
  retry: count,
  active: count,
  completed: count,
  failed: count,
  last_failed_at: optionalDate,
});

const FailedJobRow = z.object({
  id: z.string(),
  queue: z.string(),
  retry_count: count,
  retry_limit: count,
  created_on: z.coerce.date(),
  started_on: optionalDate,
  completed_on: optionalDate,
  error: z.string().nullable(),
  event_type: z.string().nullable(),
});

const OutboxFailureRow = z.object({
  id: z.string(),
  event_type: z.string(),
  aggregate_id: z.string(),
  attempts: count,
  recorded_at: z.coerce.date(),
  next_attempt_at: optionalDate,
  last_error: z.string().nullable(),
});

const TotalRow = z.object({ total: count });
const ExistsRow = z.object({ exists: z.boolean() });

export class DrizzleSystemHealthQuery implements SystemHealthQuery {
  readonly #schema: string;

  /** `bossSchema`: el esquema de pg-boss (`pgboss`, el mismo que usa `PgBossEventBus`). */
  constructor(
    private readonly db: DbExecutor,
    options: { readonly bossSchema?: string } = {},
  ) {
    this.#schema = options.bossSchema ?? 'pgboss';
  }

  async outboxStatus(): Promise<OutboxStatusRecord> {
    // `outbox_pending_idx` (parcial, published_at is null) cubre las dos cuentas.
    const result = await this.db.execute(sql`
      select count(*) as pending,
             count(*) filter (where last_error is not null) as failing,
             min(recorded_at) as oldest_pending_at
      from core.outbox
      where published_at is null
    `);
    const row = OutboxStatusRow.parse(result.rows[0]);
    return {
      pending: row.pending,
      failing: row.failing,
      oldestPendingAt: row.oldest_pending_at ?? undefined,
    };
  }

  async queueCounts(since: Date): Promise<readonly QueueJobCountsRecord[] | undefined> {
    if (!(await this.#jobsExist())) return undefined;
    const result = await this.db.execute(sql`
      select name as queue,
             count(*) filter (where state = 'created') as created,
             count(*) filter (where state = 'retry') as retry,
             count(*) filter (where state = 'active') as active,
             count(*) filter (where state = 'completed') as completed,
             count(*) filter (where state = 'failed') as failed,
             max(completed_on) filter (where state = 'failed') as last_failed_at
      from ${this.#jobs()}
      where created_on >= ${since} or state in ('created', 'retry', 'active')
      group by name
      order by count(*) filter (where state = 'failed') desc, name
      limit 200
    `);
    return result.rows.map((raw) => {
      const row = QueueRow.parse(raw);
      return {
        queue: row.queue,
        created: row.created,
        retry: row.retry,
        active: row.active,
        completed: row.completed,
        failed: row.failed,
        lastFailedAt: row.last_failed_at ?? undefined,
      };
    });
  }

  async listFailedJobs(
    criteria: { readonly since: Date; readonly queue: string | undefined },
    page: SystemHealthPageRequest,
  ): Promise<PageSlice<FailedJobRecord> | undefined> {
    if (!(await this.#jobsExist())) return undefined;
    const where = sql`
      j.state = 'failed'
      and coalesce(j.completed_on, j.created_on) >= ${criteria.since}
      ${criteria.queue === undefined ? sql`` : sql`and j.name = ${criteria.queue}`}
    `;
    const direction = page.direction === 'asc' ? sql`asc` : sql`desc`;
    const [rows, totals] = await Promise.all([
      this.db.execute(sql`
        select j.id::text as id, j.name as queue, j.retry_count, j.retry_limit, j.created_on,
               j.started_on, j.completed_on,
               coalesce(j.output ->> 'message', j.output ->> 'value', j.output::text) as error,
               o.event_type
        from ${this.#jobs()} j
        left join core.outbox o on o.id = j.id
        where ${where}
        order by coalesce(j.completed_on, j.created_on) ${direction}, j.id ${direction}
        limit ${page.limit} offset ${page.offset}
      `),
      this.db.execute(sql`select count(*) as total from ${this.#jobs()} j where ${where}`),
    ]);
    return {
      items: rows.rows.map((raw) => {
        const row = FailedJobRow.parse(raw);
        return {
          id: row.id,
          queue: row.queue,
          retryCount: row.retry_count,
          retryLimit: row.retry_limit,
          createdAt: row.created_on,
          startedAt: row.started_on ?? undefined,
          failedAt: row.completed_on ?? undefined,
          error: row.error ?? undefined,
          eventType: row.event_type ?? undefined,
        };
      }),
      total: TotalRow.parse(totals.rows[0] ?? { total: 0 }).total,
    };
  }

  async listOutboxFailures(page: SystemHealthPageRequest): Promise<PageSlice<OutboxFailureRecord>> {
    // Los pendientes que fallaron: `outbox_pending_idx` (recorded_at, parcial) los ordena.
    const direction = page.direction === 'asc' ? sql`asc` : sql`desc`;
    const [rows, totals] = await Promise.all([
      this.db.execute(sql`
        select id::text as id, event_type, aggregate_id, attempts, recorded_at, next_attempt_at,
               last_error
        from core.outbox
        where published_at is null and last_error is not null
        order by recorded_at ${direction}, id ${direction}
        limit ${page.limit} offset ${page.offset}
      `),
      this.db.execute(sql`
        select count(*) as total from core.outbox
        where published_at is null and last_error is not null
      `),
    ]);
    return {
      items: rows.rows.map((raw) => {
        const row = OutboxFailureRow.parse(raw);
        return {
          id: row.id,
          eventType: row.event_type,
          aggregateId: row.aggregate_id,
          attempts: row.attempts,
          recordedAt: row.recorded_at,
          nextAttemptAt: row.next_attempt_at ?? undefined,
          error: row.last_error ?? undefined,
        };
      }),
      total: TotalRow.parse(totals.rows[0] ?? { total: 0 }).total,
    };
  }

  #jobs() {
    return sql`${sql.identifier(this.#schema)}.job`;
  }

  async #jobsExist(): Promise<boolean> {
    const qualified = `${this.#schema}.job`;
    const result = await this.db.execute(
      sql`select to_regclass(${qualified}) is not null as exists`,
    );
    return ExistsRow.parse(result.rows[0]).exists;
  }
}
