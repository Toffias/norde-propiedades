// Contracts del diagnóstico del sistema (ADR 0060): la cola de eventos (outbox) y los jobs de pg-boss,
// para entender por qué algo no se procesó sin entrar al servidor.

import { z } from 'zod';

import { pageQuerySchema } from '../../shared/contracts';

/** Los fallos son pocos: con 50 por página alcanza para revisarlos. */
export const MAX_SYSTEM_HEALTH_PAGE_SIZE = 50;
export const SYSTEM_HEALTH_PAGE_SIZE = 20;
/** Cuántas horas hacia atrás se miran los jobs; pg-boss los purga a los 14 días. */
export const DEFAULT_FAILED_JOBS_HOURS = 72;
export const MAX_FAILED_JOBS_HOURS = 24 * 14;

const pageSizeSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(MAX_SYSTEM_HEALTH_PAGE_SIZE)
  .default(SYSTEM_HEALTH_PAGE_SIZE);

export const ListFailedJobsQuerySchema = pageQuerySchema({
  sortable: ['recent'],
  defaultSort: { field: 'recent', direction: 'desc' },
}).extend({
  pageSize: pageSizeSchema,
  /** La cola de pg-boss (`property.media-variants`…), tal como la muestra el resumen. */
  queue: z.string().trim().min(1).max(200).optional(),
  hours: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_FAILED_JOBS_HOURS)
    .default(DEFAULT_FAILED_JOBS_HOURS),
});
export type ListFailedJobsQuery = z.input<typeof ListFailedJobsQuerySchema>;

export const ListOutboxFailuresQuerySchema = pageQuerySchema({
  sortable: ['recent'],
  defaultSort: { field: 'recent', direction: 'desc' },
}).extend({ pageSize: pageSizeSchema });
export type ListOutboxFailuresQuery = z.input<typeof ListOutboxFailuresQuerySchema>;

/** Cuántos jobs de una cola hay en cada estado, en la ventana del resumen. */
export interface QueueJobCounts {
  readonly queue: string;
  readonly created: number;
  readonly retry: number;
  readonly active: number;
  readonly completed: number;
  readonly failed: number;
  /** El último fallo de la cola, si hubo (ISO 8601). */
  readonly lastFailedAt: string | undefined;
}

export interface SystemHealthSummary {
  /** Cuándo se calculó (ISO 8601). */
  readonly checkedAt: string;
  readonly outbox: {
    /** Eventos que todavía no pasaron a una cola. */
    readonly pending: number;
    /** De esos, los que fallaron al menos una vez. */
    readonly failing: number;
    /** El pendiente más viejo (ISO 8601): si es de hace mucho, el relay no está corriendo. */
    readonly oldestPendingAt: string | undefined;
  };
  /** Sin el esquema de pg-boss (todavía no arrancaron los jobs), `undefined`. */
  readonly jobs:
    | {
        readonly windowHours: number;
        readonly queues: readonly QueueJobCounts[];
      }
    | undefined;
}

/** Un job que se quedó sin reintentos. Sin sus datos: pueden tener datos personales. */
export interface FailedJobItem {
  readonly id: string;
  readonly queue: string;
  readonly retryCount: number;
  readonly retryLimit: number;
  readonly createdAt: string;
  readonly startedAt: string | undefined;
  readonly failedAt: string | undefined;
  /** El error, con los teléfonos y emails enmascarados y recortado. */
  readonly error: string | undefined;
  /** El evento del outbox que lo originó, si vino de uno (el ID del job es el del evento). */
  readonly eventType: string | undefined;
}

/** Un evento que no se pudo pasar a la cola. Sin su payload: puede tener datos personales. */
export interface OutboxFailureItem {
  readonly id: string;
  readonly eventType: string;
  readonly aggregateId: string;
  readonly attempts: number;
  readonly recordedAt: string;
  readonly nextAttemptAt: string | undefined;
  readonly error: string | undefined;
}
