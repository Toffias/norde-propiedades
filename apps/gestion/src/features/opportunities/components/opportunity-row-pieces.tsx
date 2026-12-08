'use client';

import type { OpportunityPipelineRow } from '@norde/core/clients/contracts';
import { Button } from '@norde/ui/components/button';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import { cn } from '@norde/ui/lib/utils';
import { AlarmClockIcon, HistoryIcon, HouseIcon, StickyNoteIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';

import { clientName } from '../../clients/client-format';

import type { OpportunityCardTarget } from './opportunity-card-dialogs';

// Lo que comparten una fila de la lista y una tarjeta del tablero.

/** Los diálogos que se abren desde una oportunidad: nota, historial o escribirle por WhatsApp. */
export type OpportunityDialog = 'note' | 'history' | 'whatsapp';

export function opportunityTarget(row: OpportunityPipelineRow): OpportunityCardTarget {
  return { id: row.id, clientId: row.client.id, clientName: clientName(row.client.name) };
}

/** Pasó el plazo de su estado sin moverse (#272): el asesor ya recibió el aviso. */
export function OverdueBadge({ row }: { readonly row: OpportunityPipelineRow }) {
  if (!row.overdue) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-destructive"
      title="Pasó el plazo de este estado: movela de estado"
    >
      <AlarmClockIcon className="h-3 w-3" aria-hidden />
      Vencida
    </span>
  );
}

/** La propiedad por la que consultó, con link a su ficha. */
export function PropertyLink({
  property,
  className,
}: {
  readonly property: NonNullable<OpportunityPipelineRow['property']>;
  readonly className?: string;
}) {
  return (
    <Link
      // La ficha de la propiedad: typedRoutes no verifica un string armado.
      href={`/propiedades/${property.id}` as Route}
      className={cn(
        'inline-flex min-w-0 items-center gap-1 text-xs text-primary hover:underline',
        className,
      )}
      title={property.title}
    >
      <HouseIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {property.code} · {property.title}
      </span>
    </Link>
  );
}

/** Agregar nota, historial y WhatsApp: los atajos de una oportunidad. */
export function OpportunityQuickActions({
  row,
  onDialog,
}: {
  readonly row: OpportunityPipelineRow;
  readonly onDialog: (row: OpportunityPipelineRow, dialog: OpportunityDialog) => void;
}) {
  const name = clientName(row.client.name);
  const phone = row.client.phone;
  return (
    <div className="flex items-center">
      {row.can.update && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Nota a la oportunidad de ${name}`}
          title="Agregar nota"
          onClick={() => {
            onDialog(row, 'note');
          }}
        >
          <StickyNoteIcon className="h-4 w-4" />
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Historial de la oportunidad de ${name}`}
        title="Historial"
        onClick={() => {
          onDialog(row, 'history');
        }}
      >
        <HistoryIcon className="h-4 w-4" />
      </Button>
      {!row.client.contactMasked && phone !== undefined && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`WhatsApp a ${name}`}
          title="Enviar WhatsApp"
          onClick={() => {
            onDialog(row, 'whatsapp');
          }}
        >
          <WhatsAppIcon className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}
