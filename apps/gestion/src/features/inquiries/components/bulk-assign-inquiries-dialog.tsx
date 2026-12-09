'use client';

import {
  BULK_ASSIGN_SKIP_REASON_LABELS,
  OPPORTUNITY_TYPE_LABELS,
  OPPORTUNITY_TYPE_VALUES,
  type BulkAssignInquiriesOutput,
  type OpportunityTypeValue,
} from '@norde/core/clients/contracts';
import { Button } from '@norde/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { Label } from '@norde/ui/components/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { toast } from '@norde/ui/components/sonner';
import { Loader2Icon, UsersIcon } from 'lucide-react';
import { useId, useState, useTransition } from 'react';

import { UNEXPECTED_ERROR_MESSAGE } from '../../../lib/errors';
import { loadUserOptions } from '../../identity/actions';
import { EntityPicker } from '../../identity/components/entity-picker';
import { FormAlert } from '../../shared/components/form-alert';
import { bulkAssignInquiriesAction } from '../actions';

/** Sin elegir tipo: cada consulta con el que se propone por su propiedad. */
const SUGGESTED = 'suggested';

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many.replace('#', count.toLocaleString('es-AR'));
}

/** "3 consultas asignadas (1 con contacto nuevo)". */
function doneMessage(output: BulkAssignInquiriesOutput): string {
  const assigned = plural(output.assigned, '1 consulta asignada', '# consultas asignadas');
  if (output.clientsCreated === 0) return assigned;
  return `${assigned} (${plural(output.clientsCreated, '1 con contacto nuevo', '# con contacto nuevo')})`;
}

/** Las que no se pudieron, agrupadas por motivo: "2 ya estaban asignadas". */
function skippedMessage(output: BulkAssignInquiriesOutput): string | undefined {
  if (output.skipped.length === 0) return undefined;
  const byReason = new Map<string, number>();
  for (const { reason } of output.skipped) {
    const label = BULK_ASSIGN_SKIP_REASON_LABELS[reason];
    byReason.set(label, (byReason.get(label) ?? 0) + 1);
  }
  const parts = [...byReason].map(([label, count]) => `${label.toLowerCase()} (${String(count)})`);
  return `No se asignaron ${plural(output.skipped.length, '1', '#')}: ${parts.join(', ')}.`;
}

/**
 * Asignar juntas las consultas marcadas: cada una va al contacto que comparte su teléfono o su
 * email (el que propone "Asignar" de a una) o, si no hay, a uno nuevo. El agente y el tipo elegidos
 * valen para todas.
 */
export function BulkAssignInquiriesDialog({
  inquiryIds,
  pickAgents,
  onOpenChange,
  onAssigned,
}: {
  readonly inquiryIds: readonly string[];
  /** Elegir el agente (`users:read`); sin el permiso queda el que corresponde a cada una. */
  readonly pickAgents: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Se asignaron (algunas o todas): se desmarcan. */
  readonly onAssigned: () => void;
}) {
  const id = useId();
  const [agentId, setAgentId] = useState<string | undefined>();
  const [type, setType] = useState<OpportunityTypeValue | typeof SUGGESTED>(SUGGESTED);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  const count = inquiryIds.length;

  function submit() {
    startTransition(async () => {
      try {
        const result = await bulkAssignInquiriesAction({
          inquiryIds: [...inquiryIds],
          ...(agentId === undefined ? {} : { agentId }),
          ...(type === SUGGESTED ? {} : { type }),
        });
        if (!result.ok) {
          setError(result.message);
          return;
        }
        const skipped = skippedMessage(result.value);
        if (result.value.assigned > 0) {
          toast.success(
            doneMessage(result.value),
            skipped === undefined ? {} : { description: skipped },
          );
        } else if (skipped !== undefined) {
          toast.warning(skipped);
        }
        onAssigned();
        onOpenChange(false);
      } catch {
        setError(UNEXPECTED_ERROR_MESSAGE);
      }
    });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle icon={UsersIcon}>
            {plural(count, 'Asignar 1 consulta', 'Asignar # consultas')}
          </DialogTitle>
          <DialogDescription>
            Cada una va al contacto que tiene su mismo teléfono o email y, si no hay ninguno, se
            crea uno nuevo con sus datos. Se abre una oportunidad o se suma a la que ya tiene por la
            misma propiedad.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {pickAgents && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-agent`} className="text-xs">
                Agente a cargo
              </Label>
              <EntityPicker
                id={`${id}-agent`}
                value={agentId}
                initial={undefined}
                onChange={setAgentId}
                loadPage={loadUserOptions}
                placeholder="El de cada contacto (o vos, si es nuevo)"
                searchPlaceholder="Buscar usuario"
                clearLabel="Dejar el que corresponde"
              />
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-type`} className="text-xs">
              Busca
            </Label>
            <Select
              value={type}
              onValueChange={(value) => {
                if (value === SUGGESTED) {
                  setType(SUGGESTED);
                  return;
                }
                const next = OPPORTUNITY_TYPE_VALUES.find((t) => t === value);
                if (next !== undefined) setType(next);
              }}
            >
              <SelectTrigger id={`${id}-type`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SUGGESTED}>Lo que se propone para cada una</SelectItem>
                {OPPORTUNITY_TYPE_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {OPPORTUNITY_TYPE_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            Para elegir otro contacto que el que coincide, asignala de a una.
          </p>
          <FormAlert message={error} />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancelar
          </Button>
          <Button type="button" disabled={pending} onClick={submit}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            Asignar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
