import type { WebChatListingSearch } from '../../container';

import { PUBLIC_COUNT_OPTION_LIMITS } from '@norde/core/properties/contracts';

import {
  countOptions,
  CURRENCY_OPTIONS,
  listingHref,
  type ListingFilters,
} from '../properties/listing-filters';
import { OPERATION_OPTIONS, PROPERTY_TYPE_OPTIONS } from '../properties/search-params';

/**
 * El link "Ver todas las opciones en la web": el listado del sitio con la búsqueda que hizo el
 * agente. Los filtros que el listado no tiene (amenities, apto crédito, expensas) no se pasan, así
 * que la web puede mostrar alguna opción más: el chat los avisa (`catalogOmits`). Un valor
 * desconocido se descarta.
 */
export function chatListingHref(search: WebChatListingSearch): string {
  const filters: { -readonly [K in keyof ListingFilters]: ListingFilters[K] } = {
    sort: 'featured',
    page: 1,
  };
  const operation = OPERATION_OPTIONS.find((o) => o.value === search.operation)?.value;
  const propertyType = PROPERTY_TYPE_OPTIONS.find((o) => o.value === search.propertyType)?.value;
  const currency = CURRENCY_OPTIONS.find((o) => o.value === search.currency)?.value;
  const location = search.location?.trim().slice(0, 100);
  if (operation) filters.operation = operation;
  if (propertyType) filters.propertyTypes = [propertyType];
  if (location) filters.location = location;
  if (currency) filters.currency = currency;
  if (isPositive(search.minPrice)) filters.minPrice = search.minPrice;
  if (isPositive(search.maxPrice)) filters.maxPrice = search.maxPrice;
  if (isPositive(search.minRooms)) {
    filters.rooms = withinRange('rooms', search.minRooms, search.maxRooms);
  }
  if (search.withParking) filters.parking = true;
  if (isPositive(search.minBedrooms)) {
    filters.bedrooms = withinRange('bedrooms', search.minBedrooms, null);
  }
  return listingHref(filters);
}

/**
 * Las opciones del listado que cubren el rango: "2 ambientes" es solo 2, "desde 2" es 2, 3 y "4 o
 * más", y "de 2 a 3" es 2 y 3. Un máximo menor que el mínimo se ignora.
 */
function withinRange(
  facet: 'rooms' | 'bedrooms',
  minimum: number,
  maximum: number | null,
): number[] {
  const limit = PUBLIC_COUNT_OPTION_LIMITS[facet];
  const from = Math.min(minimum, limit);
  const to = maximum !== null && maximum >= minimum ? Math.min(maximum, limit) : limit;
  return countOptions(facet).filter((option) => option >= from && option <= to);
}

function isPositive(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}
