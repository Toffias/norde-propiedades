import type { OpportunityDeadlineQuery } from '@norde/core/clients';
import { and, asc, eq, isNotNull, isNull, lte, notInArray, sql } from 'drizzle-orm';

import type { DbExecutor } from '../db/executor';
import { clients, opportunities, opportunityStages } from '../db/schema';

/**
 * Las que pasaron el plazo de su estado (#272). Replica `deadlineOf` del dominio: el plazo corre
 * desde lo último entre el cambio de estado y la asignación. Ganada y perdida cierran (las
 * cerradas no vencen); el dominio lo vuelve a verificar al marcarlas. Usa el índice parcial
 * `opportunities_deadline_idx`.
 */
export class DrizzleOpportunityDeadlineQuery implements OpportunityDeadlineQuery {
  constructor(private readonly db: DbExecutor) {}

  async overdueIds(now: Date, limit: number): Promise<string[]> {
    const since = sql`greatest(coalesce(${opportunities.statusChangedAt}, ${opportunities.updatedAt}), ${opportunities.assignedAt})`;
    const rows = await this.db
      .select({ id: opportunities.id })
      .from(opportunities)
      .innerJoin(opportunityStages, eq(opportunityStages.id, opportunities.stageId))
      .innerJoin(clients, eq(clients.id, opportunities.clientId))
      .where(
        and(
          isNotNull(opportunities.agentId),
          isNotNull(opportunities.assignedAt),
          isNull(opportunities.overdueAt),
          notInArray(opportunities.status, ['won', 'lost']),
          isNotNull(opportunityStages.responseHours),
          isNull(clients.deletedAt),
          lte(
            sql`${since} + ${opportunityStages.responseHours} * interval '1 hour'`,
            sql`${now.toISOString()}::timestamptz`,
          ),
        ),
      )
      .orderBy(asc(opportunities.id))
      .limit(limit);
    return rows.map((row) => row.id);
  }
}
