import type { ErrorLogApp, RecordErrorLogInput } from '@norde/core/reporting/contracts';
import { z } from 'zod';

// Lleva los errores que loguea pino al log de errores (ADR 0061). Recibe cada línea JSON que pino
// escribe con nivel `error` o superior (ya pasada por su `redact`), la traduce al input de
// `RecordErrorLog` y la guarda sin frenar a quien logueó.

/** Niveles numéricos de pino. */
const PINO_ERROR = 50;
const PINO_FATAL = 60;

/** Lo que pino agrega a toda línea y no aporta al contexto del error. */
const OMITTED_KEYS = new Set(['level', 'time', 'pid', 'hostname', 'service', 'msg', 'err', 'v']);

const PinoLine = z
  .object({
    level: z.number(),
    msg: z.string().optional(),
    err: z
      .object({
        type: z.string().optional(),
        message: z.string().optional(),
        stack: z.string().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

/** Una línea de pino lista para `RecordErrorLog`, o `undefined` si no es un error. */
export function parsePinoErrorLine(
  app: ErrorLogApp,
  line: string,
): RecordErrorLogInput | undefined {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    // Una línea que no es JSON (pino siempre escribe JSON): no es un error de la app.
    return undefined;
  }
  const parsed = PinoLine.safeParse(json);
  if (!parsed.success || parsed.data.level < PINO_ERROR) return undefined;
  const { level, msg, err } = parsed.data;
  const context = Object.fromEntries(
    Object.entries(parsed.data).filter(([key]) => !OMITTED_KEYS.has(key)),
  );
  return {
    app,
    level: level >= PINO_FATAL ? 'fatal' : 'error',
    message: msg ?? err?.message ?? 'Error sin mensaje',
    ...(err?.type === undefined ? {} : { errorType: err.type }),
    ...(err?.message === undefined ? {} : { errorMessage: err.message }),
    ...(err?.stack === undefined ? {} : { stack: err.stack }),
    ...(Object.keys(context).length === 0 ? {} : { context }),
  };
}

/** Cuántos errores se guardan por minuto y por proceso: un error en bucle no llena la tabla. */
export const ERROR_LOG_MAX_PER_MINUTE = 30;
const MINUTE_MS = 60_000;

export interface PinoErrorLogSink {
  /** El destino de pino (`pino.multistream`): recibe cada línea serializada. */
  write(line: string): void;
}

/**
 * Destino de pino que guarda los errores. Nunca lanza ni espera: si guardar falla, avisa por
 * `onFailure`, que no tiene que loguear con nivel `error` (volvería a entrar acá).
 */
export function createPinoErrorLogSink(options: {
  readonly app: ErrorLogApp;
  readonly record: (input: RecordErrorLogInput) => Promise<{ readonly ok: boolean }>;
  readonly onFailure: (failure: unknown) => void;
  readonly onThrottled?: (dropped: number) => void;
  readonly maxPerMinute?: number;
  readonly now?: () => number;
}): PinoErrorLogSink {
  const max = options.maxPerMinute ?? ERROR_LOG_MAX_PER_MINUTE;
  const now = options.now ?? Date.now;
  let windowStart = now();
  let inWindow = 0;
  let dropped = 0;

  return {
    write(line) {
      const input = parsePinoErrorLine(options.app, line);
      if (input === undefined) return;
      const current = now();
      if (current - windowStart >= MINUTE_MS) {
        if (dropped > 0) options.onThrottled?.(dropped);
        windowStart = current;
        inWindow = 0;
        dropped = 0;
      }
      if (inWindow >= max) {
        dropped += 1;
        return;
      }
      inWindow += 1;
      options.record(input).then(
        (result) => {
          if (!result.ok) options.onFailure(result);
        },
        (failure: unknown) => {
          options.onFailure(failure);
        },
      );
    },
  };
}
