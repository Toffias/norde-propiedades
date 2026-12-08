'use client';

import type { SearchMatchContactRow } from '@norde/core/clients/contracts';
import {
  OPERATIONS,
  PROPERTY_TYPES,
  type PanelPropertyRow,
} from '@norde/core/properties/contracts';
import type { Page } from '@norde/core/shared';
import { Button } from '@norde/ui/components/button';
import { Card } from '@norde/ui/components/card';
import type { DataTableColumn, DataTableSort } from '@norde/ui/components/data-table';
import type { ComboboxOption } from '@norde/ui/components/paged-combobox';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import type { DataTableSelection } from '@norde/ui/lib/data-table-selection';
import { HomeIcon, MailIcon, MapPinIcon, PhoneOffIcon, XIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { EMPTY_VALUE, formatDate } from '../../../lib/format';
import { loadLocationOptions } from '../../properties/actions';
import { PropertyPhoto } from '../../properties/components/property-photo';
import { PropertyPriceFilter } from '../../properties/components/property-price-filter';
import {
  OPERATION_LABELS,
  PROPERTY_TYPE_LABELS,
  ROOM_FILTER_OPTIONS,
} from '../../properties/labels';
import { operationPrice, placeSummary } from '../../properties/property-format';
import { FilterMultiSelect, FilterSelect, options } from '../../shared/components/list-filters';
import { ListNavigationProvider, ServerDataTable } from '../../shared/components/server-data-table';
import { TypeaheadFilter } from '../../shared/components/typeahead-filter';
import { clientName, userName } from '../client-format';
import { searchDetail, searchTitle } from '../search-match-format';
import { CONTACTS_PREFIX, PROPERTIES_PREFIX } from '../search-match-params';
import { BulkEmailDialog, BulkWhatsappDialog } from './search-match-send-dialogs';

/** Al cambiar un filtro, las dos grillas vuelven a la primera página. */
const PAGE_PARAMS = [`${CONTACTS_PREFIX}Page`, `${PROPERTIES_PREFIX}Page`];

/** Los filtros tal como están en la URL. */
export interface SearchMatchFilterValues {
  readonly operation: string;
  readonly propertyType: readonly string[];
  readonly location: readonly string[];
  readonly currency: string;
  readonly minPrice: string;
  readonly maxPrice: string;
  readonly rooms: readonly string[];
}

/**
 * Filas elegidas en una grilla paginada, con sus datos: la selección sigue al cambiar de página
 * (para armar un envío con contactos de varias páginas).
 */
function useKeptSelection<T extends { readonly id: string }>(rows: readonly T[]) {
  const [selected, setSelected] = useState<ReadonlyMap<string, T>>(new Map());
  const selection: DataTableSelection = { kind: 'ids', ids: [...selected.keys()] };
  function onSelectionChange(next: DataTableSelection) {
    // "Todos los que cumplen el filtro" no se ofrece: hacen falta las filas.
    if (next.kind !== 'ids') return;
    const ids = new Set(next.ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    setSelected((current) => {
      const kept = new Map<string, T>();
      for (const id of ids) {
        const row = current.get(id) ?? byId.get(id);
        if (row !== undefined) kept.set(id, row);
      }
      return kept;
    });
  }
  return {
    rows: [...selected.values()],
    controlled: { selection, onSelectionChange },
    clear: () => {
      setSelected(new Map());
    },
  };
}

function contactHref(row: SearchMatchContactRow): Route {
  // La ficha de la fila: typedRoutes no verifica un segmento dinámico armado.
  return `/contactos/${row.id}` as Route;
}

function propertyHref(row: PanelPropertyRow): Route {
  return `/propiedades/${row.id}` as Route;
}

const CONTACT_COLUMNS: readonly DataTableColumn<SearchMatchContactRow>[] = [
  {
    id: 'name',
    header: 'Contacto',
    sortable: true,
    // Las columnas de texto se achican y truncan: la grilla entra sin scroll horizontal.
    className: 'w-2/5 max-w-0',
    cell: (row) => (
      <div className="flex min-w-0 flex-col">
        <Link
          href={contactHref(row)}
          className="truncate font-medium text-primary-700 hover:underline dark:text-primary-400"
        >
          {clientName(row.name)}
        </Link>
        <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          {userName(row.agent)}
          {!row.hasEmail && <MailIcon className="size-3 opacity-50" aria-label="Sin email" />}
          {!row.hasPhone && <PhoneOffIcon className="size-3" aria-label="Sin teléfono" />}
        </span>
      </div>
    ),
  },
  {
    id: 'searchUpdatedAt',
    header: 'Búsqueda',
    sortable: true,
    className: 'w-3/5 max-w-0',
    cell: (row) => (
      <div className="flex min-w-0 flex-col">
        <span className="truncate" title={row.search.name ?? searchTitle(row.search)}>
          {row.search.name ?? searchTitle(row.search)}
          {row.matchingSearchCount > 1 && (
            <span className="text-muted-foreground"> (+{row.matchingSearchCount - 1})</span>
          )}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {row.search.name === undefined ? searchDetail(row.search) : searchTitle(row.search)}
        </span>
      </div>
    ),
  },
  {
    id: 'lastSentAt',
    header: 'Último envío',
    sortable: true,
    className: 'w-[130px] whitespace-nowrap tabular-nums',
    cell: (row) =>
      row.lastSentAt === undefined ? (
        <span className="text-muted-foreground">Nunca</span>
      ) : (
        formatDate(row.lastSentAt)
      ),
  },
];

const PROPERTY_COLUMNS: readonly DataTableColumn<PanelPropertyRow>[] = [
  {
    id: 'code',
    header: 'Propiedad',
    sortable: true,
    // Toma el ancho que sobra y trunca el título: la grilla entra sin scroll horizontal.
    className: 'w-full max-w-0',
    cell: (row) => (
      <div className="flex min-w-0 items-center gap-3">
        <PropertyPhoto
          propertyId={row.id}
          cover={row.cover}
          className="size-10 shrink-0 rounded-md bg-muted object-cover"
          fallback={
            <span
              className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
              aria-hidden
            >
              <HomeIcon className="size-4" />
            </span>
          }
        />
        <div className="flex min-w-0 flex-col">
          <span className="truncate">
            <Link
              href={propertyHref(row)}
              className="font-medium text-primary-700 tabular-nums hover:underline dark:text-primary-400"
            >
              {row.code}
            </Link>{' '}
            <span title={row.portalTitle}>{row.portalTitle}</span>
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {PROPERTY_TYPE_LABELS[row.propertyType]} · {placeSummary(row)}
            {row.attributes.rooms === undefined || row.attributes.rooms === 0
              ? ''
              : ` · ${String(row.attributes.rooms)} amb.`}
          </span>
        </div>
      </div>
    ),
  },
  {
    id: 'price',
    header: 'Precio',
    className: 'whitespace-nowrap pr-4',
    cell: (row) =>
      row.operations.length === 0 ? (
        <span className="text-muted-foreground">{EMPTY_VALUE}</span>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {row.operations.map((operation) => (
            <li key={operation.operation}>
              <span className="text-muted-foreground">{OPERATION_LABELS[operation.operation]}</span>{' '}
              <span className="font-medium tabular-nums">{operationPrice(operation)}</span>
            </li>
          ))}
        </ul>
      ),
  },
];

/** Los criterios de una búsqueda guardada, como filtros de la pantalla. */
function SearchMatchToolbar({
  filters,
  locationOptions,
}: {
  readonly filters: SearchMatchFilterValues;
  readonly locationOptions: readonly ComboboxOption[];
}) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center">
      <FilterSelect
        param="operation"
        value={filters.operation}
        label="Operación"
        anyLabel="Cualquier operación"
        options={options(OPERATIONS, OPERATION_LABELS)}
      />
      <FilterMultiSelect
        param="propertyType"
        value={filters.propertyType}
        label="Tipo de propiedad"
        anyLabel="Tipo"
        options={options(PROPERTY_TYPES, PROPERTY_TYPE_LABELS)}
      />
      <TypeaheadFilter
        param="location"
        value={locationOptions}
        label="Barrio, localidad o provincia"
        placeholder="Barrio, localidad o provincia"
        icon={MapPinIcon}
        loadPage={loadLocationOptions}
        className="col-span-2 w-full sm:max-w-[320px]"
      />
      <PropertyPriceFilter filters={filters} sortsByPrice={false} />
      <FilterMultiSelect
        param="rooms"
        value={filters.rooms}
        label="Ambientes"
        anyLabel="Ambientes"
        options={ROOM_FILTER_OPTIONS}
        className="w-full sm:w-[150px]"
      />
    </div>
  );
}

