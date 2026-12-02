import {
  PORTFOLIO_REASSIGNMENT_FAILURES,
  PORTFOLIO_REASSIGNMENT_STATUSES,
  PortfolioReassignment,
  type PortfolioReassignmentId,
  type PortfolioReassignmentRepository,
  type PortfolioReassignmentSnapshot,
} from '@norde/core/identity';
import { parseId } from '@norde/core/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import { toJsonb } from '../db/json';
import { importJobs } from '../db/schema';

/**
 * Las reasignaciones de cartera (#248) son corridas de `import_jobs` de este tipo: así se ven en
 * los procesos en segundo plano sin una tabla más (ADR 0040).
 */
export const PORTFOLIO_REASSIGNMENT_KIND = 'user_portfolio';

const OptionsSchema = z.object({ fromUserId: z.uuid(), toUserId: z.uuid() });
const PartSchema = z.object({
  moved: z.record(z.string(), z.int().min(0)),
  skipped: z.int().min(0),
  failure: z.enum(PORTFOLIO_REASSIGNMENT_FAILURES).optional(),
});
const TotalsSchema = z.object({
  parts: z
    .object({ clients: PartSchema.optional(), properties: PartSchema.optional() })
    .default({}),
});

type ImportJobRow = typeof importJobs.$inferSelect;
type StoredPart = z.infer<typeof PartSchema>;

function toPart(part: StoredPart | undefined) {
  return part === undefined
    ? undefined
    : { moved: part.moved, skipped: part.skipped, failure: part.failure };
}

function toSnapshot(row: ImportJobRow): PortfolioReassignmentSnapshot {
  const id = parseId<'PortfolioReassignment'>(row.id);
  if (id.isErr()) throw new Error(`Invalid reassignment id ${row.id}`);
  const options = OptionsSchema.parse(row.options);
  const { parts } = TotalsSchema.parse(row.totals);
  const clients = toPart(parts.clients);
  const properties = toPart(parts.properties);
  return {
    id: id.value,
    fromUserId: options.fromUserId,
    toUserId: options.toUserId,
    status: z.enum(PORTFOLIO_REASSIGNMENT_STATUSES).parse(row.status),
    parts: {
      ...(clients === undefined ? {} : { clients }),
      ...(properties === undefined ? {} : { properties }),
    },
    requestedBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    finishedAt: row.finishedAt ?? undefined,
  };
}

export class DrizzlePortfolioReassignmentRepository implements PortfolioReassignmentRepository {
  constructor(private readonly db: DbExecutor) {}

  async findById(id: PortfolioReassignmentId): Promise<PortfolioReassignment | undefined> {
    const [row] = await this.db
      .select()
      .from(importJobs)
      .where(and(eq(importJobs.id, id), eq(importJobs.kind, PORTFOLIO_REASSIGNMENT_KIND)))
      .limit(1)
      // Las dos partes pueden terminar a la vez: la segunda espera a la primera.
      .for('update');
    return row && PortfolioReassignment.restore(toSnapshot(row));
  }

  async save(reassignment: PortfolioReassignment, actorId: string): Promise<void> {
    const s = reassignment.toSnapshot();
    const values = {
      status: s.status,
      totals: toJsonb({ parts: s.parts }),
      // La causa de cada parte va en `totals`; acá, la primera, para la campana.
      failure: s.parts.clients?.failure ?? s.parts.properties?.failure ?? null,
      finishedAt: s.finishedAt ?? null,
      updatedAt: s.updatedAt,
      updatedBy: actorId,
    };
    await this.db
      .insert(importJobs)
      .values({
        id: s.id,
        kind: PORTFOLIO_REASSIGNMENT_KIND,
        dryRun: false,
        options: toJsonb({ fromUserId: s.fromUserId, toUserId: s.toUserId }),
        startedAt: s.createdAt,
        createdAt: s.createdAt,
        createdBy: s.requestedBy,
        ...values,
      })
      .onConflictDoUpdate({ target: importJobs.id, set: values });
  }
}
