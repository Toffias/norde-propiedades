import type { PageSlice } from '../../../shared';

/** Conteos de una cola de pg-boss en la ventana pedida. */
export interface QueueJobCountsRecord {
  readonly queue: string;
  readonly created: number;
  readonly retry: number;
  readonly active: number;
  readonly completed: number;
  readonly failed: number;
  readonly lastFailedAt: Date | undefined;
}

export interface OutboxStatusRecord {
  readonly pending: number;
  readonly failing: number;
  readonly oldestPendingAt: Date | undefined;
}

export interface FailedJobRecord {
  readonly id: string;
  readonly queue: string;
  readonly retryCount: number;
  readonly retryLimit: number;
  readonly createdAt: Date;
  readonly startedAt: Date | undefined;
  readonly failedAt: Date | undefined;
  /** El error crudo que guardó pg-boss; el caso de uso lo enmascara. */
  readonly error: string | undefined;
  readonly eventType: string | undefined;
}

export interface OutboxFailureRecord {
  readonly id: string;
  readonly eventType: string;
  readonly aggregateId: string;
  readonly attempts: number;
  readonly recordedAt: Date;
  readonly nextAttemptAt: Date | undefined;
  readonly error: string | undefined;
}

export interface SystemHealthPageRequest {
  readonly offset: number;
  readonly limit: number;
  readonly direction: 'asc' | 'desc';
}

/**
 * Lectura de las tablas de plataforma: el outbox y los jobs de pg-boss. Los jobs devuelven
 * `undefined` si el esquema de pg-boss todavía no existe.
 */
export interface SystemHealthQuery {
  outboxStatus(): Promise<OutboxStatusRecord>;
  queueCounts(since: Date): Promise<readonly QueueJobCountsRecord[] | undefined>;
  listFailedJobs(
    criteria: { readonly since: Date; readonly queue: string | undefined },
    page: SystemHealthPageRequest,
  ): Promise<PageSlice<FailedJobRecord> | undefined>;
  listOutboxFailures(page: SystemHealthPageRequest): Promise<PageSlice<OutboxFailureRecord>>;
}
