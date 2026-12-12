import type { GetErrorLogError, ListErrorLogsError } from '@norde/core/reporting';

import type { ErrorMessages } from '../../lib/errors';

export const ERROR_LOG_LIST_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los logs de errores.',
  InvalidInput: 'Los filtros no son válidos. Revisalos y probá de nuevo.',
} satisfies ErrorMessages<ListErrorLogsError>;

export const ERROR_LOG_DETAIL_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los logs de errores.',
  InvalidInput: 'El error pedido no es válido.',
  ErrorLogNotFound: 'Este error ya no está: se borran a los 30 días.',
} satisfies ErrorMessages<GetErrorLogError>;
