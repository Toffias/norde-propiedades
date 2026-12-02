import {
  historyReferenceKind,
  historyReferenceLabel,
  type HistoryReferences,
  type HistoryValue,
} from '@norde/core/audit/contracts';

import type { HistoryFormat } from './components/audit-history-grid';

// `Array.isArray` no angosta las listas `readonly`.
function isIdList(value: HistoryValue): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** El valor de un campo: si guarda IDs, sus nombres ("Camila Pérez", "(borrado)"). */
export function formatHistoryChangeValue(
  format: HistoryFormat,
  field: string,
  value: HistoryValue,
  references: HistoryReferences,
): string {
  if (historyReferenceKind(field) !== undefined) {
    if (typeof value === 'string' && value !== '') return historyReferenceLabel(references, value);
    if (isIdList(value) && value.length > 0) {
      return value.map((id) => historyReferenceLabel(references, id)).join(', ');
    }
  }
  return format.formatValue(field, value, references);
}
