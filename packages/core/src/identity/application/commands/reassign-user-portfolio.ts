import {
  auditAction,
  err,
  nextId,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import { ReassignUserPortfolioInputSchema, type ReassignUserPortfolioInput } from '../../contracts';
import {
  ensureCanManageUser,
  type UserHasMorePermissionsError,
} from '../../domain/permission-escalation';
import {
  PortfolioReassignment,
  type SameUserReassignmentError,
} from '../../domain/portfolio-reassignment';
import { holdsOf, userPermissionsOf } from '../permission-guard';
import type { IdentityUnitOfWork } from '../ports/identity-transaction';
import { userTarget, type InvalidInputError, type UserNotFoundError } from '../user-audit';
import { findUser } from '../user-lookup';

/** El usuario que recibiría la cartera no existe o está suspendido. */
export interface TargetUserNotActiveError {
  readonly type: 'TargetUserNotActive';
}

export type ReassignUserPortfolioError =
  | ForbiddenError
  | InvalidInputError
  | UserNotFoundError
  | TargetUserNotActiveError
  | SameUserReassignmentError
  | UserHasMorePermissionsError;

/**
 * Pasa todo lo que un usuario tiene a cargo a otro usuario activo (#248), en cualquier momento (no
 * solo al suspenderlo). Cada módulo pasa su parte en un job (`identity.portfolio_reassignment_requested`)
 * y la corrida queda guardada para seguirla desde los procesos en segundo plano.
 */
export class ReassignUserPortfolio {
  constructor(
    private readonly deps: {
      readonly uow: IdentityUnitOfWork;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: ReassignUserPortfolioInput,
    actor: Actor,
  ): Promise<Result<{ readonly reassignmentId: string }, ReassignUserPortfolioError>> {
    if (!actor.can('users:reassign-portfolio')) return err({ type: 'Forbidden' });

    const parsed = ReassignUserPortfolioInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const { fromUserId, toUserId } = parsed.data;
    const now = this.deps.clock.now();

    return this.deps.uow.run(
      async (
        tx,
      ): Promise<Result<{ readonly reassignmentId: string }, ReassignUserPortfolioError>> => {
        const from = await findUser(tx.users, fromUserId);
        if (!from) return err({ type: 'UserNotFound' });
        // Con un permiso delegado no se toca a quien tiene más permisos (#221).
        const managed = ensureCanManageUser(
          await userPermissionsOf(tx.roles, from),
          holdsOf(actor),
        );
        if (managed.isErr()) return err(managed.error);
        const to = await findUser(tx.users, toUserId);
        if (to?.status !== 'active') return err({ type: 'TargetUserNotActive' });

        const requested = PortfolioReassignment.request({
          id: nextId<'PortfolioReassignment'>(this.deps.ids),
          fromUserId: from.id,
          toUserId: to.id,
          requestedBy: actor.id,
          now,
        });
        if (requested.isErr()) return err(requested.error);
        const reassignment = requested.value;

        await tx.portfolioReassignments.save(reassignment, actor.id);
        await tx.events.publish(reassignment.pullEvents());
        await tx.audit.record(
          auditAction(actor, userTarget('user.portfolio_reassigned', from.id), {
            portfolioTo: { before: null, after: to.id },
          }),
        );
        return ok({ reassignmentId: reassignment.id });
      },
    );
  }
}
