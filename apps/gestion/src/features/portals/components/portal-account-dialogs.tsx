'use client';

import type { PortalAccountView } from '@norde/core/portals/contracts';
import { Button } from '@norde/ui/components/button';
import { Checkbox } from '@norde/ui/components/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@norde/ui/components/dialog';
import { Input } from '@norde/ui/components/input';
import { Label } from '@norde/ui/components/label';
import { toast } from '@norde/ui/components/sonner';
import { Loader2Icon, PlugIcon, UnplugIcon } from 'lucide-react';
import { useId, useState, useTransition } from 'react';

import { runAction } from '../../../lib/action-result';
import { FormAlert } from '../../shared/components/form-alert';
import { connectPortalAccountWithCodeAction, disconnectPortalAccountAction } from '../actions';
import { PORTAL_LABELS } from '../messages';

/**
 * Pide el código de la cuenta en el portal (en Zonaprop, el código de inmobiliaria). Con la cuenta
 * conectada es para cambiarlo: viene con el código actual.
 */
export function AccountCodeDialog({
  account,
  onClose,
}: {
  readonly account: PortalAccountView;
  readonly onClose: () => void;
}) {
  const changing = account.isConnected;
  const [code, setCode] = useState(account.externalAccountId ?? '');
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();
  const label = PORTAL_LABELS[account.portal];
  const inputId = `${account.portal}-account-code`;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={PlugIcon}>
            {changing ? `Cambiar el código de ${label}` : `Conectar ${label}`}
          </DialogTitle>
          <DialogDescription>
            {changing
              ? `Ingresá el nuevo código de inmobiliaria de Norde en ${label}. Lo verificamos con ${label} antes de cambiarlo.`
              : `Ingresá el código de inmobiliaria de Norde en ${label}. Lo verificamos con ${label}: la inmobiliaria tiene que estar asociada a Norde como integrador.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError(undefined);
            startTransition(async () => {
              const message = await runAction(() =>
                connectPortalAccountWithCodeAction({ portal: account.portal, accountCode: code }),
              );
              if (message !== undefined) {
                setError(message);
                return;
              }
              toast.success(changing ? 'Código actualizado' : 'Cuenta conectada');
              onClose();
            });
          }}
        >
          <FormAlert message={error} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>Código de inmobiliaria</Label>
            <Input
              id={inputId}
              autoFocus
              autoComplete="off"
              maxLength={64}
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending || code.trim() === ''}>
              {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
              {changing ? 'Guardar' : 'Conectar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Los avisos vivos de la cuenta en el portal (publicados, pausados o con error). */
function liveListings(account: PortalAccountView): number {
  return Object.values(account.linked).reduce(
    (total, counts) => total + counts.published + counts.paused + counts.error,
    0,
  );
}

export function DisconnectDialog({
  account,
  open,
  onOpenChange,
}: {
  readonly account: PortalAccountView;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  const [closeListings, setCloseListings] = useState(false);
  const closeId = useId();
  const label = PORTAL_LABELS[account.portal];
  // Solo MercadoLibre ofrece cerrar los avisos al desconectar.
  const live = account.connection === 'oauth' ? liveListings(account) : 0;
  const closing = live > 0 && closeListings;

  function close(next: boolean) {
    if (!next) {
      setError(undefined);
      setCloseListings(false);
    }
    onOpenChange(next);
  }

  function confirm() {
    startTransition(async () => {
      const message = await runAction(() =>
        disconnectPortalAccountAction({ portal: account.portal, closeListings: closing }),
      );
      if (message !== undefined) {
        setError(message);
        return;
      }
      if (closing) {
        toast.success('Cerrando los avisos', {
          description: `Cuando ${label} confirme el cierre de todos, la cuenta se desconecta.`,
        });
      } else {
        toast.success('Cuenta desconectada');
      }
      close(false);
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={UnplugIcon}>Desconectar {label}</DialogTitle>
          <DialogDescription>
            {account.connection === 'account_code' ? (
              <>
                Norde deja de usar la inmobiliaria {account.accountName} en {label}. Los avisos que
                ya están publicados no se tocan. Para volver a publicar, hay que conectarla de
                nuevo.
              </>
            ) : (
              <>
                Norde deja de tener acceso a la cuenta {account.accountName} y se borran sus
                credenciales. Para volver a publicar, hay que conectarla de nuevo.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        {live > 0 && (
          <div className="flex flex-col gap-3 rounded-md border p-3">
            <p className="text-sm">
              {live === 1
                ? `Hay 1 aviso publicado en ${label} con esta cuenta.`
                : `Hay ${String(live)} avisos publicados en ${label} con esta cuenta.`}{' '}
              ¿Querés cerrarlos en {label}?
            </p>
            <div className="flex items-start gap-2">
              <Checkbox
                id={closeId}
                checked={closeListings}
                disabled={pending}
                onCheckedChange={(checked) => {
                  setCloseListings(checked === true);
                }}
              />
              <div className="flex flex-col gap-1">
                <Label htmlFor={closeId} className="font-normal">
                  {live === 1 ? 'Cerrar el aviso' : `Cerrar los ${String(live)} avisos`} en {label}
                </Label>
                <p className="text-muted-foreground text-xs">
                  {closeListings
                    ? `Se dan de baja en ${label} y no se pueden reactivar: para volver a publicarlos hay que hacer un aviso nuevo. Las propiedades no cambian en Norde. La cuenta se desconecta cuando ${label} confirma el cierre de todos.`
                    : `Si no los cerrás, quedan publicados en ${label} y Norde deja de actualizarlos.`}
                </p>
              </div>
            </div>
          </div>
        )}
        <FormAlert message={error} />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              close(false);
            }}
          >
            Cancelar
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={confirm}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            {closing ? 'Cerrar avisos y desconectar' : 'Desconectar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
