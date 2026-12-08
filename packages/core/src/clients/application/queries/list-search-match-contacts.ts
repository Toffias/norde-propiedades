import { OWNERSHIP_RULES, visibilityFilter } from '../../../identity';
import {
  err,
  ok,
  toOffsetLimit,
  toPage,
  type Actor,
  type ForbiddenError,
  type Page,
  type Result,
} from '../../../shared';
import {
  ListSearchMatchContactsQuerySchema,
  SEARCH_MATCH_OPEN_ROOM_OPTION,
  type ListSearchMatchContactsQuery,
  type SearchMatchContactRow,
} from '../../contracts';
import { savedSearchFilter } from '../../domain/saved-search-filter';
import { masksOwnerContact } from '../client-support';
import type { ClientAgents } from '../ports/client-agents';
import type { SearchLocationScope, SearchMatchContactsQuery } from '../ports/search-match-query';

export type ListSearchMatchContactsError =
  ForbiddenError | { readonly type: 'InvalidInput'; readonly issues: readonly string[] };

/**
 * Pantalla Búsquedas: los contactos que el actor puede ver con una búsqueda guardada compatible con
 * los criterios (misma operación, algún tipo y zona en común, rango de precio que se superpone),
 * con su último envío de propiedades. Paginado en la base.
 */
export class ListSearchMatchContacts {
  constructor(
    private readonly deps: {
      readonly matches: SearchMatchContactsQuery;
      readonly locations: SearchLocationScope;
      readonly agents: ClientAgents;
    },
  ) {}

  async execute(
    input: ListSearchMatchContactsQuery,
    actor: Actor,
  ): Promise<Result<Page<SearchMatchContactRow>, ListSearchMatchContactsError>> {
    const visibility = visibilityFilter(actor, OWNERSHIP_RULES.clientsRead);
    if (visibility.kind === 'none') return err({ type: 'Forbidden' });
    const parsed = ListSearchMatchContactsQuerySchema.safeParse(input);
    if (!parsed.success) {
      return err({ type: 'InvalidInput', issues: parsed.error.issues.map((i) => i.message) });
    }
    const query = parsed.data;
    const chosen = query.location ?? [];
    // Una zona que ya no existe en el catálogo no cubre nada: queda ella sola, sin coincidencias.
    const related = chosen.length === 0 ? [] : await this.deps.locations.related(chosen, actor);
    const filter = savedSearchFilter({
      operation: query.operation,
      propertyTypes: query.propertyType ?? [],
      locationIds: chosen.length > 0 && related.length === 0 ? chosen : related,
      currency: query.currency,
      minPriceCents: query.minPrice,
      maxPriceCents: query.maxPrice,
      rooms: query.rooms ?? [],
      openRoomOption: SEARCH_MATCH_OPEN_ROOM_OPTION,
    });

    const { page, pageSize } = query;
    const slice = await this.deps.matches.list({
      filter,
      visibility,
      sort: query.sort,
      ...toOffsetLimit({ page, pageSize }),
    });
    const agentIds = [...new Set(slice.items.flatMap((item) => item.agentId ?? []))];
    const names = await this.deps.agents.names(agentIds);
    const items = slice.items.map(({ agentId, clientTypes, ...item }): SearchMatchContactRow => {
      const masked = masksOwnerContact(actor, clientTypes);
      return {
        ...item,
        agent: agentId === undefined ? undefined : { id: agentId, name: names.get(agentId) },
        contactMasked: masked,
      };
    });
    return ok(toPage({ items, total: slice.total }, { page, pageSize }));
  }
}
