import type {
  ErrorLogCriteria,
  ErrorLogPageRequest,
  ErrorLogQuery,
  ErrorLogRecord,
  ErrorLogRepository,
} from '@norde/core/reporting';
import { ERROR_LOG_APPS, ERROR_LOG_LEVELS } from '@norde/core/reporting/contracts';
import type { PageSlice } from '@norde/core/shared';
import { and, asc, count, desc, eq, gte, inArray, lt, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import { errorLogs } from '../db/schema';

// Log de errores (ADR 0061). `app` y `level` son `text`: se validan contra las uniones del core.

const ErrorLogRow = z.object({
  id: z.string(),
  occurredAt: z.date(),
  app: z.enum(ERROR_LOG_APPS),
  level: z.enum(ERROR_LOG_LEVELS),
  message: z.string(),
  errorType: z.string().nullable(),
  errorMessage: z.string().nullable(),
  stack: z.string().nullable(),
  context: z.record(z.string(), z.json()).nullable(),
});

function toRecord(raw: unknown): ErrorLogRecord {
  const row = ErrorLogRow.parse(raw);
  return {
    id: row.id,
    occurredAt: row.occurredAt,
    app: row.app,
    level: row.level,
    message: row.message,
    errorType: row.errorType ?? undefined,
    errorMessage: row.errorMessage ?? undefined,
    stack: row.stack ?? undefined,
    // `z.json()` valida la misma forma que el contexto enmascarado del dominio.
    context: row.context ?? undefined,
  };
}

export class DrizzleErrorLogRepository implements ErrorLogRepository {
  constructor(private readonly db: DbExecutor) {}

  async append(record: ErrorLogRecord): Promise<void> {
    await this.db.insert(errorLogs).values({
      id: record.id,
      occurredAt: record.occurredAt,
      app: record.app,
      level: record.level,
      message: record.message,
      errorType: record.errorType ?? null,
      errorMessage: record.errorMessage ?? null,
      stack: record.stack ?? null,
      context: record.context ?? null,
    });
  }
}

export class DrizzleErrorLogQuery implements ErrorLogQuery {
  constructor(private readonly db: DbExecutor) {}

  async list(
    criteria: ErrorLogCriteria,
    page: ErrorLogPageRequest,
  ): Promise<PageSlice<ErrorLogRecord>> {
    const conditions: SQL[] = [];
    if (criteria.apps !== undefined) conditions.push(inArray(errorLogs.app, [...criteria.apps]));
    if (criteria.levels !== undefined) {
      conditions.push(inArray(errorLogs.level, [...criteria.levels]));
    }
    if (criteria.from !== undefined) conditions.push(gte(errorLogs.occurredAt, criteria.from));
    if (criteria.to !== undefined) conditions.push(lt(errorLogs.occurredAt, criteria.to));
    const where = conditions.length === 0 ? undefined : and(...conditions);
    const order = page.direction === 'asc' ? asc : desc;

    const [rows, totals] = await Promise.all([
      this.db
        .select()
        .from(errorLogs)
        .where(where)
        // El ID desempata los errores del mismo instante: ninguna fila se repite entre páginas.
        .orderBy(order(errorLogs.occurredAt), order(errorLogs.id))
        .limit(page.limit)
        .offset(page.offset),
      this.db.select({ total: count() }).from(errorLogs).where(where),
    ]);
    return { items: rows.map(toRecord), total: totals[0]?.total ?? 0 };
  }

  async find(id: string): Promise<ErrorLogRecord | undefined> {
    const [row] = await this.db.select().from(errorLogs).where(eq(errorLogs.id, id)).limit(1);
    return row === undefined ? undefined : toRecord(row);
  }
}
