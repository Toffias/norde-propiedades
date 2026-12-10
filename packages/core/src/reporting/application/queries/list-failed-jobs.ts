import {
  err,
  ok,
  toOffsetLimit,
  toPage,
  type Actor,
  type Clock,
  type ForbiddenError,
  type Page,
  type Result,
} from '../../../shared';
import {
  ListFailedJobsQuerySchema,
  type FailedJobItem,
  type ListFailedJobsQuery,
} from '../../contracts';
import { redactDiagnosticText } from '../../domain/system-health';
import { invalidInput, type InvalidInputError } from '../home-support';
import type { FailedJobRecord, SystemHealthQuery } from '../ports/system-health-query';

export type ListFailedJobsError =
  | ForbiddenError
  | InvalidInputError
  /** El esquema de pg-boss todavía no existe: los jobs nunca arrancaron. */
  | { readonly type: 'JobsNotStarted' };

const HOUR_MS = 60 * 60 * 1000;

/**
 * Los jobs de pg-boss que se quedaron sin reintentos (ADR 0060), los más recientes primero, con el
 * error enmascarado y sin los datos del job.
 */
export class ListFailedJobs {
  constructor(
    private readonly deps: { readonly health: SystemHealthQuery; readonly clock: Clock },
  ) {}

  async execute(
    input: ListFailedJobsQuery,
    actor: Actor,
  ): Promise<Result<Page<FailedJobItem>, ListFailedJobsError>> {
    if (!actor.can('system-health:read')) return err({ type: 'Forbidden' });
    const parsed = ListFailedJobsQuerySchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { queue, hours, sort, ...page } = parsed.data;
    const since = new Date(this.deps.clock.now().getTime() - hours * HOUR_MS);
    const slice = await this.deps.health.listFailedJobs(
      { since, queue },
      { direction: sort.direction, ...toOffsetLimit(page) },
    );
    if (slice === undefined) return err({ type: 'JobsNotStarted' });
    return ok(toPage({ items: slice.items.map(toItem), total: slice.total }, page));
  }
}

function toItem(record: FailedJobRecord): FailedJobItem {
  return {
    id: record.id,
    queue: record.queue,
    retryCount: record.retryCount,
    retryLimit: record.retryLimit,
    createdAt: record.createdAt.toISOString(),
    startedAt: record.startedAt?.toISOString(),
    failedAt: record.failedAt?.toISOString(),
    error: record.error === undefined ? undefined : redactDiagnosticText(record.error),
    eventType: record.eventType,
  };
}
