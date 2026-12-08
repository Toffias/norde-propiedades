import {
  auditUpdated,
  err,
  ok,
  type Actor,
  type AuditState,
  type Clock,
  type ForbiddenError,
  type Result,
} from '../../../shared';
import { UpdateTokkoStatesInputSchema, type UpdateTokkoStatesInput } from '../../contracts';
import {
  checkTokkoStates,
  type InvalidTokkoStatesError,
  type TokkoStateMapping,
} from '../../domain/tokko-opportunity';
import { invalidInput, type InvalidInputError } from '../client-support';
import { configTarget } from '../opportunity-config-support';
import type { ClientsUnitOfWork } from '../ports/clients-transaction';
import { idOf } from '../tag-support';

export type UpdateOpportunityTokkoStatesError =
  ForbiddenError | InvalidInputError | InvalidTokkoStatesError;

const SETTINGS_ID = 'opportunity_settings';

function tokkoStatesAuditState(states: readonly TokkoStateMapping[]): AuditState {
  return {
    tokkoStates: states.map((state) => ({ name: state.name, stageId: state.stageId ?? null })),
  };
}

/**
 * Guarda el mapeador de estados de Tokko (#272): a qué estado de Norde pasa cada estado que trae
 * la exportación de Tokko, o si llega cerrada. Lo usan las importaciones siguientes.
 */
export class UpdateOpportunityTokkoStates {
  constructor(private readonly deps: { readonly uow: ClientsUnitOfWork; readonly clock: Clock }) {}

  async execute(
    input: UpdateTokkoStatesInput,
    actor: Actor,
  ): Promise<Result<void, UpdateOpportunityTokkoStatesError>> {
    if (!actor.can('settings:update')) return err({ type: 'Forbidden' });

    const parsed = UpdateTokkoStatesInputSchema.safeParse(input);
    if (!parsed.success) return err(invalidInput(parsed.error));
    const requested: TokkoStateMapping[] = [];
    for (const state of parsed.data.states) {
      const stageId =
        state.stageId === undefined ? undefined : idOf<'OpportunityStage'>(state.stageId);
      if (state.stageId !== undefined && stageId === undefined) {
        return err({ type: 'InvalidTokkoStates', reason: 'invalid_stage' });
      }
      requested.push({ name: state.name, stageId });
    }
    const now = this.deps.clock.now();

    return this.deps.uow.run(
      async (tx): Promise<Result<void, UpdateOpportunityTokkoStatesError>> => {
        const states = checkTokkoStates(requested, await tx.stages.findAll());
        if (states.isErr()) return err(states.error);

        const entry = auditUpdated(
          actor,
          configTarget(
            'opportunity_settings',
            'opportunity_settings.tokko_states_updated',
            SETTINGS_ID,
          ),
          tokkoStatesAuditState(await tx.opportunitySettings.getTokkoStates()),
          tokkoStatesAuditState(states.value),
        );
        if (!entry) return ok(undefined);

        await tx.opportunitySettings.saveTokkoStates(states.value, actor.id, now);
        await tx.audit.record(entry);
        return ok(undefined);
      },
    );
  }
}
