import {
  err,
  ok,
  parseId,
  type Actor,
  type Clock,
  type ForbiddenError,
  type Result,
} from '../../../shared';
import { RecordPortfolioPartInputSchema, type RecordPortfolioPartInput } from '../../contracts';
import type { PortfolioReassignmentStatus } from '../../domain/portfolio-reassignment';
import type { IdentityUnitOfWork } from '../ports/identity-transaction';

export type RecordPortfolioReassignmentPartError =
  | ForbiddenError
  | { readonly type: 'InvalidInput' }
  | { readonly type: 'PortfolioReassignmentNotFound' };

/**
 * Reacción a que un módulo terminó su parte de una reasignación de cartera (#248): la anota y,
 * con las dos, la termina. Idempotente: la misma parte dos veces cuenta una.
 */
export class RecordPortfolioReassignmentPart {
  constructor(private readonly deps: { readonly uow: IdentityUnitOfWork; readonly clock: Clock }) {}

  async execute(
    input: RecordPortfolioPartInput,
    actor: Actor,
  ): Promise<
    Result<{ readonly status: PortfolioReassignmentStatus }, RecordPortfolioReassignmentPartError>
  > {
    if (actor.kind !== 'system' || !actor.can('users:record-portfolio-reassignment')) {
      return err({ type: 'Forbidden' });
    }
    const parsed = RecordPortfolioPartInputSchema.safeParse(input);
    if (!parsed.success) return err({ type: 'InvalidInput' });
    const id = parseId<'PortfolioReassignment'>(parsed.data.reassignmentId);
    if (id.isErr()) return err({ type: 'InvalidInput' });
    const { part, moved, skipped, failure } = parsed.data;

    return this.deps.uow.run(
      async (
        tx,
      ): Promise<
        Result<
          { readonly status: PortfolioReassignmentStatus },
          RecordPortfolioReassignmentPartError
        >
      > => {
        const reassignment = await tx.portfolioReassignments.findById(id.value);
        if (!reassignment) return err({ type: 'PortfolioReassignmentNotFound' });
        const recorded = reassignment.recordPart(
          part,
          { moved, skipped, failure },
          this.deps.clock.now(),
        );
        if (recorded) await tx.portfolioReassignments.save(reassignment, actor.id);
        return ok({ status: reassignment.status });
      },
    );
  }
}
