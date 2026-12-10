import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import type { SystemHealthSummary } from '../../contracts';
import type { SystemHealthQuery } from '../ports/system-health-query';

/** La ventana del resumen de jobs: el último día. */
export const SYSTEM_HEALTH_WINDOW_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

/**
 * El estado de la cola de eventos y de los jobs (ADR 0060): cuántos eventos esperan pasar a una
 * cola y cuántos jobs de cada cola terminaron, fallaron o siguen en curso en el último día.
 */
export class GetSystemHealth {
  constructor(
    private readonly deps: { readonly health: SystemHealthQuery; readonly clock: Clock },
  ) {}

  async execute(
    _input: Record<string, never>,
    actor: Actor,
  ): Promise<Result<SystemHealthSummary, ForbiddenError>> {
    if (!actor.can('system-health:read')) return err({ type: 'Forbidden' });
    const now = this.deps.clock.now();
    const since = new Date(now.getTime() - SYSTEM_HEALTH_WINDOW_HOURS * HOUR_MS);
    const [outbox, queues] = await Promise.all([
      this.deps.health.outboxStatus(),
      this.deps.health.queueCounts(since),
    ]);
    return ok({
      checkedAt: now.toISOString(),
      outbox: {
        pending: outbox.pending,
        failing: outbox.failing,
        oldestPendingAt: outbox.oldestPendingAt?.toISOString(),
      },
      jobs:
        queues === undefined
          ? undefined
          : {
              windowHours: SYSTEM_HEALTH_WINDOW_HOURS,
              queues: queues.map((queue) => ({
                ...queue,
                lastFailedAt: queue.lastFailedAt?.toISOString(),
              })),
            },
    });
  }
}
