import type { PageSlice } from '../../../shared';
import type { AiLimit, AiLimitSource } from '../../domain/ai-monitoring';
import type { ConversationChannel } from '../../domain/conversation';

export interface AiUsageTotals {
  readonly costMicroUsd: bigint;
  readonly turns: number;
  readonly failedTurns: number;
  readonly transcriptions: number;
}

export interface AiLimitHitCounts {
  readonly limit: AiLimit;
  readonly hits24h: number;
  readonly hits7d: number;
  readonly lastAt: Date | null;
}

export interface AiLimitSettingsRow {
  readonly source: AiLimitSource;
  readonly values: Readonly<Partial<Record<AiLimit, number>>>;
  readonly reportedAt: Date;
}

/** Fila cruda del listado: la conversación con su teléfono sin enmascarar. */
export interface AiLimitHitRow {
  readonly id: string;
  readonly limit: AiLimit;
  readonly channel: ConversationChannel | null;
  readonly conversationId: string | null;
  readonly clientId: string | null;
  readonly externalId: string | null;
  readonly visitor: string | null;
  readonly limitValue: number;
  readonly hits: number;
  readonly firstAt: Date;
  readonly lastAt: Date;
}

export interface AiLimitHitFilter {
  readonly limits?: readonly AiLimit[] | undefined;
}

export interface AiMonitoringQuery {
  usageSince(since: Date): Promise<AiUsageTotals>;
  /** Mensajes enviados por canal desde `since`. */
  outboundSince(since: Date): Promise<Readonly<Partial<Record<ConversationChannel, number>>>>;
  /** Choques por tope (suma de `hits`) desde cada fecha; solo los topes con alguno. */
  hitCounts(since24h: Date, since7d: Date): Promise<readonly AiLimitHitCounts[]>;
  limitSettings(): Promise<readonly AiLimitSettingsRow[]>;
  listHits(
    filter: AiLimitHitFilter,
    page: { readonly offset: number; readonly limit: number; readonly direction: 'asc' | 'desc' },
  ): Promise<PageSlice<AiLimitHitRow>>;
}
