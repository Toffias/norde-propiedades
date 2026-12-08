import {
  MAX_SAVED_SEARCH_LOCATIONS,
  MAX_SAVED_SEARCH_NAME_LENGTH,
  MAX_SAVED_SEARCH_ROOMS,
  type SavedSearchFields,
} from './saved-search';

/**
 * Nombre de la búsqueda cuando la zona que pidió el cliente no se encontró en el catálogo: el
 * asesor la completa. Mientras lo conserve, el agente lo puede reemplazar.
 */
export const UNCONFIRMED_ZONE_PREFIX = 'Zona a confirmar: ';

/** Lo que el cliente le pidió al agente de IA, con los valores ya validados contra el catálogo. */
export interface ContactSearchCriteria {
  readonly opportunityId: string;
  readonly operation: string;
  readonly propertyType: string | undefined;
  readonly currency: string | undefined;
  readonly minPriceCents: bigint | undefined;
  readonly maxPriceCents: bigint | undefined;
  readonly minRooms: number | undefined;
  /** Ubicaciones del catálogo que encontró el agente. */
  readonly locationIds: readonly string[];
  /** La zona tal como la dijo el cliente. */
  readonly locationText: string | undefined;
}

/**
 * La búsqueda que queda en el contacto cuando el agente de IA registra una consulta con
 * preferencias. Sin ninguna preferencia más allá de la operación (tipo, zona, precio o ambientes),
 * no hay búsqueda: no sirve para cruzar con el stock. Se guarda sin envío automático: el cliente no
 * pidió recibir novedades, lo decide el asesor.
 */
export function contactSearchFields(
  criteria: ContactSearchCriteria,
): SavedSearchFields | undefined {
  const locationIds = [...new Set(criteria.locationIds)].slice(0, MAX_SAVED_SEARCH_LOCATIONS);
  const zone = criteria.locationText?.trim();
  const hasCurrency = criteria.currency !== undefined;
  let minPriceCents = hasCurrency ? criteria.minPriceCents : undefined;
  const maxPriceCents = hasCurrency ? criteria.maxPriceCents : undefined;
  // Un rango invertido no se puede guardar: se queda el tope, que es lo que más importa.
  if (minPriceCents !== undefined && maxPriceCents !== undefined && minPriceCents > maxPriceCents) {
    minPriceCents = undefined;
  }
  if (minPriceCents === 0n) minPriceCents = undefined;
  const rooms = criteria.minRooms;
  const minRooms =
    rooms !== undefined && rooms >= 1 && rooms <= MAX_SAVED_SEARCH_ROOMS ? rooms : undefined;
  const hasPrice = minPriceCents !== undefined || maxPriceCents !== undefined;

  const hasPreference =
    criteria.propertyType !== undefined ||
    locationIds.length > 0 ||
    (zone !== undefined && zone !== '') ||
    hasPrice ||
    minRooms !== undefined;
  if (!hasPreference) return undefined;

  const name =
    locationIds.length === 0 && zone
      ? `${UNCONFIRMED_ZONE_PREFIX}${zone}`.slice(0, MAX_SAVED_SEARCH_NAME_LENGTH).trim()
      : undefined;
  return {
    name,
    opportunityId: criteria.opportunityId,
    operation: criteria.operation,
    propertyTypes: criteria.propertyType === undefined ? [] : [criteria.propertyType],
    currency: hasPrice ? criteria.currency : undefined,
    minPriceCents,
    maxPriceCents,
    locationIds,
    minRooms,
    autoSend: false,
    frequency: 'weekly',
  };
}

/**
 * Una búsqueda por oportunidad: si el cliente vuelve a pedir otra cosa, el agente reemplaza los
 * criterios. Conserva lo que decidió el asesor: el nombre que le puso, el envío automático y la
 * frecuencia.
 */
export function mergeContactSearch(
  current: SavedSearchFields,
  incoming: SavedSearchFields,
): SavedSearchFields {
  const advisorNamed =
    current.name !== undefined && !current.name.startsWith(UNCONFIRMED_ZONE_PREFIX);
  return {
    ...incoming,
    name: advisorNamed ? current.name : incoming.name,
    opportunityId: current.opportunityId,
    autoSend: current.autoSend,
    frequency: current.frequency,
  };
}
