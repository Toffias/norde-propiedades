import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import { ReportAiLimitSettingsInputSchema, type ReportAiLimitSettingsInput } from '../../contracts';
import { limitsOf, limitValueOf, type AiLimit } from '../../domain/ai-monitoring';
import type { ConversationsUnitOfWork } from '../ports/conversations-transaction';

export type ReportAiLimitSettingsError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/**
 * Cada app informa al arrancar con qué valores de sus topes corre, así el panel los muestra al
 * lado de cuántas veces se alcanzaron (ADR 0058). Solo se guardan los topes de esa app.
 */
export class ReportAiLimitSettings {
  constructor(
    private readonly deps: { readonly uow: ConversationsUnitOfWork; readonly clock: Clock },
  ) {}

  async execute(
    input: ReportAiLimitSettingsInput,
    actor: Actor,
  ): Promise<Result<void, ReportAiLimitSettingsError>> {
    if (!actor.can('ai-monitoring:record')) return err({ type: 'Forbidden' });
    const parsed = ReportAiLimitSettingsInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const { source, values } = parsed.data;
    const own: Partial<Record<AiLimit, number>> = {};
    for (const limit of limitsOf(source)) {
      const value = values[limit];
      if (value !== undefined) own[limit] = limitValueOf(limit, value);
    }
    await this.deps.uow.run((tx) =>
      tx.monitoring.reportLimitSettings(source, own, this.deps.clock.now()),
    );
    return ok(undefined);
  }
}
