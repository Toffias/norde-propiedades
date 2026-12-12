import type { PageSlice } from '../../../shared';
import type { ErrorLogApp, ErrorLogLevel } from '../../contracts';
import type { ErrorLogContext } from '../../domain/error-log';

/** Un error guardado (ADR 0061), ya enmascarado. */
export interface ErrorLogRecord {
  readonly id: string;
  readonly occurredAt: Date;
  readonly app: ErrorLogApp;
  readonly level: ErrorLogLevel;
  readonly message: string;
  readonly errorType: string | undefined;
  readonly errorMessage: string | undefined;
  readonly stack: string | undefined;
  readonly context: ErrorLogContext | undefined;
}

/** Guarda los errores que loguean las apps. Solo de inserción: la limpieza diaria borra lo viejo. */
export interface ErrorLogRepository {
  append(record: ErrorLogRecord): Promise<void>;
}

export interface ErrorLogCriteria {
  readonly apps: readonly ErrorLogApp[] | undefined;
  readonly levels: readonly ErrorLogLevel[] | undefined;
  /** `[from, to)` en instantes UTC. */
  readonly from: Date | undefined;
  readonly to: Date | undefined;
}

export interface ErrorLogPageRequest {
  readonly offset: number;
  readonly limit: number;
  readonly direction: 'asc' | 'desc';
}

/** Lectura del log de errores, paginada en la base. */
export interface ErrorLogQuery {
  list(criteria: ErrorLogCriteria, page: ErrorLogPageRequest): Promise<PageSlice<ErrorLogRecord>>;
  find(id: string): Promise<ErrorLogRecord | undefined>;
}
