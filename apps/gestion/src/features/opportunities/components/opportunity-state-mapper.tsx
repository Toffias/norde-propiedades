'use client';

import {
  CIRCUIT_STATUS_VALUES,
  MAX_TOKKO_STATE_COUNT,
  OPPORTUNITY_STATUS_LABELS,
  type OpportunityStageRow,
  type OpportunityStatusValue,
  type TokkoStateRow,
} from '@norde/core/clients/contracts';
import { Badge } from '@norde/ui/components/badge';
import { Button } from '@norde/ui/components/button';
import { Input } from '@norde/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { toast } from '@norde/ui/components/sonner';
import { ArrowRightIcon, Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState, useTransition } from 'react';

import { runAction } from '../../../lib/action-result';
import { ConfirmActionDialog } from '../../shared/components/confirm-action-dialog';
import { FormAlert } from '../../shared/components/form-alert';
import { retireOpportunityStageAction, updateTokkoStatesAction } from '../actions';

import { ColorDot } from './catalog-pieces';

/** En el selector de Tokko, "llega cerrada con su motivo". */
const CLOSED_VALUE = 'closed';

/** A dónde van por defecto las de cada estado en desuso (lo decidió Norde, #272). */
const DEFAULT_TARGETS: Partial<Record<OpportunityStatusValue, OpportunityStatusValue>> = {
  negotiating: 'contacted',
  referred_to_partner: 'interested',
  won: 'interested',
};

const OPEN_CIRCUIT: readonly OpportunityStatusValue[] = CIRCUIT_STATUS_VALUES.filter(
  (category) => category !== 'lost',
);

/** Los estados a los que se puede mapear: activos, abiertos y del circuito. */
function targetsOf(stages: readonly OpportunityStageRow[]): readonly OpportunityStageRow[] {
  return stages.filter((stage) => stage.isActive && OPEN_CIRCUIT.includes(stage.category));
}

function StageOption({ stage }: { readonly stage: OpportunityStageRow }) {
  return (
    <span className="flex items-center gap-2">
      <ColorDot color={stage.color} />
      {stage.name}
    </span>
  );
}

/** Un estado que Norde no usa: a qué estado pasan sus oportunidades, y el botón para retirarlo. */
function LegacyStageRow({
  stage,
  targets,
  disabled,
}: {
  readonly stage: OpportunityStageRow;
  readonly targets: readonly OpportunityStageRow[];
  readonly disabled: boolean;
}) {
  const fallback = DEFAULT_TARGETS[stage.category];
  const [targetId, setTargetId] = useState(
    targets.find((target) => target.category === fallback)?.id ?? targets[0]?.id,
  );
  const [confirming, setConfirming] = useState(false);
  const target = targets.find((candidate) => candidate.id === targetId);

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center">
      <span className="flex min-w-0 items-center gap-2">
        <ColorDot color={stage.color} />
        <span className="truncate font-medium">{stage.name}</span>
        <Badge variant="secondary">{OPPORTUNITY_STATUS_LABELS[stage.category]}</Badge>
      </span>
      <ArrowRightIcon className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
      <Select value={targetId ?? ''} onValueChange={setTargetId} disabled={disabled}>
        <SelectTrigger className="w-full sm:w-56" aria-label={`Pasar "${stage.name}" a`}>
          <SelectValue placeholder="Elegí un estado" />
        </SelectTrigger>
        <SelectContent>
          {targets.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              <StageOption stage={option} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!disabled && (
        <Button
          type="button"
          variant="outline"
          className="sm:ml-auto"
          disabled={target === undefined}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Pasar y retirar
        </Button>
      )}
      <ConfirmActionDialog
        copy={
          confirming && target
            ? {
                title: `¿Retirar "${stage.name}"?`,
                description: `Sus oportunidades, también las cerradas, pasan a "${target.name}" en segundo plano (seguí el avance en la campana, en Procesos). El estado deja de ofrecerse; lo podés volver a activar desde Estados.`,
                confirm: 'Pasar y retirar',
                done: 'Estado retirado',
              }
            : undefined
        }
        run={async () => {
          if (!target) return { ok: true };
          // `ConfirmActionDialog` corre esto con `runAction`: una excepción muestra el mensaje genérico.
          const response = await retireOpportunityStageAction({
            stageId: stage.id,
            replacementId: target.id,
          });
          if (!response.ok) return response;
          if (response.value.moving > 0) {
            toast.info(
              `${response.value.moving.toLocaleString('es-AR')} oportunidades pasan a "${target.name}".`,
            );
          }
          return { ok: true };
        }}
        onOpenChange={(next) => {
          if (!next) setConfirming(false);
        }}
      />
    </li>
  );
}

