import {
  auditAction,
  err,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type Result,
} from '../../../shared';
import { findOpportunity, opportunityTarget } from '../opportunity-support';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';
import type { OpportunityDeadlineQuery } from '../ports/opportunity-deadline-query';

/** Cuántas se marcan por transacción. */
const BATCH_SIZE = 100;
/** Tope de lotes por corrida: lo que quede, lo toma la siguiente. */
const MAX_BATCHES = 50;

/**
 * Job periódico (#272): marca vencidas las oportunidades que pasaron el plazo de su estado. Cada
 * una avisa a su asesor en la campana (evento `clients.opportunity_overdue`) y queda en su
 * historial. Una por estado y por asignación: al cambiar de estado o de agente, el plazo vuelve a
 * correr.
 */
export class FlagOverdueOpportunities {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly deadlines: OpportunityDeadlineQuery;
      readonly clock: Clock;
    },
  ) {}

  async execute(actor: Actor): Promise<Result<{ readonly flagged: number }, ForbiddenError>> {
    if (actor.kind !== 'system' || !actor.can('opportunities:flag-overdue')) {
      return err({ type: 'Forbidden' });
    }
    const now = this.deps.clock.now();
    let flagged = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      const ids = await this.deps.deadlines.overdueIds(now, BATCH_SIZE);
      if (ids.length === 0) break;
      const marked = await this.deps.uow.run(async (tx) => {
        let count = 0;
        for (const id of ids) {
          const opportunity = await findOpportunity(tx, id);
          const stageId = opportunity?.stageId;
          if (!opportunity || stageId === undefined) continue;
          const stage = await tx.stages.findById(stageId);
          if (!opportunity.markOverdue(stage?.responseHours, now)) continue;
          await tx.opportunities.save(opportunity, actor.id);
          await tx.events.publish(opportunity.pullEvents());
          await tx.audit.record(
            auditAction(actor, opportunityTarget('opportunity.overdue', opportunity), {
              overdueAt: { before: null, after: now.toISOString() },
              stageId: { before: null, after: stageId },
            }),
          );
          count += 1;
        }
        return count;
      });
      flagged += marked;
      // Lo que la consulta trae y el dominio no marca volvería en el lote siguiente.
      if (marked === 0 || ids.length < BATCH_SIZE) break;
    }
    return ok({ flagged });
  }
}
