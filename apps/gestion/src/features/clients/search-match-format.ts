import type { SearchMatchSearchSummary } from '@norde/core/clients/contracts';

import { formatMoney } from '../../lib/format';
import { OPERATION_LABELS, PROPERTY_TYPE_LABELS } from '../properties/labels';

// Las búsquedas guardan la operación y los tipos como texto: se muestran con su etiqueta si la hay.
const OPERATION_TEXT: Readonly<Record<string, string>> = OPERATION_LABELS;
const PROPERTY_TYPE_TEXT: Readonly<Record<string, string>> = PROPERTY_TYPE_LABELS;

function priceRange(search: SearchMatchSearchSummary): string | undefined {
  if (search.currency !== 'USD' && search.currency !== 'ARS') return undefined;
  const { currency } = search;
  const money = (cents: bigint | undefined) =>
    cents === undefined ? undefined : formatMoney({ amountCents: cents, currency });
  const min = money(search.minPriceCents);
  const max = money(search.maxPriceCents);
  if (min !== undefined && max !== undefined) return `${min} a ${max}`;
  if (min !== undefined) return `Desde ${min}`;
  if (max !== undefined) return `Hasta ${max}`;
  return undefined;
}

/** "Venta · Departamento, PH": lo que busca, para el título de la celda. */
export function searchTitle(search: SearchMatchSearchSummary): string {
  const operation = OPERATION_TEXT[search.operation] ?? search.operation;
  const types = search.propertyTypes.map((type) => PROPERTY_TYPE_TEXT[type] ?? type).join(', ');
  return [operation, types].filter((part) => part !== '').join(' · ');
}

/** "Hasta US$ 150.000 · 2+ amb. · 3 zonas": el resto de los criterios. */
export function searchDetail(search: SearchMatchSearchSummary): string {
  const zones =
    search.locationCount === 0
      ? 'Cualquier zona'
      : search.locationCount === 1
        ? '1 zona'
        : `${String(search.locationCount)} zonas`;
  return [
    priceRange(search),
    search.minRooms === undefined ? undefined : `${String(search.minRooms)}+ amb.`,
    zones,
  ]
    .filter((part): part is string => part !== undefined)
    .join(' · ');
}

/** El cuerpo de un `mailto:` con destinatarios en copia oculta. */
export function mailtoHref(draft: {
  readonly bcc: readonly string[];
  readonly subject: string;
  readonly body: string;
}): string {
  const params = [
    `bcc=${encodeURIComponent(draft.bcc.join(','))}`,
    `subject=${encodeURIComponent(draft.subject)}`,
    `body=${encodeURIComponent(draft.body)}`,
  ];
  return `mailto:?${params.join('&')}`;
}
