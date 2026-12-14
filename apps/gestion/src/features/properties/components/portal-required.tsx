'use client';

import {
  MIN_PROPERTY_DESCRIPTION_LENGTH,
  type PortalRequiredFieldValue,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { TriangleAlertIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

// Los datos que los portales exigen para publicar (#268): se marcan "(obligatorio)" y, si se
// guardan vacíos, se avisa antes. No impiden guardar: la ficha se completa de a partes.

/** Cómo se nombra cada dato exigido en el aviso. */
export const PORTAL_REQUIRED_LABELS: Readonly<Record<PortalRequiredFieldValue, string>> = {
  price: 'el precio',
  location: 'la ubicación',
  coordinates: 'las coordenadas del mapa',
  description: 'la descripción',
  surfaceTotalM2: 'la superficie total',
  surfaceCoveredM2: 'la superficie cubierta',
  rooms: 'los ambientes',
  bedrooms: 'los dormitorios',
  bathrooms: 'los baños',
};

/** Si la descripción (HTML del editor) alcanza el mínimo que piden los portales, sin el formato. */
export function descriptionIsEnough(html: string): boolean {
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length >= MIN_PROPERTY_DESCRIPTION_LENGTH;
}

/** La marca "(obligatorio)" en rojo de un dato que un portal exige. */
export function RequiredMark() {
  return (
    <span className="font-normal text-destructive" title="Lo exigen los portales">
      (obligatorio)
    </span>
  );
}

/** El rótulo de un campo, con "(obligatorio)" en rojo a la derecha si un portal lo exige. */
export function RequiredLabel({
  children,
  required,
}: {
  readonly children: ReactNode;
  readonly required: boolean;
}) {
  return (
    <>
      {children}
      {required && (
        <>
          {' '}
          <RequiredMark />
        </>
      )}
    </>
  );
}

/**
 * Antes de guardar con datos exigidos vacíos, pregunta si se sigue igual. `guard` corre `proceed`
 * enseguida si no falta nada; si falta, abre el aviso y lo corre al confirmar.
 */
export function usePortalRequiredConfirm() {
  const [pending, setPending] = useState<
    | { readonly missing: readonly PortalRequiredFieldValue[]; readonly proceed: () => void }
    | undefined
  >();

  function guard(missing: readonly PortalRequiredFieldValue[], proceed: () => void) {
    if (missing.length === 0) proceed();
    else setPending({ missing, proceed });
  }

  const missingText = pending?.missing.map((field) => PORTAL_REQUIRED_LABELS[field]).join(', ');
  const dialog = (
    <Dialog
      open={pending !== undefined}
      onOpenChange={(open) => {
        if (!open) setPending(undefined);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={TriangleAlertIcon}>Faltan datos para los portales</DialogTitle>
          <DialogDescription>
            Puede que no se pueda publicar en sitios externos por falta de información requerida
            {missingText === undefined ? '' : ` (${missingText})`}. ¿Querés avanzar de todas formas?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPending(undefined);
            }}
          >
            Volver y completar
          </Button>
          <Button
            type="button"
            onClick={() => {
              const proceed = pending?.proceed;
              setPending(undefined);
              proceed?.();
            }}
          >
            Avanzar igual
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { guard, dialog };
}
