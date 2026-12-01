import type { ListAiLimitHitsError } from '@norde/core/conversations';

import type { ErrorMessages } from '../../lib/errors';

export const AI_MONITORING_ERROR_MESSAGES = {
  Forbidden: 'No tenés permiso para ver los logs de IA.',
  InvalidInput: 'Los filtros no son válidos. Revisalos y probá de nuevo.',
} satisfies ErrorMessages<ListAiLimitHitsError>;
