// La pantalla Búsquedas: qué contactos tienen una búsqueda guardada compatible con unos criterios
// (los mismos que se cargan en una búsqueda). El listado lo resuelve en SQL con este mismo criterio
// (un test de integración verifica que coincidan).

import type { MatchableSearch } from './saved-search-match';

/** Rango de precio del filtro, en una moneda. Sin topes no hay rango. */
export interface SavedSearchFilterPrice {
  readonly currency: string;
  readonly minCents: bigint | undefined;
  readonly maxCents: bigint | undefined;
}

export interface SavedSearchFilter {
  /** Sin operación: cualquiera. */
  readonly operation: string | undefined;
  /** Vacío: cualquier tipo. */
  readonly propertyTypes: readonly string[];
  /** Las zonas elegidas, con sus ancestros y lo que tienen adentro. Vacío: cualquiera. */
  readonly locationIds: readonly string[];
  readonly price: SavedSearchFilterPrice | undefined;
  /** El máximo de ambientes que ofrece el filtro; `undefined`: sin tope. */
  readonly roomsUpTo: number | undefined;
}

export interface SavedSearchFilterValues {
  readonly operation: string | undefined;
  readonly propertyTypes: readonly string[];
  readonly locationIds: readonly string[];
  readonly currency: string | undefined;
  readonly minPriceCents: bigint | undefined;
  readonly maxPriceCents: bigint | undefined;
  /** Opciones de ambientes elegidas ("1" a "4"); la "o más" no pone tope. */
  readonly rooms: readonly string[];
  /** La opción que significa "o más". */
  readonly openRoomOption: string;
}

/**
 * Los criterios del filtro, normalizados. De los ambientes importa el tope: quien busca "desde 2"
 * también quiere uno de 3. Con la opción "o más" elegida no hay tope.
 */
export function savedSearchFilter(values: SavedSearchFilterValues): SavedSearchFilter {
  const hasRange = values.minPriceCents !== undefined || values.maxPriceCents !== undefined;
  const rooms = values.rooms.flatMap((option) => {
    const count = Number(option);
    return Number.isInteger(count) && count > 0 ? [count] : [];
  });
  const roomsUpTo =
    rooms.length === 0 || values.rooms.includes(values.openRoomOption)
      ? undefined
      : Math.max(...rooms);
  return {
    operation: values.operation,
    propertyTypes: [...new Set(values.propertyTypes)],
    locationIds: [...new Set(values.locationIds)],
    price:
      values.currency !== undefined && hasRange
        ? {
            currency: values.currency,
            minCents: values.minPriceCents,
            maxCents: values.maxPriceCents,
          }
        : undefined,
    roomsUpTo,
  };
}

/**
 * Una búsqueda guardada es compatible con el filtro si busca lo mismo o algo más amplio: la misma
 * operación, alguno de los tipos, alguna de las zonas, un rango de precio que se superpone (en la
 * misma moneda) y un mínimo de ambientes que el filtro alcanza. Lo que la búsqueda no define no
 * la descarta.
 */
export function savedSearchMatchesFilter(
  search: MatchableSearch,
  filter: SavedSearchFilter,
): boolean {
  if (filter.operation !== undefined && search.operation !== filter.operation) return false;
  if (
    filter.propertyTypes.length > 0 &&
    search.propertyTypes.length > 0 &&
    !search.propertyTypes.some((type) => filter.propertyTypes.includes(type))
  ) {
    return false;
  }
  if (
    filter.locationIds.length > 0 &&
    search.locationIds.length > 0 &&
    !search.locationIds.some((id) => filter.locationIds.includes(id))
  ) {
    return false;
  }
  if (
    filter.roomsUpTo !== undefined &&
    search.minRooms !== undefined &&
    search.minRooms > filter.roomsUpTo
  ) {
    return false;
  }
  return priceOverlaps(search, filter.price);
}

function priceOverlaps(
  search: MatchableSearch,
  price: SavedSearchFilterPrice | undefined,
): boolean {
  const searchHasRange = search.minPriceCents !== undefined || search.maxPriceCents !== undefined;
  if (price === undefined || search.currency === undefined || !searchHasRange) return true;
  if (search.currency !== price.currency) return false;
  if (
    price.maxCents !== undefined &&
    search.minPriceCents !== undefined &&
    search.minPriceCents > price.maxCents
  ) {
    return false;
  }
  if (
    price.minCents !== undefined &&
    search.maxPriceCents !== undefined &&
    search.maxPriceCents < price.minCents
  ) {
    return false;
  }
  return true;
}
