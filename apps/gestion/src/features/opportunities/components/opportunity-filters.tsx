'use client';

import {
  OPPORTUNITY_STATUS_LABELS,
  OPPORTUNITY_STATUS_VALUES,
} from '@norde/core/clients/contracts';
import { Label } from '@norde/ui/components/label';
import { Popover, PopoverContent, PopoverTrigger } from '@norde/ui/components/popover';
import { useId } from 'react';

import { DateRange, SearchInput } from '../../clients/components/clients-toolbar';
import { loadClientTagOptions } from '../../clients/tag-actions';
import { loadBranchOptions } from '../../identity/actions';
import { EntityPicker } from '../../identity/components/entity-picker';
import { UserFilter } from '../../identity/components/user-filter';
import { channelOptions } from '../../shared/channel-options';
import { FilterMultiSelect, options } from '../../shared/components/list-filters';
import { MoreFiltersButton } from '../../shared/components/more-filters-button';
import { useListNavigation } from '../../shared/components/server-data-table';

import { OpportunitySortSelect, type OpportunitySort } from './opportunity-view-controls';

/** Filtros del pipeline tal como están en la URL: texto, o listas en los de varios valores. */
export interface OpportunityFilterValues {
  readonly q: string;
  readonly agentId: string;
  readonly branchId: string;
  readonly tagId: string;
  readonly originChannel: readonly string[];
  readonly category: readonly string[];
  readonly createdFrom: string;
  readonly createdTo: string;
  readonly updatedFrom: string;
  readonly updatedTo: string;
}

export interface OpportunityFilterPermissions {
  /** Filtrar por agente: elegir entre los usuarios (`users:read`). */
  readonly pickAgents: boolean;
  /** Filtrar por sucursal (`branches:read`). */
  readonly pickBranches: boolean;
}

/** El orden, sucursal, etiqueta y fechas: lo menos usado, en un popover. */
function MoreFilters({
  filters,
  sort,
  permissions,
}: {
  readonly filters: OpportunityFilterValues;
  readonly sort: OpportunitySort;
  readonly permissions: OpportunityFilterPermissions;
}) {
  const id = useId();
  const { setParams } = useListNavigation();
  const active = [
    filters.branchId,
    filters.tagId,
    filters.createdFrom,
    filters.createdTo,
    filters.updatedFrom,
    filters.updatedTo,
  ].filter((value) => value !== '').length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <MoreFiltersButton active={active} title="Más filtros y orden" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[min(92vw,340px)] flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium">Ordenar por</span>
          <OpportunitySortSelect sort={sort} className="h-9 sm:w-full" />
        </div>
        {permissions.pickBranches && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-branch`} className="text-xs">
              Sucursal
            </Label>
            <EntityPicker
              id={`${id}-branch`}
              value={filters.branchId === '' ? undefined : filters.branchId}
              initial={
                filters.branchId === ''
                  ? undefined
                  : { value: filters.branchId, label: 'Sucursal elegida' }
              }
              onChange={(branchId) => {
                setParams({ branchId });
              }}
              loadPage={loadBranchOptions}
              placeholder="Todas las sucursales"
              searchPlaceholder="Buscar sucursal"
              clearLabel="Quitar la sucursal"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-tag`} className="text-xs">
            Etiqueta del contacto
          </Label>
          <EntityPicker
            id={`${id}-tag`}
            value={filters.tagId === '' ? undefined : filters.tagId}
            initial={
              filters.tagId === '' ? undefined : { value: filters.tagId, label: 'Etiqueta elegida' }
            }
            onChange={(tagId) => {
              setParams({ tagId });
            }}
            loadPage={loadClientTagOptions}
            placeholder="Cualquier etiqueta"
            searchPlaceholder="Buscar etiqueta"
            clearLabel="Quitar la etiqueta"
          />
        </div>
        <DateRange
          label="Creación"
          from={{ param: 'createdFrom', value: filters.createdFrom }}
          to={{ param: 'createdTo', value: filters.createdTo }}
        />
        <DateRange
          label="Última actualización"
          from={{ param: 'updatedFrom', value: filters.updatedFrom }}
          to={{ param: 'updatedTo', value: filters.updatedTo }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Búsqueda por contacto, categoría, canal de origen, agente y más filtros (con el orden de todos los estados). */
export function OpportunityFilters({
  filters,
  sort,
  permissions,
  agentLabel,
}: {
  readonly filters: OpportunityFilterValues;
  readonly sort: OpportunitySort;
  readonly permissions: OpportunityFilterPermissions;
  /** El nombre del agente filtrado, si se conoce (para el selector). */
  readonly agentLabel: string | undefined;
}) {
  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center">
      <div className="col-span-3 sm:contents">
        <SearchInput
          value={filters.q}
          placeholder="Contacto: nombre, teléfono, email o DNI"
          label="Buscar oportunidades por contacto"
        />
      </div>
      <FilterMultiSelect
        param="category"
        value={filters.category}
        label="Categoría"
        anyLabel="Todas las categorías"
        options={options(OPPORTUNITY_STATUS_VALUES, OPPORTUNITY_STATUS_LABELS)}
        className="w-full sm:w-[210px]"
      />
      <FilterMultiSelect
        param="originChannel"
        value={filters.originChannel}
        label="Canal de origen"
        anyLabel="Todos los canales"
        options={channelOptions(filters.originChannel)}
        className="w-full sm:w-[190px]"
      />
      {permissions.pickAgents && (
        <div className="order-last col-span-3 sm:order-none sm:contents">
          <UserFilter
            param="agentId"
            value={filters.agentId}
            selectedLabel={agentLabel ?? 'Agente elegido'}
            label="Agente de la oportunidad"
            placeholder="Todos los agentes"
            searchPlaceholder="Buscar agente"
            clearLabel="Quitar el agente"
          />
        </div>
      )}
      <MoreFilters filters={filters} sort={sort} permissions={permissions} />
    </div>
  );
}
