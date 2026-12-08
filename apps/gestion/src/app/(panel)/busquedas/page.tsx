import { accessScope, OWNERSHIP_RULES } from '@norde/core/identity';
import {
  ListSearchMatchContactsQuerySchema,
  SearchMatchFilterSchema,
} from '@norde/core/clients/contracts';
import { ListPanelPropertiesQuerySchema } from '@norde/core/properties/contracts';
import { MAX_FILTER_VALUES } from '@norde/core/shared/contracts';
import { PageHeader } from '@norde/ui/components/page-header';
import { SearchCheckIcon } from 'lucide-react';
import type { Metadata } from 'next';

import { getContainer } from '../../../container';
import {
  SearchMatchView,
  type SearchMatchFilterValues,
} from '../../../features/clients/components/search-match-view';
import { SEARCH_MATCH_CONTACTS_ERROR_MESSAGES } from '../../../features/clients/messages';
import { CONTACTS_PREFIX, PROPERTIES_PREFIX } from '../../../features/clients/search-match-params';
import { PROPERTY_LIST_ERROR_MESSAGES } from '../../../features/properties/messages';
import { locationOption } from '../../../features/properties/property-format';
import { messageForError } from '../../../lib/errors';
import { parseListParams, unprefixedParams, type SearchParams } from '../../../lib/list-params';
import { requireSession } from '../../../lib/session';

export const metadata: Metadata = { title: 'Búsquedas' };

/** Los filtros que comparten las dos grillas: los criterios de una búsqueda guardada. */
const FILTER_KEYS = [
  'operation',
  'propertyType',
  'location',
  'currency',
  'minPrice',
  'maxPrice',
  'rooms',
] as const;
const PAGING = ['page', 'pageSize', 'sort'] as const;

/** El valor de un param tal como está en la URL, para mostrarlo en los filtros. */
function raw(params: SearchParams, key: string, invalidKeys: readonly string[]): string {
  if (invalidKeys.includes(key)) return '';
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

function pick(params: SearchParams, keys: readonly string[]): SearchParams {
  return Object.fromEntries(keys.map((key) => [key, params[key]]));
}

export default async function SearchesPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const params = await searchParams;
  const { value: filter, invalidKeys } = parseListParams(
    SearchMatchFilterSchema,
    pick(params, FILTER_KEYS),
  );
  // Los filtros que quedaron válidos, como los espera cada contract.
  const filterParams = Object.fromEntries(
    Object.entries(pick(params, FILTER_KEYS)).filter(([key]) => !invalidKeys.includes(key)),
  );
  const { value: contactsQuery } = parseListParams(ListSearchMatchContactsQuerySchema, {
    ...filterParams,
    ...unprefixedParams(params, CONTACTS_PREFIX, PAGING),
  });
  const { value: propertiesQuery } = parseListParams(ListPanelPropertiesQuerySchema, {
    ...filterParams,
    // Solo lo que se puede ofrecer: las disponibles (las que el sitio muestra).
    status: 'available',
    ...unprefixedParams(params, PROPERTIES_PREFIX, PAGING),
  });

  const { clients, properties } = getContainer();
  const [contacts, matchingProperties, chosenLocations] = await Promise.all([
    clients.listSearchMatchContacts.execute(contactsQuery, actor),
    properties.listPanelProperties.execute(propertiesQuery, actor),
    // El nombre de las ubicaciones elegidas: en la URL viajan solo sus IDs.
    filter.location === undefined
      ? undefined
      : properties.searchLocations.execute(
          { ids: filter.location, page: 1, pageSize: MAX_FILTER_VALUES },
          actor,
        ),
  ]);

  const filters: SearchMatchFilterValues = {
    operation: filter.operation ?? '',
    propertyType: filter.propertyType ?? [],
    location: filter.location ?? [],
    currency: filter.currency ?? '',
    // Los montos se muestran como se escribieron: el contract ya los pasó a centavos.
    minPrice: raw(params, 'minPrice', invalidKeys),
    maxPrice: raw(params, 'maxPrice', invalidKeys),
    rooms: filter.rooms ?? [],
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        icon={SearchCheckIcon}
        title="Búsquedas"
        subtitle="Cruzá lo que buscan tus contactos con la cartera y enviales las propiedades"
      />
      {invalidKeys.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Algunos filtros de la dirección no eran válidos ({invalidKeys.join(', ')}) y no se usaron.
        </p>
      )}
      <SearchMatchView
        filters={filters}
        locationOptions={
          chosenLocations?.isOk() === true ? chosenLocations.value.items.map(locationOption) : []
        }
        contacts={contacts.isOk() ? contacts.value : undefined}
        contactsSort={contactsQuery.sort}
        contactsError={
          contacts.isErr()
            ? messageForError(contacts.error, SEARCH_MATCH_CONTACTS_ERROR_MESSAGES)
            : undefined
        }
        properties={matchingProperties.isOk() ? matchingProperties.value : undefined}
        propertiesSort={propertiesQuery.sort}
        propertiesError={
          matchingProperties.isErr()
            ? messageForError(matchingProperties.error, PROPERTY_LIST_ERROR_MESSAGES)
            : undefined
        }
        canSend={accessScope(actor, OWNERSHIP_RULES.clientsUpdate) !== undefined}
      />
    </div>
  );
}
