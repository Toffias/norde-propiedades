import {
  err,
  ok,
  toOffsetLimit,
  toPage,
  type Actor,
  type ForbiddenError,
  type Page,
  type Result,
} from '../../../shared';
import {
  ListErrorLogsQuerySchema,
  type ErrorLogDetail,
  type ErrorLogItem,
  type ListErrorLogsQuery,
} from '../../contracts';
import { invalidInput, type InvalidInputError } from '../home-support';
import type { ErrorLogQuery, ErrorLogRecord } from '../ports/error-log';

export type ListErrorLogsError = ForbiddenError | InvalidInputError;

const DAY_MS = 24 * 60 * 60 * 1000;

/** `AAAA-MM-DD` de Buenos Aires (UTC−3, sin horario de verano) → instante UTC del comienzo del día. */
function startOfDay(date: string): Date {
  return new Date(`${date}T03:00:00.000Z`);
}

/** Los errores que loguearon las apps (ADR 0061), los más recientes primero. */
export class ListErrorLogs {
  constructor(private readonly deps: { readonly errors: ErrorLogQuery }) {}

  async execute(
    input: ListErrorLogsQuery,
    actor: Actor,
  ): Promise<Result<Page<ErrorLogItem>, ListErrorLogsError>> {
    if (!actor.can('system-health:read')) return err({ type: 'Forbidden' });
    const parsed = ListErrorLogsQuerySchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { app, level, from, to, sort, ...page } = parsed.data;
    const slice = await this.deps.errors.list(
      {
        apps: app,
        levels: level,
        from: from === undefined ? undefined : startOfDay(from),
        // "Hasta" inclusive: hasta el comienzo del día siguiente.
        to: to === undefined ? undefined : new Date(startOfDay(to).getTime() + DAY_MS),
      },
      { direction: sort.direction, ...toOffsetLimit(page) },
    );
    return ok(toPage({ items: slice.items.map(toErrorLogItem), total: slice.total }, page));
  }
}

export function toErrorLogItem(record: ErrorLogRecord): ErrorLogItem {
  return {
    id: record.id,
    occurredAt: record.occurredAt.toISOString(),
    app: record.app,
    level: record.level,
    message: record.message,
    errorType: record.errorType,
    errorMessage: record.errorMessage,
  };
}

export function toErrorLogDetail(record: ErrorLogRecord): ErrorLogDetail {
  return { ...toErrorLogItem(record), stack: record.stack, context: record.context };
}
