import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { coreSchema } from './core-schema';

/**
 * Outbox de eventos de dominio: se escriben en la misma transacción que el cambio y un relay
 * los publica en pg-boss. Así no se pierde un evento si el proceso se cae.
 */
export const outbox = coreSchema.table(
  'outbox',
  {
    id: uuid('id').primaryKey(),
    eventType: text('event_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    /** Después de un fallo, no se reintenta antes de esto (backoff exponencial, #221). */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
  },
  (t) => [
    index('outbox_pending_idx')
      .on(t.recordedAt)
      .where(sql`published_at is null`),
    // La purga diaria borra los publicados hace más de un mes.
    index('outbox_published_idx')
      .on(t.publishedAt)
      .where(sql`published_at is not null`),
  ],
);

/**
 * Los errores que loguean las apps (`error` y `fatal` de pino), para verlos en "Logs de errores"
 * (ADR 0061). Ya enmascarados; la limpieza diaria borra los de más de 30 días.
 */
export const errorLogs = coreSchema.table(
  'error_logs',
  {
    id: uuid('id').primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    /** `gestion`, `agent` o `web`. */
    app: text('app').notNull(),
    /** `error` o `fatal`. */
    level: text('level').notNull(),
    message: text('message').notNull(),
    errorType: text('error_type'),
    errorMessage: text('error_message'),
    stack: text('stack'),
    /** Dónde pasó (ruta, cola, componente), enmascarado. */
    context: jsonb('context'),
  },
  (t) => [
    // El listado (más recientes primero) y la purga diaria.
    index('error_logs_occurred_idx').on(t.occurredAt.desc(), t.id.desc()),
    // Filtros por app y por nivel, con el mismo orden.
    index('error_logs_app_occurred_idx').on(t.app, t.occurredAt.desc()),
    index('error_logs_level_occurred_idx').on(t.level, t.occurredAt.desc()),
  ],
);

/**
 * Trazabilidad: quién hizo qué, cuándo y sobre qué entidad, con el diff (módulo audit).
 * Solo de inserción: el puerto `AuditLog` no tiene cómo actualizar ni borrar. La única excepción
 * es la supresión de datos de un cliente (ADR 0015).
 */
export const auditLog = coreSchema.table(
  'audit_log',
  {
    id: uuid('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    /** `{ campo: { before, after } }`, con valores crudos (centavos, IDs, fechas ISO). */
    changes: jsonb('changes'),
    /** Desde dónde: `gestion`, `agent`, `web`, `scheduler`, `import`. */
    source: text('source'),
    /** Agrupa las entradas de un mismo command o request. */
    correlationId: text('correlation_id'),
    /** Clientes cuyos datos aparecen en la entrada: es lo que permite la supresión. */
    clientIds: uuid('client_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** Solo en acciones de usuarios (login, exportaciones). */
    ip: text('ip'),
    userAgent: text('user_agent'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('audit_log_entity_idx').on(t.entityType, t.entityId, t.occurredAt),
    index('audit_log_occurred_idx').on(t.occurredAt),
    // Noticias: feed por tipo de entidad.
    index('audit_log_entity_type_occurred_idx').on(t.entityType, t.occurredAt.desc()),
    // Mi cuenta: lo que hizo cada usuario, en total y por área.
    index('audit_log_actor_occurred_idx').on(t.actorId, t.occurredAt.desc()),
    index('audit_log_actor_entity_type_occurred_idx').on(
      t.actorId,
      t.entityType,
      t.occurredAt.desc(),
    ),
    index('audit_log_client_ids_idx').using('gin', t.clientIds),
    index('audit_log_correlation_idx')
      .on(t.correlationId)
      .where(sql`correlation_id is not null`),
  ],
);

/** Constancia de una supresión de datos, sin datos personales (Ley 25.326). */
export const erasureRecords = coreSchema.table(
  'erasure_records',
  {
    id: uuid('id').primaryKey(),
    erasedEntityType: text('erased_entity_type').notNull(),
    erasedEntityId: uuid('erased_entity_id').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    executedBy: text('executed_by').notNull(),
    executedAt: timestamp('executed_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('erasure_records_executed_idx').on(t.executedAt),
    index('erasure_records_entity_idx').on(t.erasedEntityType, t.erasedEntityId),
  ],
);

/** Corridas de importación (API de Tokko, planillas de clientes y unidades). */
export const importJobs = coreSchema.table(
  'import_jobs',
  {
    id: uuid('id').primaryKey(),
    /** `properties_tokko` / `clients_xlsx` / `units_xlsx` / `tokko_users`. */
    kind: text('kind').notNull(),
    /** `pending` / `running` / `done` / `failed`. */
    status: text('status').notNull().default('pending'),
    dryRun: boolean('dry_run').notNull().default(false),
    /** Archivo subido (planillas). */
    storageKey: text('storage_key'),
    /** Nombre del archivo tal como se subió, para el historial. */
    fileName: text('file_name'),
    /**
     * Cómo se lee el archivo: el mapeo de columnas y el agente a cargo (`clients_xlsx`), o el
     * emprendimiento (`units_xlsx`).
     */
    options: jsonb('options')
      .notNull()
      .default(sql`'{}'::jsonb`),
    totals: jsonb('totals')
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Por qué falló entera (`unreadable_file`, `file_missing`…). */
    failure: text('failure'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
  },
  (t) => [
    index('import_jobs_kind_created_idx').on(t.kind, t.createdAt),
    // Procesos en segundo plano (ADR 0040): las en curso de quien las pidió y las recién terminadas.
    index('import_jobs_active_creator_idx')
      .on(t.createdBy)
      .where(sql`status in ('pending', 'running')`),
    index('import_jobs_creator_updated_idx').on(t.createdBy, t.updatedAt),
    index('import_jobs_updated_idx').on(t.updatedAt),
    /** Las importaciones de unidades de un emprendimiento, las más recientes primero. */
    index('import_jobs_units_development_idx')
      .on(sql`(${t.options} ->> 'developmentId')`, t.createdAt)
      .where(sql`${t.kind} = 'units_xlsx'`),
  ],
);

export const importJobErrors = coreSchema.table(
  'import_job_errors',
  {
    id: uuid('id').primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'cascade' }),
    rowNumber: integer('row_number'),
    entityType: text('entity_type'),
    /** Qué pasó con la fila (`duplicate`, `invalid_phone`…), sin datos personales. */
    message: text('message').notNull(),
    /** Fila original, sin datos personales en claro. */
    raw: jsonb('raw'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('import_job_errors_job_row_idx').on(t.jobId, t.rowNumber)],
);

/** Equivalencia entre IDs externos (Tokko) e internos: idempotencia de las corridas. */
export const importMappings = coreSchema.table(
  'import_mappings',
  {
    id: uuid('id').primaryKey(),
    /** `tokko`. */
    source: text('source').notNull(),
    entityType: text('entity_type').notNull(),
    externalId: text('external_id').notNull(),
    internalId: uuid('internal_id').notNull(),
    /** El cliente pidió la supresión: la importación no lo vuelve a crear. */
    erasedAt: timestamp('erased_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('import_mappings_external_uq').on(t.source, t.entityType, t.externalId),
    index('import_mappings_internal_idx').on(t.entityType, t.internalId),
  ],
);

/**
 * Claves de idempotencia de las altas (ADR 0050): un reintento con la misma clave devuelve lo que
 * guardó el primero. Se escribe en la transacción del command; si el command falla, el rollback
 * la libera. `result` guarda solo IDs y valores simples, nunca datos personales.
 */
export const idempotencyKeys = coreSchema.table(
  'idempotency_keys',
  {
    actorId: text('actor_id').notNull(),
    command: text('command').notNull(),
    key: uuid('key').notNull(),
    result: jsonb('result'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('idempotency_keys_scope_uq').on(t.actorId, t.command, t.key),
    // La purga diaria borra las de más de una semana.
    index('idempotency_keys_created_idx').on(t.createdAt),
  ],
);
