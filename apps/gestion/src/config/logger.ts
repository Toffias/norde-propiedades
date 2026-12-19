import 'server-only';

import { destination, multistream, pino, type Logger } from 'pino';

import { getLogLevel } from './env';

/** Hasta tres niveles de anidamiento: pino no tiene un comodín recursivo. */
function redactPaths(keys: readonly string[]): string[] {
  return keys.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]);
}

/** Datos personales y secretos que nunca se loguean en claro (Ley 25.326). */
const REDACT_PATHS = redactPaths([
  'token',
  'phone',
  'email',
  'dni',
  'password',
  'cookie',
  // El código de la verificación en dos pasos por email (ADR 0063).
  'otp',
]);

declare global {
  /**
   * Dónde se guardan los errores (ADR 0061). Lo conecta el container, que tiene la base. Vive en el
   * proceso y no en el módulo: `instrumentation.ts` (que loguea los errores de los requests) y las
   * rutas pueden cargar copias distintas de este archivo.
   */
  var nordeErrorLogSink: { write(line: string): void } | undefined;
}

let logger: Logger | undefined;

/** Conecta el log de errores: desde acá, cada `error` y `fatal` también se guarda en la base. */
export function setErrorLogSink(sink: { write(line: string): void }): void {
  globalThis.nordeErrorLogSink = sink;
}

/** JSON a stdout y, los errores, también al log de errores. Se crea al primer uso. */
export function getLogger(): Logger {
  const level = getLogLevel();
  logger ??= pino(
    {
      level,
      base: { service: 'norde-gestion' },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    },
    multistream([
      { level, stream: destination(1) },
      {
        level: 'error',
        stream: { write: (line: string) => globalThis.nordeErrorLogSink?.write(line) },
      },
    ]),
  );
  return logger;
}
