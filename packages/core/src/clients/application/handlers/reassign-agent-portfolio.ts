import {
  auditAction,
  diffChanges,
  err,
  ok,
  PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
  PortfolioReassignmentInputSchema,
  type Actor,
  type Clock,
  type DomainEvent,
  type ForbiddenError,
  type PortfolioPartFailure,
  type PortfolioReassignmentInput,
  type RequesterActors,
  type Result,
} from '../../../shared';
import { clientAuditState, clientTarget, resolveAgent } from '../client-support';
import { reassignOpportunityTo } from '../opportunity-support';
import type { ClientAgents } from '../ports/client-agents';
import type { ClientsTransaction, ClientsUnitOfWork } from '../ports/clients-transaction';

/** Lo que clients pasó de una cartera (#248): lo escucha identity para cerrar la corrida. */
export type AgentPortfolioReassigned = DomainEvent<
  'clients.agent_portfolio_reassigned',
  {
    readonly reassignmentId: string;
    readonly clients: number;
    readonly opportunities: number;
    readonly skipped: number;
    readonly failure: PortfolioPartFailure | undefined;
  }
>;

export type ReassignAgentPortfolioError = ForbiddenError | { readonly type: 'InvalidInput' };

interface AgentRef {
  readonly agentId: string | undefined;
  readonly branchId: string | undefined;
}

/**
 * Reacción a `identity.portfolio_reassignment_requested` (#248): los contactos del agente (fuera
 * de la papelera) y sus oportunidades abiertas pasan al usuario destino y a su sucursal, por lotes.
 * Las cerradas quedan con quien las trabajó. Cada cambio queda en el historial a nombre de quien
 * pidió la reasignación y no avisa uno por uno. Al terminar avisa cuántos pasó.
 */
export class ReassignAgentPortfolio {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly agents: ClientAgents;
      readonly requesters: RequesterActors;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: PortfolioReassignmentInput,
    actor: Actor,
  ): Promise<Result<AgentPortfolioReassigned['payload'], ReassignAgentPortfolioError>> {
    // Solo el job: un usuario con `clients:*` no la corre desde el panel.
    if (actor.kind !== 'system' || !actor.can('clients:reassign-portfolio')) {
      return err({ type: 'Forbidden' });
    }
    const parsed = PortfolioReassignmentInputSchema.safeParse(input);
    if (!parsed.success) return err({ type: 'InvalidInput' });
    const { reassignmentId, fromUserId, toUserId, requestedBy } = parsed.data;

    const requester = await this.deps.requesters.actorFor(requestedBy);
    const agent = await resolveAgent(this.deps.agents, toUserId);
    let result: AgentPortfolioReassigned['payload'] = {
      reassignmentId,
      clients: 0,
      opportunities: 0,
      skipped: 0,
      failure: undefined,
    };
    if (!requester) {
      result = { ...result, failure: 'requester_unavailable' };
    } else if (agent.isErr()) {
      result = { ...result, failure: 'target_unavailable' };
    } else {
      const runner = requester.withCorrelation(reassignmentId);
      const clients = await this.moveClients(fromUserId, agent.value, runner, reassignmentId);
      const opportunities = await this.moveOpportunities(
        fromUserId,
        agent.value,
        runner,
        reassignmentId,
      );
      result = {
        ...result,
        clients: clients.moved,
        opportunities: opportunities.moved,
        skipped: clients.skipped + opportunities.skipped,
      };
    }

    const done: AgentPortfolioReassigned = {
      type: 'clients.agent_portfolio_reassigned',
      aggregateId: reassignmentId,
      occurredAt: this.deps.clock.now(),
      payload: result,
    };
    await this.deps.uow.run((tx) => tx.events.publish([done]));
    return ok(result);
  }

  private moveClients(fromUserId: string, agent: AgentRef, runner: Actor, reassignmentId: string) {
    return this.inBatches(
      (tx, afterId) =>
        tx.clients.findIdsByAgent({
          ownerId: fromUserId,
          afterId,
          limit: PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
        }),
      async (tx, clientId, now) => {
        const client = await tx.clients.findById(clientId);
        if (!client) return false;
        const before = clientAuditState(client);
        const changed = client.assignAgent(agent, now, {
          by: runner.id,
          portfolioReassignmentId: reassignmentId,
        });
        if (changed.isErr() || !changed.value) return false;
        await tx.clients.save(client, runner.id);
        await tx.events.publish(client.pullEvents());
        await tx.audit.record(
          auditAction(
            runner,
            clientTarget('client.reassigned', client.id),
            diffChanges(before, clientAuditState(client)),
          ),
        );
        return true;
      },
    );
  }

  private moveOpportunities(
    fromUserId: string,
    agent: AgentRef,
    runner: Actor,
    reassignmentId: string,
  ) {
    return this.inBatches(
      (tx, afterId) =>
        tx.opportunities.findOpenIdsByAgent({
          ownerId: fromUserId,
          afterId,
          limit: PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
        }),
      async (tx, opportunityId, now) => {
        const opportunity = await tx.opportunities.findById(opportunityId);
        if (!opportunity) return false;
        const changed = await reassignOpportunityTo(tx, opportunity, agent, runner, now, {
          portfolioReassignmentId: reassignmentId,
        });
        return changed.isOk() && changed.value;
      },
    );
  }

  /**
   * Recorre los registros del usuario de a un lote por transacción, en orden de ID: los que no se
   * pudieron pasar no se vuelven a pedir.
   */
  private async inBatches<TId extends string>(
    next: (tx: ClientsTransaction, afterId: string | undefined) => Promise<readonly TId[]>,
    move: (tx: ClientsTransaction, id: TId, now: Date) => Promise<boolean>,
  ): Promise<{ readonly moved: number; readonly skipped: number }> {
    let moved = 0;
    let skipped = 0;
    let afterId: string | undefined;
    for (;;) {
      const batch = await this.deps.uow.run(async (tx) => {
        const ids = await next(tx, afterId);
        const now = this.deps.clock.now();
        let count = 0;
        for (const id of ids) if (await move(tx, id, now)) count += 1;
        return { ids, count };
      });
      moved += batch.count;
      skipped += batch.ids.length - batch.count;
      afterId = batch.ids.at(-1);
      if (batch.ids.length < PORTFOLIO_REASSIGNMENT_BATCH_SIZE) break;
    }
    return { moved, skipped };
  }
}
