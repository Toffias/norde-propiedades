import { and, count, desc, eq, gte, isNull, or, sql } from 'drizzle-orm';

import { createMercadoLibreTraffic } from '../adapters/portals/mercadolibre/mercadolibre-traffic';
import { createZonapropTraffic } from '../adapters/portals/zonaprop/zonaprop-traffic';
import type { Database } from '../db/client';
import { mercadoLibreTraffic, zonapropTraffic } from '../db/schema';
import { PORTAL_TRAFFIC_RETENTION_DAYS } from '../jobs/platform-housekeeping';
import type { InfraLogger } from '../shared/logger';

export interface TrafficFilter {
  readonly q: string;
  readonly kind: string;
  readonly page: number;
  readonly selected: string;
}

/** Solo el servidor del panel consulta el historial. Los cuerpos se leen al abrir el detalle. */
function trafficList(db: Database, log: typeof mercadoLibreTraffic) {
  return {
    list: async ({ q, kind, page, selected }: TrafficFilter) => {
      const pageSize = 25;
      const recent = gte(
        log.occurredAt,
        new Date(Date.now() - PORTAL_TRAFFIC_RETENTION_DAYS * 86_400_000),
      );
      const failure = or(isNull(log.status), gte(log.status, 400));
      const filter = and(
        recent,
        kind === 'errors'
          ? failure
          : kind === 'webhook' || kind === 'api'
            ? eq(log.direction, kind)
            : kind === 'writes'
              ? and(eq(log.direction, 'api'), sql`${log.method} <> 'GET'`)
              : undefined,
        q
          ? sql`position(lower(${q}) in lower(concat_ws(' ',${log.path},${log.references},${log.requestId},${log.method},${log.status}))) > 0`
          : undefined,
      );
      const [rows, summary, detail] = await Promise.all([
        db
          .select({
            id: log.id,
            occurredAt: log.occurredAt,
            method: log.method,
            path: log.path,
            direction: log.direction,
            status: log.status,
            durationMs: log.durationMs,
            references: log.references,
            requestId: log.requestId,
          })
          .from(log)
          .where(filter)
          .orderBy(desc(log.occurredAt), desc(log.id))
          .limit(pageSize)
          .offset((page - 1) * pageSize),
        db
          .select({
            total: count(),
            errors: sql<number>`count(*) filter (where ${failure})`.mapWith(Number),
            webhooks: sql<number>`count(*) filter (where ${log.direction}='webhook')`.mapWith(
              Number,
            ),
          })
          .from(log)
          .where(filter),
        /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(selected)
          ? db
              .select()
              .from(log)
              .where(and(filter, eq(log.id, selected)))
              .limit(1)
          : [],
      ]);
      return {
        rows,
        detail: detail[0],
        pageSize,
        total: summary[0]?.total ?? 0,
        errors: summary[0]?.errors ?? 0,
        webhooks: summary[0]?.webhooks ?? 0,
        days: PORTAL_TRAFFIC_RETENTION_DAYS,
      };
    },
  };
}

/** La captura de Mercado Libre, para sus clientes HTTP y su webhook, y su historial. */
export function mercadoLibreTrafficStore(db: Database, logger: InfraLogger) {
  const capture = createMercadoLibreTraffic(async (row) => {
    await db.insert(mercadoLibreTraffic).values(row);
  }, logger);
  return { ...capture, ...trafficList(db, mercadoLibreTraffic) };
}

/** La captura de Zonaprop, para su cliente HTTP y su webhook, y su historial. */
export function zonapropTrafficStore(db: Database, logger: InfraLogger) {
  const capture = createZonapropTraffic(async (row) => {
    await db.insert(zonapropTraffic).values(row);
  }, logger);
  return { ...capture, ...trafficList(db, zonapropTraffic) };
}
