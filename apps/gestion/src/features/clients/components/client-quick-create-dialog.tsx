'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { UserPlusIcon } from 'lucide-react';

import type { EntityPickerCreate } from '../../identity/components/entity-picker';
import { ClientCreateForm, type ClientFormFrame, type CreatedClient } from './client-create-sheet';

const DIALOG_FRAME: ClientFormFrame = {
  Body: ({ children }) => <div className="flex flex-col gap-4">{children}</div>,
  Footer: ({ children }) => <DialogFooter className="mt-6">{children}</DialogFooter>,
};

/**
 * Alta de un contacto sin salir del formulario en curso (ej. el propietario de una propiedad
 * nueva): arranca con lo que se buscó como nombre y, al crearlo, lo deja elegido.
 */
export function ClientQuickCreateDialog({
  initialName,
  onCreated,
  onClose,
}: {
  readonly initialName: string;
  readonly onCreated: (client: CreatedClient) => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle icon={UserPlusIcon}>Nuevo contacto</DialogTitle>
          <DialogDescription>
            Con nombre y al menos un teléfono o un email. Los demás datos se completan en su ficha.
          </DialogDescription>
        </DialogHeader>
        <ClientCreateForm
          canAssignAgent={false}
          initialName={initialName}
          frame={DIALOG_FRAME}
          onCancel={onClose}
          onCreated={onCreated}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Opción "Crear contacto" de un selector de contactos: abre el alta con lo que se buscó. */
export const CREATE_CLIENT_OPTION: EntityPickerCreate = {
  label: (search) => (search === '' ? 'Crear un contacto nuevo' : `Crear el contacto "${search}"`),
  render: ({ search, onCreated, onClose }) => (
    <ClientQuickCreateDialog
      initialName={search}
      onClose={onClose}
      onCreated={(client) => {
        onCreated({ value: client.id, label: client.name });
      }}
    />
  ),
};
