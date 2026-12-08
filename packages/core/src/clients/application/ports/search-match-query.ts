import type { VisibilityFilter } from '../../../identity';
import type { Actor, PageSlice } from '../../../shared';
import type { ClientTypeValue, SearchMatchContactRow } from '../../contracts';
import type { SavedSearchFilter } from '../../domain/saved-search-filter';

/** Las zonas que cubre un filtro por ubicación: lo entrega el módulo de propiedades. */
export interface SearchLocationScope {
  /** Las ubicaciones, sus ancestros y lo que tienen adentro. */
  related(locationIds: readonly string[], actor: Actor): Promise<readonly string[]>;
}

export interface SearchMatchContactsCriteria {
  readonly filter: SavedSearchFilter;
  /** Qué clientes puede ver el actor (los suyos, los de su sucursal o todos). */
  readonly visibility: VisibilityFilter;
  readonly sort: {
    readonly field: 'lastSentAt' | 'name' | 'searchUpdatedAt';
    readonly direction: 'asc' | 'desc';
  };
  readonly offset: number;
  readonly limit: number;
}

export type SearchMatchContactItem = Omit<SearchMatchContactRow, 'agent' | 'contactMasked'> & {
  readonly agentId: string | undefined;
  readonly clientTypes: readonly ClientTypeValue[];
};

/**
 * Contactos con al menos una búsqueda guardada activa compatible con el filtro
 * (`savedSearchMatchesFilter`), uno por fila. Paginado en la base.
 */
export interface SearchMatchContactsQuery {
  list(criteria: SearchMatchContactsCriteria): Promise<PageSlice<SearchMatchContactItem>>;
}
