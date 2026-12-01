import { err, ok, type Actor, type Clock, type ForbiddenError, type Result } from '../../../shared';
import type { AiLimitStatus, AiMonitoringSummary } from '../../contracts';
import { AI_LIMITS, AI_LIMIT_DEFINITIONS } from '../../domain/ai-monitoring';
import type { AiMonitoringQuery } from '../ports/ai-monitoring-query';

const DAY_MS = 24 * 3_600_000;

/**
 * Lo de arriba de "Logs de IA": gasto y turnos de las últimas 24 h, envíos por canal y, por cada
 * tope, su variable, el valor con que corre y cuántas veces se alcanzó (ADR 0058).
 */
export class GetAiMonitoringSummary {
  constructor(
    private readonly deps: { readonly monitoring: AiMonitoringQuery; readonly clock: Clock },
  ) {}

  async execute(actor: Actor): Promise<Result<AiMonitoringSummary, ForbiddenError>> {
    if (!actor.can('ai-monitoring:read')) return err({ type: 'Forbidden' });
    const now = this.deps.clock.now().getTime();
    const since24h = new Date(now - DAY_MS);
    const since7d = new Date(now - 7 * DAY_MS);
    const { monitoring } = this.deps;

    const [usage, outbound, counts, settings] = await Promise.all([
      monitoring.usageSince(since24h),
      monitoring.outboundSince(since24h),
      monitoring.hitCounts(since24h, since7d),
      monitoring.limitSettings(),
    ]);

    const limits = AI_LIMITS.map((limit): AiLimitStatus => {
      const definition = AI_LIMIT_DEFINITIONS[limit];
      const count = counts.find((c) => c.limit === limit);
      const reported = settings.find((s) => s.source === definition.source);
      return {
        limit,
        source: definition.source,
        variable: definition.variable,
        value: reported?.values[limit] ?? null,
        hits24h: count?.hits24h ?? 0,
        hits7d: count?.hits7d ?? 0,
        lastHitAt: count?.lastAt?.toISOString() ?? null,
      };
    });
    const reportedAt = (source: 'agent' | 'web') =>
      settings.find((s) => s.source === source)?.reportedAt.toISOString() ?? null;

    return ok({
      spentMicroUsd: usage.costMicroUsd,
      turns: usage.turns,
      failedTurns: usage.failedTurns,
      transcriptions: usage.transcriptions,
      whatsappOutbound: outbound.whatsapp ?? 0,
      webChatReplies: outbound.web_chat ?? 0,
      limits,
      reportedAt: { agent: reportedAt('agent'), web: reportedAt('web') },
    });
  }
}
