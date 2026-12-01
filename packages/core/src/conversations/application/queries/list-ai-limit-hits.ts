import {
  err,
  ok,
  toOffsetLimit,
  toPage,
  type Actor,
  type ForbiddenError,
  type Result,
} from '../../../shared';
import {
  ListAiLimitHitsQuerySchema,
  type AiLimitHitItem,
  type AiLimitHitsPage,
  type ListAiLimitHitsQuery,
} from '../../contracts';
import { maskExternalId } from '../../domain/ai-monitoring';
import type { AiLimitHitRow, AiMonitoringQuery } from '../ports/ai-monitoring-query';

export type ListAiLimitHitsError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/** Los topes alcanzados, de a una fila por tope, sujeto y hora; los más recientes primero. */
export class ListAiLimitHits {
  constructor(private readonly deps: { readonly monitoring: AiMonitoringQuery }) {}

  async execute(
    input: ListAiLimitHitsQuery,
    actor: Actor,
  ): Promise<Result<AiLimitHitsPage, ListAiLimitHitsError>> {
    if (!actor.can('ai-monitoring:read')) return err({ type: 'Forbidden' });
    const parsed = ListAiLimitHitsQuerySchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const { sort, limit, ...page } = parsed.data;
    const slice = await this.deps.monitoring.listHits(
      { limits: limit },
      { direction: sort.direction, ...toOffsetLimit(page) },
    );
    return ok(toPage({ items: slice.items.map(toItem), total: slice.total }, page));
  }
}

function toItem(row: AiLimitHitRow): AiLimitHitItem {
  return {
    id: row.id,
    limit: row.limit,
    channel: row.channel,
    conversationId: row.conversationId,
    clientId: row.clientId,
    // En el chat del sitio el identificador es una sesión anónima: no dice nada.
    contact:
      row.channel === 'whatsapp' && row.externalId !== null ? maskExternalId(row.externalId) : null,
    visitor: row.visitor,
    limitValue: row.limitValue,
    hits: row.hits,
    firstAt: row.firstAt.toISOString(),
    lastAt: row.lastAt.toISOString(),
  };
}
