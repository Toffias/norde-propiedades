import type { ErrorLogApp, ErrorLogLevel } from '@norde/core/reporting/contracts';

// Textos de "Logs de errores" (ADR 0061).

export const ERROR_LOG_APP_LABELS: Readonly<Record<ErrorLogApp, string>> = {
  gestion: 'Panel',
  agent: 'Agente de IA',
  web: 'Sitio web',
};

export const ERROR_LOG_LEVEL_LABELS: Readonly<Record<ErrorLogLevel, string>> = {
  error: 'Error',
  fatal: 'Fatal',
};
