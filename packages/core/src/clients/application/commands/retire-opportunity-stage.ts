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
import {
  OpportunityBulkFilterSchema,
  RetireOpportunityStageInputSchema,
  type RetireOpportunityStageInput,
  type RetireOpportunityStageOutput,
} from '../../contracts';
import {
  OpportunityBulkOperation,
  type TooManyOpportunitiesError,
} from '../../domain/opportunity-bulk-operation';
import { isStageUsedByRules } from '../../domain/opportunity-settings';
import type {
  InvalidReplacementStageError,
  LastActiveStageError,
  StageUsedByRuleError,
} from '../../domain/opportunity-stage';
import { invalidInput, type InvalidInputError } from '../client-support';
import { bulkCriteria } from '../opportunity-bulk-support';
import {
  configTarget,
  findStage,
  type OpportunityStageNotFoundError,
} from '../opportunity-config-support';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';
import type { OpportunityPipelineQuery } from '../ports/opportunity-pipeline-query';

export type RetireOpportunityStageError =
  | ForbiddenError
  | InvalidInputError
  | OpportunityStageNotFoundError
  | LastActiveStageError
  | StageUsedByRuleError
  | InvalidReplacementStageError
  | TooManyOpportunitiesError;

/**
 * Mapeador de estados (#272): retira un estado que Norde no usa (lo desactiva y lo deja apuntando
 * a su reemplazo) y encola una acción masiva que pasa sus oportunidades, también las cerradas, a
 * ese reemplazo. El job corre con los permisos de quien lo pidió y se ve en la campana.
 */
export class RetireOpportunityStage {
  constructor(
    private readonly deps: {
      readonly uow: ClientsUnitOfWork;
      readonly pipeline: OpportunityPipelineQuery;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RetireOpportunityStageInput,
    actor: Actor,
  ): Promise<Result<RetireOpportunityStageOutput, RetireOpportunityStageError>> {
    if (!actor.can('settings:update')) return err({ type: 'Forbidden' });

    const parsed = RetireOpportunityStageInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const { stageId, replacementId } = parsed.data;
    const filter = OpportunityBulkFilterSchema.parse({ stageId });
    // Todas las del estado que ve quien configura (las de contactos en la papelera quedan).
    const total = await this.deps.pipeline.count(bulkCriteria(filter, actor));
    const now = this.deps.clock.now();

    return this.deps.uow.run(
      async (tx): Promise<Result<RetireOpportunityStageOutput, RetireOpportunityStageError>> => {
        const stage = await findStage(tx, stageId);
        const replacement = await findStage(tx, replacementId);
        if (!stage || !replacement) return err({ type: 'StageNotFound' });

        const stages = await tx.stages.findAll();
        const activeInCategory = stages.filter(
          (s) => s.isActive && s.category === stage.category,
        ).length;
        const usedByRule = isStageUsedByRules(await tx.opportunitySettings.get(), stage.id);
        const retired = stage.retire(replacement.ref(), { activeInCategory, usedByRule }, now);
        if (retired.isErr()) return err(retired.error);

        let moving = 0;
        if (total > 0) {
          const operation = OpportunityBulkOperation.request({
            id: nextId<'OpportunityBulkOperation'>(this.deps.ids),
            action: { kind: 'remap', stageId: replacement.id },
            selection: { kind: 'filter', filter: { stageId: stage.id } },
            total,
            requestedBy: actor.id,
            now,
          });
          if (operation.isErr()) return err(operation.error);
          const job = operation.value;
          await tx.bulkOperations.save(job, actor.id);
          await tx.events.publish(job.pullEvents());
          await tx.audit.record(
            auditAction(
              actor,
              {
                action: 'opportunity.bulk_requested',
                entityType: 'opportunity_bulk_operation',
                entityId: job.id,
                clientIds: [],
              },
              {
                action: { before: null, after: 'remap' },
                total: { before: null, after: total },
              },
            ),
          );
          moving = total;
        }

        if (retired.value) {
          await tx.stages.save(stage, actor.id);
          await tx.audit.record(
            auditAction(
              actor,
              configTarget('opportunity_stage', 'opportunity_stage.retired', stage.id),
              {
                isActive: { before: true, after: false },
                replacedById: { before: null, after: replacement.id },
              },
            ),
          );
        }
        return ok({ moving });
      },
    );
  }
}
