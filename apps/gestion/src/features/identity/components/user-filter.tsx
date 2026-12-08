'use client';

import { Label } from '@norde/ui/components/label';
import { useId } from 'react';

import { useListNavigation } from '../../shared/components/server-data-table';
import { loadUserOptions } from '../actions';
import { EntityPicker } from './entity-picker';

/**
 * Filtro por usuario siempre visible en el toolbar de una grilla (`?appraiserId=...`): el rótulo
 * queda solo para lectores de pantalla y el placeholder dice qué filtra.
 */
export function UserFilter({
  param,
  value,
  selectedLabel,
  label,
  placeholder,
  searchPlaceholder,
  clearLabel,
}: {
  readonly param: string;
  readonly value: string;
  /** El nombre del usuario elegido, para mostrarlo antes de cargar las opciones. */
  readonly selectedLabel: string;
  readonly label: string;
  readonly placeholder: string;
  readonly searchPlaceholder: string;
  readonly clearLabel: string;
}) {
  const id = useId();
  const { setParams } = useListNavigation();
  return (
    <div className="col-span-2 w-full sm:col-span-1 sm:w-[220px]">
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <EntityPicker
        id={id}
        value={value === '' ? undefined : value}
        initial={value === '' ? undefined : { value, label: selectedLabel }}
        onChange={(next) => {
          setParams({ [param]: next });
        }}
        loadPage={loadUserOptions}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        clearLabel={clearLabel}
      />
    </div>
  );
}
