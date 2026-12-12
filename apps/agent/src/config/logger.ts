import { multistream, pino, type Logger } from 'pino';

import type { Env } from './env';

/** Hasta tres niveles de anidamiento: pino no tiene un comodín recursivo. */
function redactPaths(keys: readonly string[]): string[] {
  return keys.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]);
}

/** Datos personales y secretos que nunca se loguean en claro (Ley 25.326). */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers["x-hub-signature-256"]',
  ...redactPaths(['token', 'phone', 'email', 'dni']),
];

/**
 * Destino de los errores (ADR 0061): el logger se crea antes que la base, así que el container lo
 * conecta después. Sin conectar, los errores solo van a stdout.
 */
export class ErrorLogSlot {
  #sink: { write(line: string): void } | undefined;

  connect(sink: { write(line: string): void }): void {
    this.#sink = sink;
  }

  write(line: string): void {
    this.#sink?.write(line);
  }
}

export function createLogger(
  env: Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>,
  errorLog: ErrorLogSlot = new ErrorLogSlot(),
): Logger {
  const options = {
    level: env.LOG_LEVEL,
    base: { service: 'norde-agent' },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  };

  // En la consola de desarrollo, legible: pino-pretty corre en otro hilo y no se combina con el
  // log de errores, que en desarrollo no hace falta.
  if (env.NODE_ENV === 'development' && process.stdout.isTTY) {
    return pino({
      ...options,
      transport: { target: 'pino-pretty', options: { colorize: true } },
    });
  }

  return pino(
    options,
    multistream([
      { level: env.LOG_LEVEL, stream: process.stdout },
      { level: 'error', stream: errorLog },
    ]),
  );
}
