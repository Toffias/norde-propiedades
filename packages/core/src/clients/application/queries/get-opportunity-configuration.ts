import { err, ok, type Actor, type ForbiddenError, type Result } from '../../../shared';
import type { OpportunityConfiguration } from '../../contracts';
import { closingStatusFor } from '../../domain/opportunity-close-reason';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';

/**
 * Estados, motivos de cierre y reglas automáticas. Los dos catálogos tienen tope en el dominio
 * (`MAX_OPPORTUNITY_STAGES`, `MAX_CLOSE_REASONS`): se devuelven completos, por posición. Los usan
 * Mi empresa y el pipeline (secciones, columnas, diálogo de cierre).
 */
export class GetOpportunityConfiguration {
  constructor(private readonly deps: { readonly uow: ClientsUnitOfWork }) {}

  async execute(actor: Actor): Promise<Result<OpportunityConfiguration, ForbiddenError>> {
    if (!actor.can('settings:read') && !actor.can('opportunities:read')) {
      return err({ type: 'Forbidden' });
    }

    return this.deps.uow.run(async (tx) => {
      // Una transacción es una sola conexión: las consultas van de a una.
      const stages = await tx.stages.findAll();
      const reasons = await tx.closeReasons.findAll();
      const rules = await tx.opportunitySettings.get();
      const tokkoStates = await tx.opportunitySettings.getTokkoStates();
      return ok({
        stages: stages.map((stage) => {
          const { id, name, color, position, category, isActive, responseHours, replacedById } =
            stage.toSnapshot();
          return {
            id,
            name,
            color,
            position,
            category,
            isActive,
            responseHours: responseHours ?? null,
            replacedById: replacedById ?? null,
          };
        }),
        closeReasons: reasons.map((reason) => {
          const { id, name, rating, position, isActive } = reason.toSnapshot();
          return { id, name, rating, closesAs: closingStatusFor(rating), position, isActive };
        }),
        rules: {
          onCreate: rules.onCreate ?? null,
          onAssign: rules.onAssign ?? null,
          onReactivate: rules.onReactivate ?? null,
          forOwners: rules.forOwners ?? null,
          afterMessage: rules.afterMessage ?? null,
          afterLike: rules.afterLike ?? null,
          afterDislike: rules.afterDislike ?? null,
        },
        tokkoStates: tokkoStates.map((state) => ({
          name: state.name,
          stageId: state.stageId ?? null,
        })),
      });
    });
  }
}
