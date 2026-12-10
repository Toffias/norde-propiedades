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
  ListOutboxFailuresQuerySchema,
  type ListOutboxFailuresQuery,
  type OutboxFailureItem,
} from '../../contracts';
import { redactDiagnosticText } from '../../domain/system-health';
import { invalidInput, type InvalidInputError } from '../home-support';
import type { OutboxFailureRecord, SystemHealthQuery } from '../ports/system-health-query';

export type ListOutboxFailuresError = ForbiddenError | InvalidInputError;

/**
 * Los eventos de dominio que no se pudieron pasar a una cola (ADR 0060): siguen pendientes y
 * fallaron al menos una vez. Sin su payload, con el error enmascarado.
 */
export class ListOutboxFailures {
  constructor(private readonly deps: { readonly health: SystemHealthQuery }) {}

  async execute(
    input: ListOutboxFailuresQuery,
    actor: Actor,
  ): Promise<Result<Page<OutboxFailureItem>, ListOutboxFailuresError>> {
    if (!actor.can('system-health:read')) return err({ type: 'Forbidden' });
    const parsed = ListOutboxFailuresQuerySchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { sort, ...page } = parsed.data;
    const slice = await this.deps.health.listOutboxFailures({
      direction: sort.direction,
      ...toOffsetLimit(page),
    });
    return ok(toPage({ items: slice.items.map(toItem), total: slice.total }, page));
  }
}

function toItem(record: OutboxFailureRecord): OutboxFailureItem {
  return {
    id: record.id,
    eventType: record.eventType,
    aggregateId: record.aggregateId,
    attempts: record.attempts,
    recordedAt: record.recordedAt.toISOString(),
    nextAttemptAt: record.nextAttemptAt?.toISOString(),
    error: record.error === undefined ? undefined : redactDiagnosticText(record.error),
  };
}
