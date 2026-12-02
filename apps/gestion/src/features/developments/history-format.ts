import {
  historyReferenceLabel,
  type HistoryReferences,
  type HistoryValue,
} from '@norde/core/audit/contracts';
import { UNIT_IMPORT_FAILURE_LABELS } from '@norde/core/properties/contracts';

import { formatDateOnly } from '../../lib/format';
import { formatHistoryValue, historyFieldLabel } from '../properties/history-format';
import {
  CONSTRUCTION_STATUS_LABELS,
  DEVELOPMENT_HISTORY_FIELD_LABELS,
  DEVELOPMENT_STATUS_DISPLAY,
  DEVELOPMENT_TYPE_LABELS,
} from './labels';

// El historial guarda valores crudos (enums, fechas ISO, IDs): acá se pasan a texto.

const VALUE_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  status: Object.fromEntries(
    Object.entries(DEVELOPMENT_STATUS_DISPLAY).map(([status, display]) => [status, display.label]),
  ),
  developmentType: DEVELOPMENT_TYPE_LABELS,
  constructionStatus: CONSTRUCTION_STATUS_LABELS,
  failure: UNIT_IMPORT_FAILURE_LABELS,
};

export function developmentFieldLabel(field: string): string {
  return DEVELOPMENT_HISTORY_FIELD_LABELS[field] ?? historyFieldLabel(field);
}

// `Array.isArray` no angosta las listas `readonly`.
function isList(value: HistoryValue): value is readonly HistoryValue[] {
  return Array.isArray(value);
}

function chanceOf(item: HistoryValue): { userId: string | undefined; weight: number } | undefined {
  if (typeof item !== 'object' || item === null || isList(item)) return undefined;
  if (typeof item.weight !== 'number') return undefined;
  return { userId: typeof item.userId === 'string' ? item.userId : undefined, weight: item.weight };
}

/** "Camila Pérez (peso 2), Pedro Gómez (peso 1)": el historial guarda los usuarios por ID. */
function chances(value: HistoryValue, references: HistoryReferences): string | undefined {
  if (!isList(value)) return undefined;
  const list = value.flatMap((item) => {
    const chance = chanceOf(item);
    if (chance === undefined) return [];
    const name =
      chance.userId === undefined ? 'Un agente' : historyReferenceLabel(references, chance.userId);
    return [`${name} (peso ${chance.weight.toLocaleString('es-AR')})`];
  });
  return list.length === 0 ? 'Sin derivación' : list.join(', ');
}

export function formatDevelopmentValue(
  field: string,
  value: HistoryValue,
  references: HistoryReferences,
): string {
  if (field === 'chances') {
    const text = chances(value, references);
    if (text !== undefined) return text;
  }
  if (typeof value === 'string') {
    if (field === 'deliveryDate') return formatDateOnly(value);
    const label = VALUE_LABELS[field]?.[value];
    if (label !== undefined) return label;
  }
  return formatHistoryValue(field, value);
}
