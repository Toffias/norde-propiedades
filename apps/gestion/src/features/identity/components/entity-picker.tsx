'use client';

import { Button } from '@norde/ui/components/button';
import {
  PagedCombobox,
  type ComboboxOption,
  type LoadComboboxPage,
} from '@norde/ui/components/paged-combobox';
import { XIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

/** Alta de lo que no aparece en el selector, sin salir del formulario. */
export interface EntityPickerCreate {
  /** El texto de la opción al pie de la lista, según lo que se buscó. */
  readonly label: (search: string) => string;
  /** El formulario de alta (un diálogo): al crear, `onCreated` deja elegida la opción nueva. */
  readonly render: (props: {
    readonly search: string;
    readonly onCreated: (option: ComboboxOption) => void;
    readonly onClose: () => void;
  }) => ReactNode;
}

/**
 * Selector paginado con búsqueda que guarda solo el ID (lo que espera el contract). La etiqueta de
 * la opción inicial llega de afuera, así no hay que volver a buscarla.
 */
export function EntityPicker({
  value,
  initial,
  onChange,
  loadPage,
  placeholder,
  searchPlaceholder,
  clearLabel,
  id,
  create,
}: {
  readonly value: string | undefined;
  readonly initial: ComboboxOption | undefined;
  readonly onChange: (id: string | undefined) => void;
  readonly loadPage: LoadComboboxPage;
  readonly placeholder: string;
  readonly searchPlaceholder: string;
  /** Si se puede dejar vacío: el texto del botón para quitar la elección. */
  readonly clearLabel?: string;
  /** Para asociarlo a su `<label>` (lo pasa `FormControl`). */
  readonly id?: string;
  /** Si se puede crear lo que no aparece (ej. un contacto nuevo). */
  readonly create?: EntityPickerCreate;
}) {
  const [selected, setSelected] = useState<ComboboxOption | undefined>(initial);
  // Lo que se buscó al pedir el alta: mientras no es `undefined`, el formulario está abierto.
  const [creating, setCreating] = useState<string | undefined>();
  const option = value === undefined ? null : selected?.value === value ? selected : null;

  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <PagedCombobox
          value={option}
          onChange={(next) => {
            setSelected(next ?? undefined);
            onChange(next?.value);
          }}
          loadPage={loadPage}
          placeholder={placeholder}
          searchPlaceholder={searchPlaceholder}
          {...(id === undefined ? {} : { id })}
          create={create === undefined ? undefined : { label: create.label, onCreate: setCreating }}
        />
      </div>
      {create !== undefined &&
        creating !== undefined &&
        create.render({
          search: creating,
          onCreated: (created) => {
            setSelected(created);
            onChange(created.value);
            setCreating(undefined);
          },
          onClose: () => {
            setCreating(undefined);
          },
        })}
      {clearLabel !== undefined && value !== undefined && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={clearLabel}
          onClick={() => {
            setSelected(undefined);
            onChange(undefined);
          }}
        >
          <XIcon className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
