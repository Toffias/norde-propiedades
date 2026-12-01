import { errorSummary, type AgentTurnUsage } from '@norde/agent-kit';
import type {
  ConversationChannel,
  RecordAiLimitHit,
  RecordAiUsage,
} from '@norde/core/conversations';
import type { Actor } from '@norde/core/shared';
import type { Logger } from 'pino';

/** Los topes que aplica el propio agente (los de conversación los registra el core al decidir). */
export type AgentLimit = 'daily_budget' | 'failure_breaker';

export interface AiMonitor {
  /** Un tope del agente dejó sin respuesta a esta conversación. */
  limitHit(limit: AgentLimit, channel: ConversationChannel, conversationId: string): Promise<void>;
  /** Lo que se gastó en OpenAI: un turno (también fallido) o una transcripción. */
  usage(
    channel: ConversationChannel,
    kind: 'turn' | 'failed_turn' | 'transcription',
    costUsd: number,
    usage?: AgentTurnUsage,
  ): Promise<void>;
}

/**
 * Registra el consumo y los topes del agente para la pantalla "Logs de IA" del panel (ADR 0058).
 * Si falla, se loguea y el turno sigue: el monitoreo no puede dejar a un cliente sin respuesta.
 */
export function createAiMonitor(deps: {
  readonly recordLimitHit: Pick<RecordAiLimitHit, 'execute'>;
  readonly recordUsage: Pick<RecordAiUsage, 'execute'>;
  readonly actor: Actor;
  /** El valor de cada tope, como está en el `.env`. */
  readonly limits: Readonly<Record<AgentLimit, number>>;
  readonly logger: Logger;
}): AiMonitor {
  const guarded = async (
    what: string,
    work: () => Promise<{ readonly ok: boolean; readonly error?: unknown }>,
  ) => {
    try {
      const result = await work();
      if (!result.ok) {
        deps.logger.error({ what, error: result.error }, 'AI monitoring rejected an entry');
      }
    } catch (error) {
      deps.logger.error({ what, error: errorSummary(error) }, 'AI monitoring failed');
    }
  };

  return {
    limitHit: (limit, channel, conversationId) =>
      guarded(limit, () =>
        deps.recordLimitHit.execute(
          { limit, channel, conversationId, limitValue: deps.limits[limit] },
          deps.actor,
        ),
      ),
    usage: (channel, kind, costUsd, usage) =>
      guarded(kind, () =>
        deps.recordUsage.execute(
          {
            channel,
            kind,
            costUsd,
            inputTokens: usage?.inputTokens ?? 0,
            cachedInputTokens: usage?.cachedInputTokens ?? 0,
            outputTokens: usage?.outputTokens ?? 0,
          },
          deps.actor,
        ),
      ),
  };
}
