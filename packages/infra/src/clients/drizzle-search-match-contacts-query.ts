import {
  CLIENT_TYPES,
  type SearchMatchContactItem,
  type SearchMatchContactsCriteria,
  type SearchMatchContactsQuery,
} from '@norde/core/clients';
import type { PageSlice } from '@norde/core/shared';
import { and, asc, countDistinct, desc, eq, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import type { DbExecutor } from '../db/executor';
import { clients, savedSearches, sharedListings } from '../db/schema';

import { savedSearchesMatchingFilter, visibleClients } from './saved-search-matching';

const ClientTypes = z.array(z.enum(CLIENT_TYPES));

/**
 * Pantalla Búsquedas: los contactos con búsquedas guardadas compatibles con el filtro, uno por fila
 * con la búsqueda más reciente que coincide y el último envío de propiedades. Paginado en SQL.
 */
export class DrizzleSearchMatchContactsQuery implements SearchMatchContactsQuery {
  constructor(private readonly db: DbExecutor) {}

  async list(criteria: SearchMatchContactsCriteria): Promise<PageSlice<SearchMatchContactItem>> {
    const where = and(
      savedSearchesMatchingFilter(criteria.filter),
      visibleClients(criteria.visibility),
    );
    // Las búsquedas que coinciden, numeradas por contacto: la 1 es la más reciente.
    const matching = this.db.$with('matching').as(
      this.db
        .select({
          clientId: savedSearches.clientId,
          searchId: sql<string>`${savedSearches.id}`.as('search_id'),
          searchName: sql<string | null>`${savedSearches.name}`.as('search_name'),
          operation: savedSearches.operation,
          propertyTypes: savedSearches.propertyTypes,
          currency: savedSearches.currency,
          minPriceCents: savedSearches.minPriceCents,
          maxPriceCents: savedSearches.maxPriceCents,
          minRooms: savedSearches.minRooms,
          locationCount: sql<number>`cardinality(${savedSearches.locationIds})`
            .mapWith(Number)
            .as('location_count'),
          searchUpdatedAt: sql<Date>`${savedSearches.updatedAt}`
            .mapWith(savedSearches.updatedAt)
            .as('search_updated_at'),
          rank: sql<number>`row_number() over (partition by ${savedSearches.clientId} order by ${savedSearches.updatedAt} desc, ${savedSearches.id} desc)`
            .mapWith(Number)
            .as('rank'),
          matchCount: sql<number>`count(*) over (partition by ${savedSearches.clientId})`
            .mapWith(Number)
            .as('match_count'),
        })
        .from(savedSearches)
        .innerJoin(clients, eq(clients.id, savedSearches.clientId))
        .where(where),
    );
    // Usa el índice `shared_listings_client_sent_idx`.
    const lastSentAt =
      sql<Date | null>`(select max(${sharedListings.sentAt}) from ${sharedListings} where ${sharedListings.clientId} = ${clients.id})`.mapWith(
        sharedListings.sentAt,
      );

    const [rows, totals] = await Promise.all([
      this.db
        .with(matching)
        .select({
          id: clients.id,
          name: clients.name,
          agentId: clients.agentId,
          clientTypes: clients.clientTypes,
          email: clients.email,
          phone: clients.phoneE164,
          searchId: matching.searchId,
          searchName: matching.searchName,
          operation: matching.operation,
          propertyTypes: matching.propertyTypes,
          currency: matching.currency,
          minPriceCents: matching.minPriceCents,
          maxPriceCents: matching.maxPriceCents,
          minRooms: matching.minRooms,
          locationCount: matching.locationCount,
          searchUpdatedAt: matching.searchUpdatedAt,
          matchCount: matching.matchCount,
          lastSentAt,
        })
        .from(matching)
        .innerJoin(clients, eq(clients.id, matching.clientId))
        .where(eq(matching.rank, 1))
        .orderBy(
          ...orderBy(criteria.sort, { lastSentAt, searchUpdatedAt: matching.searchUpdatedAt }),
        )
        .offset(criteria.offset)
        .limit(criteria.limit),
      this.db
        .select({ total: countDistinct(savedSearches.clientId) })
        .from(savedSearches)
        .innerJoin(clients, eq(clients.id, savedSearches.clientId))
        .where(where),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name ?? undefined,
        agentId: row.agentId ?? undefined,
        clientTypes: ClientTypes.parse(row.clientTypes),
        search: {
          id: row.searchId,
          name: row.searchName ?? undefined,
          operation: row.operation,
          propertyTypes: row.propertyTypes,
          currency: row.currency ?? undefined,
          minPriceCents: row.minPriceCents ?? undefined,
          maxPriceCents: row.maxPriceCents ?? undefined,
          minRooms: row.minRooms ?? undefined,
          locationCount: row.locationCount,
          updatedAt: row.searchUpdatedAt,
        },
        matchingSearchCount: row.matchCount,
        hasEmail: row.email !== null,
        hasPhone: row.phone !== null,
        // `max` de ninguna fila es null aunque el tipo de la columna no lo diga.
        lastSentAt: (row.lastSentAt as Date | null) ?? undefined,
      })),
      total: totals[0]?.total ?? 0,
    };
  }
}

/** Orden pedido y, para desempatar, el ID. "Último envío" ascendente: los que nunca recibieron, primero. */
function orderBy(
  sort: SearchMatchContactsCriteria['sort'],
  columns: { readonly lastSentAt: SQL; readonly searchUpdatedAt: SQL.Aliased<Date> },
): SQL[] {
  const descending = sort.direction === 'desc';
  switch (sort.field) {
    case 'lastSentAt':
      return [
        descending
          ? sql`${columns.lastSentAt} desc nulls last`
          : sql`${columns.lastSentAt} asc nulls first`,
        descending ? desc(clients.id) : asc(clients.id),
      ];
    case 'name':
      return [
        descending ? sql`${clients.name} desc nulls last` : sql`${clients.name} asc nulls last`,
        descending ? desc(clients.id) : asc(clients.id),
      ];
    case 'searchUpdatedAt':
      return [
        descending ? desc(columns.searchUpdatedAt) : asc(columns.searchUpdatedAt),
        descending ? desc(clients.id) : asc(clients.id),
      ];
  }
}
