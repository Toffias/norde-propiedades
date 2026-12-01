import type { AiLimit, AiLimitSource, AiUsageKind } from '../../domain/ai-monitoring';
import type { ConversationChannel, ConversationId } from '../../domain/conversation';

/** Un choque con un tope. Se suma a la fila de su tope, sujeto y hora (`limitHitBucket`). */
export interface AiLimitHitEntry {
  readonly id: string;
  readonly limit: AiLimit;
  readonly channel: ConversationChannel | null;
  readonly conversationId: ConversationId | null;
  /** IP ya enmascarado. */
  readonly visitor: string | null;
  /** Cantidad, o centavos de dólar en el presupuesto. */
  readonly limitValue: number;
  readonly at: Date;
}

export interface AiUsageEntry {
  readonly id: string;
  readonly channel: ConversationChannel;
  readonly kind: AiUsageKind;
  readonly costMicroUsd: bigint;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly at: Date;
}

/**
 * Registro del monitoreo del agente (ADR 0058). Es telemetría, no datos de negocio: no lleva
 * auditoría ni eventos. Las filas atadas a una conversación se borran con ella (supresión).
 */
export interface AiMonitoringLog {
  recordLimitHit(entry: AiLimitHitEntry): Promise<void>;
  recordUsage(entry: AiUsageEntry): Promise<void>;
  /** Reemplaza los valores de los topes que informó la app. */
  reportLimitSettings(
    source: AiLimitSource,
    values: Readonly<Partial<Record<AiLimit, number>>>,
    at: Date,
  ): Promise<void>;
}
