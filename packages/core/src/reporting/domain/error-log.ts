// Reglas del log de errores (ADR 0061): qué se guarda de un error que una app logueó.

import { redactDiagnosticText } from './system-health';

/** El mensaje y el error alcanzan para entender qué pasó; el resto va al stack. */
export const MAX_ERROR_LOG_MESSAGE_LENGTH = 1000;
/** Un stack de Node rara vez pasa de 30 líneas: con esto entra entero. */
export const MAX_ERROR_LOG_STACK_LENGTH = 8000;
/** El contexto es para ubicar el error (ruta, cola, componente), no para copiar los datos. */
export const MAX_ERROR_LOG_CONTEXT_KEYS = 30;
export const MAX_ERROR_LOG_CONTEXT_DEPTH = 3;
export const MAX_ERROR_LOG_CONTEXT_VALUE_LENGTH = 500;

/** Un valor del contexto, ya enmascarado. */
export type ErrorLogContextValue =
  | string
  | number
  | boolean
  | null
  | readonly ErrorLogContextValue[]
  | { readonly [key: string]: ErrorLogContextValue };

export type ErrorLogContext = Readonly<Record<string, ErrorLogContextValue>>;

export interface ErrorLogDetails {
  readonly message: string;
  readonly errorType: string | undefined;
  readonly errorMessage: string | undefined;
  readonly stack: string | undefined;
  readonly context: ErrorLogContext | undefined;
}

/**
 * Lo que se guarda de un error: los textos sin emails ni números largos (teléfonos, DNI; Ley
 * 25.326) y recortados, y el contexto acotado en claves, profundidad y largo.
 */
export function redactErrorLog(details: {
  readonly message: string;
  readonly errorType?: string | undefined;
  readonly errorMessage?: string | undefined;
  readonly stack?: string | undefined;
  readonly context?: Readonly<Record<string, unknown>> | undefined;
}): ErrorLogDetails {
  const context = details.context === undefined ? undefined : redactContext(details.context, 1);
  return {
    message: redactDiagnosticText(details.message, MAX_ERROR_LOG_MESSAGE_LENGTH),
    errorType: optionalText(details.errorType, 200),
    errorMessage: optionalText(details.errorMessage, MAX_ERROR_LOG_MESSAGE_LENGTH),
    stack: optionalText(details.stack, MAX_ERROR_LOG_STACK_LENGTH),
    context: context === undefined || Object.keys(context).length === 0 ? undefined : context,
  };
}

function optionalText(text: string | undefined, maxLength: number): string | undefined {
  if (text === undefined) return undefined;
  const redacted = redactDiagnosticText(text, maxLength);
  return redacted === '' ? undefined : redacted;
}

function redactContext(context: object, depth: number): Record<string, ErrorLogContextValue> {
  const entries: [string, unknown][] = Object.entries(context).slice(0, MAX_ERROR_LOG_CONTEXT_KEYS);
  const result: Record<string, ErrorLogContextValue> = {};
  for (const [key, value] of entries) {
    const redacted = redactValue(value, depth);
    if (redacted !== undefined) result[key] = redacted;
  }
  return result;
}

function redactValue(value: unknown, depth: number): ErrorLogContextValue | undefined {
  if (value === null) return null;
  if (typeof value === 'string') {
    return redactDiagnosticText(value, MAX_ERROR_LOG_CONTEXT_VALUE_LENGTH);
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (depth >= MAX_ERROR_LOG_CONTEXT_DEPTH) return '[…]';
  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ERROR_LOG_CONTEXT_KEYS)
      .map((item: unknown) => redactValue(item, depth + 1) ?? null);
  }
  if (typeof value === 'object') {
    return redactContext(value, depth + 1);
  }
  // Funciones, símbolos, bigint, undefined: no se guardan.
  return undefined;
}
