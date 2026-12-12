// Contracts del log de errores (ADR 0061): los errores que loguean las apps, guardados en la base
// para verlos desde el panel sin entrar al servidor.

import { z } from 'zod';

import { multiValueSchema, pageQuerySchema } from '../../shared/contracts';

/** La app que logueó el error. */
export const ERROR_LOG_APPS = ['gestion', 'agent', 'web'] as const;
export type ErrorLogApp = (typeof ERROR_LOG_APPS)[number];

/** Los niveles de pino que se guardan: `error` (50) y `fatal` (60). */
export const ERROR_LOG_LEVELS = ['error', 'fatal'] as const;
export type ErrorLogLevel = (typeof ERROR_LOG_LEVELS)[number];

/** Cuántos días se guardan: la limpieza diaria borra lo anterior. */
export const ERROR_LOG_RETENTION_DAYS = 30;

export const MAX_ERROR_LOG_PAGE_SIZE = 50;
export const ERROR_LOG_PAGE_SIZE = 25;

/**
 * Un error tal como lo logueó la app. Los textos vienen sin tope: el dominio los enmascara y los
 * recorta antes de guardarlos.
 */
export const RecordErrorLogInputSchema = z.object({
  app: z.enum(ERROR_LOG_APPS),
  level: z.enum(ERROR_LOG_LEVELS),
  message: z.string(),
  errorType: z.string().optional(),
  errorMessage: z.string().optional(),
  stack: z.string().optional(),
  context: z.record(z.string(), z.unknown()).optional(),
});
export type RecordErrorLogInput = z.input<typeof RecordErrorLogInputSchema>;

export const ListErrorLogsQuerySchema = pageQuerySchema({
  sortable: ['occurredAt'],
  defaultSort: { field: 'occurredAt', direction: 'desc' },
})
  .extend({
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_ERROR_LOG_PAGE_SIZE)
      .default(ERROR_LOG_PAGE_SIZE),
    app: multiValueSchema(z.enum(ERROR_LOG_APPS)),
    level: multiValueSchema(z.enum(ERROR_LOG_LEVELS)),
    /** Fechas `AAAA-MM-DD` de Buenos Aires, inclusive. */
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((query) => query.from === undefined || query.to === undefined || query.from <= query.to, {
    message: 'La fecha "desde" es posterior a "hasta".',
    path: ['to'],
  });
export type ListErrorLogsQuery = z.input<typeof ListErrorLogsQuerySchema>;

export const GetErrorLogQuerySchema = z.object({ id: z.uuid() });
export type GetErrorLogQuery = z.input<typeof GetErrorLogQuerySchema>;

/** Una fila del listado: sin stack ni contexto, que se ven en el detalle. */
export interface ErrorLogItem {
  readonly id: string;
  /** ISO 8601. */
  readonly occurredAt: string;
  readonly app: ErrorLogApp;
  readonly level: ErrorLogLevel;
  readonly message: string;
  readonly errorType: string | undefined;
  readonly errorMessage: string | undefined;
}

/** Un valor del contexto, ya enmascarado. */
export type ErrorLogContextValue =
  | string
  | number
  | boolean
  | null
  | readonly ErrorLogContextValue[]
  | { readonly [key: string]: ErrorLogContextValue };

export interface ErrorLogDetail extends ErrorLogItem {
  readonly stack: string | undefined;
  /** Dónde pasó: ruta, cola, componente… Enmascarado. */
  readonly context: Readonly<Record<string, ErrorLogContextValue>> | undefined;
}
