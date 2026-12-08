'use client';

import {
  CURRENCIES,
  ReservePropertyInputSchema,
  type Operation,
  type ReservationRow,
  type ReservePropertyInput,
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@norde/ui/components/form';
import { toast } from '@norde/ui/components/sonner';
import { cn } from '@norde/ui/lib/utils';
import { BookmarkCheckIcon, Loader2Icon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

import { runAction } from '../../../../lib/action-result';
import { contractResolver } from '../../../../lib/form';
import { loadClientOptions } from '../../../clients/actions';
import { EntityPicker } from '../../../identity/components/entity-picker';
import { loadUserOptions } from '../../../identity/actions';
import { FormAlert } from '../../../shared/components/form-alert';
import {
  AmountField,
  SelectField,
  TextareaField,
  TextField,
} from '../../../shared/components/form-fields';
import { CURRENCY_LABELS, OPERATION_LABELS } from '../../labels';
import { reservePropertyAction, updateReservationAction } from '../../reservation-actions';
import { centsToAmount } from '../detail/sections-listing';
import { useIdempotencyKey } from '../../../shared/hooks/use-idempotency-key';

type Values = ReservePropertyInput;
type Valid = z.output<typeof ReservePropertyInputSchema>;

/** Lo que se reserva: la propiedad con sus operaciones, y el contacto si ya viene elegido. */
export interface ReservationSubject {
  readonly propertyId: string;
  /** "DEP0012": para los textos. */
  readonly code: string;
  readonly operations: readonly Operation[];
  /** Desde las destacadas de un contacto: el contacto y su oportunidad ya vienen dados. */
  readonly client?: { readonly id: string; readonly name: string } | undefined;
  readonly opportunityId?: string | undefined;
  /** Quien está reservando: queda de entrada como quien cerró la reserva. */
  readonly currentUser?: { readonly id: string; readonly name: string } | undefined;
}

/** Quien cerró la reserva: el agente guardado al editar; al reservar, quien reserva. */
function agentOption(
  reservation: ReservationRow | undefined,
  subject: ReservationSubject,
): { readonly value: string; readonly label: string } | undefined {
  if (reservation !== undefined) {
    return reservation.agent === undefined
      ? undefined
      : { value: reservation.agent.id, label: reservation.agent.name ?? 'Usuario inactivo' };
  }
  return subject.currentUser === undefined
    ? undefined
    : { value: subject.currentUser.id, label: subject.currentUser.name };
}

function defaults(subject: ReservationSubject, reservation: ReservationRow | undefined): Values {
  if (reservation !== undefined) {
    return {
      propertyId: subject.propertyId,
      clientId: reservation.client?.id ?? '',
      operation: reservation.operation,
      agentUserId: reservation.agent?.id,
      managerUserId: reservation.manager?.id,
      amount: centsToAmount(reservation.amount?.amountCents),
      currency: reservation.amount?.currency,
      commissionPct: reservation.commissionPct?.toString().replace('.', ',') ?? '',
      commissionAmount: centsToAmount(reservation.commission?.amountCents),
      commissionCurrency: reservation.commission?.currency,
      estimatedSigningDate: reservation.estimatedSigningDate ?? '',
      notes: reservation.notes ?? '',
    };
  }
  return {
    propertyId: subject.propertyId,
    clientId: subject.client?.id ?? '',
    opportunityId: subject.opportunityId,
    operation: subject.operations[0] ?? 'sale',
    agentUserId: subject.currentUser?.id,
    amount: '',
    currency: 'USD',
    commissionPct: '',
    commissionAmount: '',
    commissionCurrency: undefined,
    estimatedSigningDate: '',
    notes: '',
  };
}

/**
 * Reservar una propiedad (desde su ficha o desde una destacada de un contacto) o editar su reserva
 * activa. Al reservar solo se pide el valor y quién la cerró (de entrada, quien reserva), más la
 * operación si la propiedad tiene más de una (#267); el contacto, la comisión, la fecha de firma y
 * las notas se cargan después al editar. Al editar, la operación no cambia, y el contacto tampoco
 * si la reserva viene de una oportunidad.
 */
export function ReservationDialog({
  subject,
  reservation,
  open,
  onOpenChange,
}: {
  readonly subject: ReservationSubject;
  /** La reserva activa a editar; sin ella, es una reserva nueva. */
  readonly reservation?: ReservationRow | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const editing = reservation !== undefined;
  const [error, setError] = useState<string | undefined>();
  const idempotency = useIdempotencyKey();
  const form = useForm<Values, unknown, Valid>({
    resolver: contractResolver(ReservePropertyInputSchema),
    defaultValues: defaults(subject, reservation),
  });
  const { control } = form;
  const pending = form.formState.isSubmitting;
  // El contacto no se elige si viene de una destacada (al reservar) o la reserva tiene oportunidad.
  const fixedClient = editing
    ? reservation.opportunityId === undefined
      ? undefined
      : (reservation.client ?? { id: '', name: undefined })
    : subject.client;
  const currentClient =
    reservation?.client === undefined
      ? undefined
      : {
          value: reservation.client.id,
          label: reservation.client.name ?? 'Contacto en la papelera',
        };

  function close() {
    form.reset(defaults(subject, reservation));
    setError(undefined);
    onOpenChange(false);
  }

  async function submit(values: Valid) {
    setError(undefined);
    const message = await runAction(() =>
      editing
        ? updateReservationAction({
            reservationId: reservation.id,
            clientId: values.clientId,
            agentUserId: values.agentUserId,
            managerUserId: values.managerUserId,
            amount: values.amount,
            currency: values.currency,
            commissionPct: values.commissionPct,
            commissionAmount: values.commissionAmount,
            commissionCurrency: values.commissionCurrency,
            estimatedSigningDate: values.estimatedSigningDate,
            notes: values.notes,
          })
        : reservePropertyAction({ ...values, idempotencyKey: idempotency.key }),
    );
    if (message !== undefined) {
      setError(message);
      return;
    }
    if (!editing) idempotency.renew();
    toast.success(editing ? 'Reserva actualizada' : `${subject.code} quedó reservada`);
    close();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        className={cn('max-h-[90vh] overflow-y-auto', editing ? 'sm:max-w-2xl' : 'sm:max-w-lg')}
      >
        <DialogHeader>
          <DialogTitle icon={BookmarkCheckIcon}>
            {editing ? 'Editar la reserva' : `Reservar ${subject.code}`}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? 'La operación no cambia: si cambia, la reserva se da por caída y se reserva de nuevo.'
              : 'La propiedad pasa a reservada: sigue en la web con la portada "Reservado" y se pausa en los portales hasta que la reserva se caiga. El contacto, la comisión y la fecha de firma se cargan después desde la reserva.'}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => void form.handleSubmit(submit)(event)}
          >
            <FormAlert message={error} />
            <div className="grid gap-4 sm:grid-cols-2">
              {fixedClient === undefined ? (
                editing && (
                  <FormField
                    control={control}
                    name="clientId"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormLabel>
                          {currentClient === undefined ? 'Contacto (opcional)' : 'Contacto'}
                        </FormLabel>
                        <FormControl>
                          <EntityPicker
                            value={field.value === '' ? undefined : field.value}
                            initial={currentClient}
                            onChange={(id) => {
                              field.onChange(id ?? '');
                            }}
                            loadPage={loadClientOptions}
                            placeholder="Buscalo por nombre, teléfono o email"
                            searchPlaceholder="Buscar contacto"
                            {...(currentClient === undefined
                              ? { clearLabel: 'Quitar contacto' }
                              : {})}
                          />
                        </FormControl>
                        {currentClient === undefined && (
                          <FormDescription>
                            Si todavía no sabés quién reservó, dejalo vacío y cargalo después desde
                            la reserva.
                          </FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )
              ) : (
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-sm font-medium">Contacto</span>
                  <span className="text-sm text-muted-foreground">
                    {fixedClient.name ?? 'Contacto sin datos'}
                  </span>
                </div>
              )}
              {editing ? (
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-medium">Operación</span>
                  <span className="text-sm text-muted-foreground">
                    {OPERATION_LABELS[reservation.operation]}
                  </span>
                </div>
              ) : (
                subject.operations.length > 1 && (
                  <SelectField
                    control={control}
                    name="operation"
                    label="Operación"
                    options={subject.operations}
                    labels={OPERATION_LABELS}
                  />
                )
              )}
              {editing && (
                <TextField
                  control={control}
                  name="estimatedSigningDate"
                  label="Fecha estimada de firma"
                  type="date"
                />
              )}
              <FormField
                control={control}
                name="agentUserId"
                render={({ field }) => (
                  <FormItem
                    className={cn(!editing && subject.operations.length <= 1 && 'sm:col-span-2')}
                  >
                    <FormLabel>{editing ? 'Agente' : 'Cerrada por'}</FormLabel>
                    <FormControl>
                      <EntityPicker
                        value={field.value}
                        initial={agentOption(reservation, subject)}
                        onChange={field.onChange}
                        loadPage={loadUserOptions}
                        placeholder={editing ? 'Sin agente' : 'Vos'}
                        searchPlaceholder="Buscar usuario"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {editing && (
                <FormField
                  control={control}
                  name="managerUserId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Gerente (opcional)</FormLabel>
                      <FormControl>
                        <EntityPicker
                          value={field.value}
                          initial={
                            reservation.manager === undefined
                              ? undefined
                              : {
                                  value: reservation.manager.id,
                                  label: reservation.manager.name ?? 'Usuario inactivo',
                                }
                          }
                          onChange={field.onChange}
                          loadPage={loadUserOptions}
                          placeholder="Sin gerente"
                          searchPlaceholder="Buscar usuario"
                          clearLabel="Quitar gerente"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              <AmountField
                control={control}
                name="amount"
                label={editing ? 'Valor (opcional)' : 'Precio'}
              />
              <SelectField
                control={control}
                name="currency"
                label={editing ? 'Moneda del valor' : 'Moneda'}
                options={CURRENCIES}
                labels={CURRENCY_LABELS}
                empty="—"
              />
              {editing && (
                <>
                  <TextField
                    control={control}
                    name="commissionPct"
                    label="Comisión en % (opcional)"
                    inputMode="decimal"
                  />
                  <div className="hidden sm:block" />
                  <TextField
                    control={control}
                    name="commissionAmount"
                    label="Comisión en monto (opcional)"
                    inputMode="decimal"
                    description="Puede ir junto con el porcentaje."
                  />
                  <SelectField
                    control={control}
                    name="commissionCurrency"
                    label="Moneda de la comisión"
                    options={CURRENCIES}
                    labels={CURRENCY_LABELS}
                    empty="—"
                  />
                  <div className="sm:col-span-2">
                    <TextareaField control={control} name="notes" label="Notas" rows={3} />
                  </div>
                </>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
                {editing ? 'Guardar' : 'Reservar'}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
