import {
  err,
  ok,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import { RecordAiUsageInputSchema, type RecordAiUsageInput } from '../../contracts';
import { usdToMicros } from '../../domain/ai-monitoring';
import type { ConversationsUnitOfWork } from '../ports/conversations-transaction';

export type RecordAiUsageError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/** Guarda el gasto estimado de un turno del agente o de una transcripción (ADR 0058). */
export class RecordAiUsage {
  constructor(
    private readonly deps: {
      readonly uow: ConversationsUnitOfWork;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RecordAiUsageInput,
    actor: Actor,
  ): Promise<Result<void, RecordAiUsageError>> {
    if (!actor.can('ai-monitoring:record')) return err({ type: 'Forbidden' });
    const parsed = RecordAiUsageInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const data = parsed.data;
    await this.deps.uow.run((tx) =>
      tx.monitoring.recordUsage({
        id: this.deps.ids.next(),
        channel: data.channel,
        kind: data.kind,
        costMicroUsd: usdToMicros(data.costUsd),
        inputTokens: data.inputTokens,
        cachedInputTokens: data.cachedInputTokens,
        outputTokens: data.outputTokens,
        at: this.deps.clock.now(),
      }),
    );
    return ok(undefined);
  }
}
