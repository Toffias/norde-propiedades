import {
  err,
  ok,
  parseId,
  type Actor,
  type Clock,
  type ForbiddenError,
  type IdGenerator,
  type Result,
} from '../../../shared';
import { RecordAiLimitHitInputSchema, type RecordAiLimitHitInput } from '../../contracts';
import { limitValueOf, maskIp } from '../../domain/ai-monitoring';
import type { ConversationId } from '../../domain/conversation';
import type { ConversationsUnitOfWork } from '../ports/conversations-transaction';

export type RecordAiLimitHitError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/**
 * Deja constancia de que un tope frenó una respuesta (presupuesto, breaker, topes por IP del
 * sitio), para la pantalla "Logs de IA" (ADR 0058). Los topes de conversación los registra
 * `ReceiveInboundMessages` al decidir.
 */
export class RecordAiLimitHit {
  constructor(
    private readonly deps: {
      readonly uow: ConversationsUnitOfWork;
      readonly ids: IdGenerator;
      readonly clock: Clock;
    },
  ) {}

  async execute(
    input: RecordAiLimitHitInput,
    actor: Actor,
  ): Promise<Result<void, RecordAiLimitHitError>> {
    if (!actor.can('ai-monitoring:record')) return err({ type: 'Forbidden' });
    const parsed = RecordAiLimitHitInputSchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const data = parsed.data;
    let conversationId: ConversationId | null = null;
    if (data.conversationId !== undefined) {
      const id = parseId<'Conversation'>(data.conversationId);
      if (id.isErr()) return err({ type: 'InvalidInput', issues: ['conversationId inválido'] });
      conversationId = id.value;
    }
    await this.deps.uow.run((tx) =>
      tx.monitoring.recordLimitHit({
        id: this.deps.ids.next(),
        limit: data.limit,
        channel: data.channel ?? null,
        conversationId,
        visitor: data.visitorIp === undefined ? null : maskIp(data.visitorIp),
        limitValue: limitValueOf(data.limit, data.limitValue),
        at: this.deps.clock.now(),
      }),
    );
    return ok(undefined);
  }
}
