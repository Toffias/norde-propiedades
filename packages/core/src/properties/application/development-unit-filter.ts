import type { Currency, PanelRoomOption } from '../contracts';
import { countOptionRanges } from '../domain/public-search';

import type { DevelopmentUnitFilter } from './ports/development-list-query';

/**
 * Ambientes y precio del listado de emprendimientos (#270) como filtro de sus unidades. Sin
 * ninguno de los dos, no filtra. Sin moneda no hay rango de precio (lo exige el contract).
 */
export function developmentUnitFilter(query: {
  readonly rooms?: readonly PanelRoomOption[] | undefined;
  readonly currency?: Currency | undefined;
  readonly minPrice?: bigint | undefined;
  readonly maxPrice?: bigint | undefined;
}): DevelopmentUnitFilter | undefined {
  const roomRanges =
    query.rooms === undefined || query.rooms.length === 0
      ? undefined
      : countOptionRanges('rooms', query.rooms.map(Number));
  const price =
    query.currency === undefined
      ? undefined
      : { currency: query.currency, minCents: query.minPrice, maxCents: query.maxPrice };
  return roomRanges === undefined && price === undefined ? undefined : { roomRanges, price };
}