/**
 * Pantalla Búsquedas: con los criterios de una búsqueda guardada, a la izquierda los contactos que
 * buscan eso y a la derecha las propiedades que lo cumplen. Elegidos unos y otros, se envían por
 * email (el correo de la computadora) o por WhatsApp.
 */
export function SearchMatchView({
  filters,
  locationOptions,
  contacts,
  contactsSort,
  contactsError,
  properties,
  propertiesSort,
  propertiesError,
  canSend,
}: {
  readonly filters: SearchMatchFilterValues;
  readonly locationOptions: readonly ComboboxOption[];
  readonly contacts: Page<SearchMatchContactRow> | undefined;
  readonly contactsSort: DataTableSort;
  readonly contactsError: string | undefined;
  readonly properties: Page<PanelPropertyRow> | undefined;
  readonly propertiesSort: DataTableSort;
  readonly propertiesError: string | undefined;
  /** `clients:update`: registrar envíos (el caso de uso decide sobre cada contacto). */
  readonly canSend: boolean;
}) {
  const router = useRouter();
  const chosenContacts = useKeptSelection(contacts?.items ?? []);
  const chosenProperties = useKeptSelection(properties?.items ?? []);
  const [dialog, setDialog] = useState<'email' | 'whatsapp' | undefined>();
  const ready = chosenContacts.rows.length > 0 && chosenProperties.rows.length > 0;

  return (
    <div className="flex flex-col gap-5">
      <Card className="gap-0 p-0">
        <div className="border-b border-border px-4 py-3">
          <ListNavigationProvider resetParams={PAGE_PARAMS}>
            <SearchMatchToolbar filters={filters} locationOptions={locationOptions} />
          </ListNavigationProvider>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
          <span className="tabular-nums">
            {chosenContacts.rows.length === 1
              ? '1 contacto'
              : `${String(chosenContacts.rows.length)} contactos`}{' '}
            y{' '}
            {chosenProperties.rows.length === 1
              ? '1 propiedad'
              : `${String(chosenProperties.rows.length)} propiedades`}{' '}
            elegidos
          </span>
          {(chosenContacts.rows.length > 0 || chosenProperties.rows.length > 0) && (
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-muted-foreground"
              onClick={() => {
                chosenContacts.clear();
                chosenProperties.clear();
              }}
            >
              <XIcon />
              Limpiar
            </Button>
          )}
          {canSend && (
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <Button
                variant="outline"
                disabled={!ready}
                onClick={() => {
                  setDialog('email');
                }}
              >
                <MailIcon />
                Enviar por email
              </Button>
              <Button
                disabled={!ready}
                onClick={() => {
                  setDialog('whatsapp');
                }}
              >
                <WhatsAppIcon />
                Enviar por WhatsApp
              </Button>
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="min-w-0 gap-0 overflow-hidden p-0">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">
            Contactos con búsquedas que coinciden
          </h2>
          {contacts === undefined ? (
            <p className="p-5 text-sm text-destructive">{contactsError}</p>
          ) : (
            <ServerDataTable
              label="Contactos con búsquedas que coinciden"
              columns={CONTACT_COLUMNS}
              rows={contacts.items}
              total={contacts.total}
              page={contacts.page}
              pageSize={contacts.pageSize}
              sort={contactsSort}
              getRowId={(row) => row.id}
              paramPrefix={CONTACTS_PREFIX}
              controlledSelection={chosenContacts.controlled}
              selectAllMatching={false}
              empty="Ningún contacto tiene una búsqueda guardada con estos criterios."
            />
          )}
        </Card>
        <Card className="min-w-0 gap-0 overflow-hidden p-0">
          <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">
            Propiedades disponibles que cumplen
          </h2>
          {properties === undefined ? (
            <p className="p-5 text-sm text-destructive">{propertiesError}</p>
          ) : (
            <ServerDataTable
              label="Propiedades disponibles que cumplen"
              columns={PROPERTY_COLUMNS}
              rows={properties.items}
              total={properties.total}
              page={properties.page}
              pageSize={properties.pageSize}
              sort={propertiesSort}
              getRowId={(row) => row.id}
              paramPrefix={PROPERTIES_PREFIX}
              controlledSelection={chosenProperties.controlled}
              selectAllMatching={false}
              empty="No hay propiedades disponibles con estos criterios."
            />
          )}
        </Card>
      </div>

      {dialog === 'email' && (
        <BulkEmailDialog
          contacts={chosenContacts.rows}
          properties={chosenProperties.rows}
          open
          onOpenChange={(open) => {
            if (!open) setDialog(undefined);
          }}
          onSent={() => {
            router.refresh();
          }}
        />
      )}
      {dialog === 'whatsapp' && (
        <BulkWhatsappDialog
          contacts={chosenContacts.rows}
          properties={chosenProperties.rows}
          open
          onOpenChange={(open) => {
            if (!open) {
              setDialog(undefined);
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}