/** El mapeador de Tokko: cada estado como lo exporta Tokko, y a qué estado de Norde va. */
function TokkoStatesForm({
  states,
  targets,
  disabled,
}: {
  readonly states: readonly TokkoStateRow[];
  readonly targets: readonly OpportunityStageRow[];
  readonly disabled: boolean;
}) {
  const [rows, setRows] = useState(() =>
    states.map((state, index) => ({ key: index, name: state.name, stageId: state.stageId })),
  );
  const [nextKey, setNextKey] = useState(states.length);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  function change(key: number, patch: Partial<{ name: string; stageId: string | null }>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function save() {
    setError(undefined);
    startTransition(async () => {
      const message = await runAction(() =>
        updateTokkoStatesAction({
          states: rows.map((row) => ({ name: row.name, stageId: row.stageId ?? undefined })),
        }),
      );
      if (message === undefined) toast.success('Estados de Tokko guardados');
      else setError(message);
    });
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <FormAlert message={error} />
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Sin estados: las oportunidades de Tokko no se importan.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              aria-label="Estado en Tokko"
              placeholder="Estado en Tokko"
              className="sm:w-56"
              maxLength={60}
              value={row.name}
              readOnly={disabled}
              onChange={(event) => {
                change(row.key, { name: event.target.value });
              }}
            />
            <ArrowRightIcon className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
            <Select
              value={row.stageId ?? CLOSED_VALUE}
              onValueChange={(value) => {
                change(row.key, { stageId: value === CLOSED_VALUE ? null : value });
              }}
              disabled={disabled}
            >
              <SelectTrigger
                className="w-full sm:w-72"
                aria-label={`Estado de Norde para "${row.name}"`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {targets.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    <StageOption stage={option} />
                  </SelectItem>
                ))}
                <SelectItem value={CLOSED_VALUE}>Cerrada (según el motivo de Tokko)</SelectItem>
              </SelectContent>
            </Select>
            {!disabled && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="self-end sm:self-auto"
                aria-label={`Quitar "${row.name}"`}
                onClick={() => {
                  setRows((current) => current.filter((candidate) => candidate.key !== row.key));
                }}
              >
                <Trash2Icon className="h-4 w-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={rows.length >= MAX_TOKKO_STATE_COUNT}
            onClick={() => {
              setRows((current) => [
                ...current,
                { key: nextKey, name: '', stageId: targets[0]?.id ?? null },
              ]);
              setNextKey((key) => key + 1);
            }}
          >
            <PlusIcon className="h-4 w-4" />
            Agregar estado de Tokko
          </Button>
          <Button type="submit" className="sm:ml-auto" disabled={pending}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            Guardar
          </Button>
        </div>
      )}
    </form>
  );
}

/**
 * El mapeador de estados (#272). Norde usa solo el circuito Pendiente contactar → Contactado →
 * Interesado → Visita agendada (o No interesado): los demás estados se retiran pasando sus
 * oportunidades a uno del circuito, y los estados que trae Tokko se traducen a uno de Norde.
 */
export function OpportunityStateMapper({
  stages,
  tokkoStates,
  disabled,
}: {
  readonly stages: readonly OpportunityStageRow[];
  readonly tokkoStates: readonly TokkoStateRow[];
  readonly disabled: boolean;
}) {
  const targets = targetsOf(stages);
  const legacy = stages.filter(
    (stage) => !CIRCUIT_STATUS_VALUES.includes(stage.category) && stage.isActive,
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Estados en desuso</h3>
          <p className="text-sm text-muted-foreground">
            Los estados fuera del circuito. Al retirarlos, sus oportunidades pasan al estado que
            elijas.
          </p>
        </div>
        {legacy.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todos los estados activos son del circuito.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {legacy.map((stage) => (
              <LegacyStageRow key={stage.id} stage={stage} targets={targets} disabled={disabled} />
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Estados de Tokko</h3>
          <p className="text-sm text-muted-foreground">
            Cómo se importa cada estado de la exportación de contactos de Tokko. Una fila con un
            estado que no está acá no se importa.
          </p>
        </div>
        <TokkoStatesForm
          key={JSON.stringify(tokkoStates)}
          states={tokkoStates}
          targets={targets}
          disabled={disabled}
        />
      </section>
    </div>
  );
}
