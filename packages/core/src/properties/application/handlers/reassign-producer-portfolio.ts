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
import { developmentAuditState, developmentTarget } from '../development-support';
import type { PropertiesTransaction, PropertiesUnitOfWork } from '../ports/properties-transaction';
import type { Producers } from '../ports/user-names';
import { propertyDetailAuditState, propertyTarget, saveEdit } from '../property-support';

/** Lo que properties pasó de una cartera (#248): lo escucha identity para cerrar la corrida. */
export type ProducerPortfolioReassigned = DomainEvent<
  'properties.producer_portfolio_reassigned',
  {
    readonly reassignmentId: string;
    readonly properties: number;
    readonly developments: number;
    readonly skipped: number;
    readonly failure: PortfolioPartFailure | undefined;
  }
>;

export type ReassignProducerPortfolioError = ForbiddenError | { readonly type: 'InvalidInput' };

interface ProducerRef {
  readonly userId: string;
  readonly branchId: string | undefined;
}

/**
 * Reacción a `identity.portfolio_reassignment_requested` (#248): las propiedades (también las
 * unidades) y los emprendimientos que captó el usuario, fuera de la papelera, pasan al usuario
 * destino y a su sucursal, por lotes. Cada cambio queda en el historial a nombre de quien pidió la
 * reasignación. Al terminar avisa cuántos pasó.
 */
export class ReassignProducerPortfolio {
  constructor(
    private readonly deps: {
      readonly uow: PropertiesUnitOfWork;
      readonly producers: Producers;
      readonly requesters: RequesterActors;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: PortfolioReassignmentInput,
    actor: Actor,
  ): Promise<Result<ProducerPortfolioReassigned['payload'], ReassignProducerPortfolioError>> {
    // Solo el job: un usuario con `properties:*` no la corre desde el panel.
    if (actor.kind !== 'system' || !actor.can('properties:reassign-portfolio')) {
      return err({ type: 'Forbidden' });
    }
    const parsed = PortfolioReassignmentInputSchema.safeParse(input);
    if (!parsed.success) return err({ type: 'InvalidInput' });
    const { reassignmentId, fromUserId, toUserId, requestedBy } = parsed.data;

    const requester = await this.deps.requesters.actorFor(requestedBy);
    const target = await this.deps.producers.find(toUserId);
    let result: ProducerPortfolioReassigned['payload'] = {
      reassignmentId,
      properties: 0,
      developments: 0,
      skipped: 0,
      failure: undefined,
    };
    if (!requester) {
      result = { ...result, failure: 'requester_unavailable' };
    } else if (!target) {
      result = { ...result, failure: 'target_unavailable' };
    } else {
      const runner = requester.withCorrelation(reassignmentId);
      const producer = { userId: toUserId, branchId: target.branchId };
      const properties = await this.moveProperties(fromUserId, producer, runner);
      const developments = await this.moveDevelopments(fromUserId, producer, runner);
      result = {
        ...result,
        properties: properties.moved,
        developments: developments.moved,
        skipped: properties.skipped + developments.skipped,
      };
    }

    const done: ProducerPortfolioReassigned = {
      type: 'properties.producer_portfolio_reassigned',
      aggregateId: reassignmentId,
      occurredAt: this.deps.clock.now(),
      payload: result,
    };
    await this.deps.uow.run((tx) => tx.events.publish([done]));
    return ok(result);
  }

  private moveProperties(fromUserId: string, producer: ProducerRef, runner: Actor) {
    return this.inBatches(
      (tx, afterId) =>
        tx.properties.findIdsByProducer({
          ownerId: fromUserId,
          afterId,
          limit: PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
        }),
      async (tx, propertyId, now) => {
        const property = await tx.properties.findById(propertyId);
        if (!property) return false;
        const before = propertyDetailAuditState(property);
        const changed = property.changeProducer(producer, now);
        if (changed.isErr() || !changed.value) return false;
        await saveEdit(
          tx,
          property,
          runner,
          auditAction(
            runner,
            propertyTarget('property.producer_changed', property.id),
            diffChanges(before, propertyDetailAuditState(property)),
          ),
        );
        return true;
      },
    );
  }

  private moveDevelopments(fromUserId: string, producer: ProducerRef, runner: Actor) {
    return this.inBatches(
      (tx, afterId) =>
        tx.developments.findIdsByProducer({
          ownerId: fromUserId,
          afterId,
          limit: PORTFOLIO_REASSIGNMENT_BATCH_SIZE,
        }),
      async (tx, developmentId, now) => {
        const development = await tx.developments.findById(developmentId);
        if (!development) return false;
        const before = developmentAuditState(development);
        const changed = development.changeProducer(producer, now);
        if (changed.isErr() || !changed.value) return false;
        await tx.developments.save(development, runner.id);
        await tx.events.publish(development.pullEvents());
        await tx.audit.record(
          auditAction(
            runner,
            developmentTarget('development.producer_changed', development),
            diffChanges(before, developmentAuditState(development)),
          ),
        );
        return true;
      },
    );
  }

  /**
   * Recorre los registros del usuario de a un lote por transacción, en orden de ID: los que no se
   * pudieron pasar no se vuelven a pedir.
   */
  private async inBatches<TId extends string>(
    next: (tx: PropertiesTransaction, afterId: string | undefined) => Promise<readonly TId[]>,
    move: (tx: PropertiesTransaction, id: TId, now: Date) => Promise<boolean>,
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
