'use client';

import {
  ResetUserPasswordInputSchema,
  type ResetUserPasswordInput,
  type UserListItem,
} from '@norde/core/identity/contracts';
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
import { Input } from '@norde/ui/components/input';
import { toast } from '@norde/ui/components/sonner';
import {
  ArrowRightLeftIcon,
  KeyRoundIcon,
  Loader2Icon,
  ShieldOffIcon,
  UserCheckIcon,
  UserXIcon,
  WandSparklesIcon,
} from 'lucide-react';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';

import { runAction } from '../../../lib/action-result';
import { contractResolver } from '../../../lib/form';
import {
  loadUserOptions,
  reassignPortfolioAction,
  reactivateUserAction,
  resetUserPasswordAction,
  resetUserTwoFactorAction,
  suspendUserAction,
} from '../actions';
import { generateTemporaryPassword } from '../temporary-password';
import { FormAlert } from '../../shared/components/form-alert';
import { EntityPicker } from './entity-picker';

/**
 * Reasignar la cartera (#248): los contactos y las oportunidades abiertas de los que es agente, y
 * las propiedades y emprendimientos que captó, pasan a otro usuario activo. Corre como job.
 */
export function ReassignPortfolioDialog({
  user,
  onOpenChange,
}: {
  readonly user: UserListItem | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  const [toUserId, setToUserId] = useState<string | undefined>();
  const name = user?.name ?? '';

  function close(next: boolean) {
    if (!next) {
      setError(undefined);
      setToUserId(undefined);
    }
    onOpenChange(next);
  }

  function confirm() {
    if (!user) return;
    if (toUserId === undefined) {
      setError('Elegí el usuario que recibe la cartera.');
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const message = await runAction(() =>
        reassignPortfolioAction({ fromUserId: user.id, toUserId }),
      );
      if (message !== undefined) {
        setError(message);
        return;
      }
      toast.success('Reasignando la cartera', {
        description: 'Tarda unos minutos: el avance se ve en la campana de arriba.',
      });
      close(false);
    });
  }

  return (
    <Dialog open={user !== undefined} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={ArrowRightLeftIcon}>Reasignar cartera</DialogTitle>
          <DialogDescription>
            {`Los contactos y las oportunidades abiertas a cargo de ${name}, y las propiedades y los emprendimientos que captó, pasan al usuario que elijas y a su sucursal. Lo que está en la papelera y las oportunidades cerradas no se tocan.`}
          </DialogDescription>
        </DialogHeader>
        <FormAlert message={error} />
        <div className="flex flex-col gap-2">
          <label htmlFor="portfolio-target" className="text-sm font-medium">
            Pasarla a
          </label>
          <EntityPicker
            key={user?.id}
            id="portfolio-target"
            value={toUserId}
            initial={undefined}
            onChange={setToUserId}
            loadPage={loadUserOptions}
            placeholder="Elegí un usuario"
            searchPlaceholder="Buscar usuario"
          />
        </div>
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
          <Button type="button" disabled={pending} onClick={confirm}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            Reasignar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Suspender o reactivar: una confirmación, porque suspender cierra sus sesiones al instante. */
export function UserStatusDialog({
  user,
  onOpenChange,
}: {
  readonly user: UserListItem | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  const suspending = user?.status === 'active';
  const name = user?.name ?? '';

  function close(next: boolean) {
    if (!next) setError(undefined);
    onOpenChange(next);
  }

  function confirm() {
    if (!user) return;
    startTransition(async () => {
      const input = { userId: user.id };
      const message = await runAction(() =>
        suspending ? suspendUserAction(input) : reactivateUserAction(input),
      );
      if (message !== undefined) {
        setError(message);
        return;
      }
      toast.success(suspending ? 'Usuario suspendido' : 'Usuario reactivado');
      close(false);
    });
  }

  return (
    <Dialog open={user !== undefined} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={suspending ? UserXIcon : UserCheckIcon}>
            {suspending ? 'Suspender usuario' : 'Reactivar usuario'}
          </DialogTitle>
          <DialogDescription>
            {suspending
              ? `${name} deja de tener acceso al panel y se cierran sus sesiones abiertas. Sus datos y su historial no se tocan.`
              : `${name} vuelve a poder entrar al panel con su contraseña.`}
          </DialogDescription>
        </DialogHeader>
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
          <Button
            type="button"
            variant={suspending ? 'destructive' : 'default'}
            disabled={pending}
            onClick={confirm}
          >
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            {suspending ? 'Suspender' : 'Reactivar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Quitar la verificación en dos pasos a quien perdió el celular y los códigos de respaldo (#113):
 * una confirmación, porque deja la cuenta protegida solo por la contraseña.
 */
export function ResetTwoFactorDialog({
  user,
  onOpenChange,
}: {
  readonly user: UserListItem | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  const name = user?.name ?? '';

  function close(next: boolean) {
    if (!next) setError(undefined);
    onOpenChange(next);
  }

  function confirm() {
    if (!user) return;
    startTransition(async () => {
      const message = await runAction(() => resetUserTwoFactorAction({ userId: user.id }));
      if (message !== undefined) {
        setError(message);
        return;
      }
      toast.success('Verificación en dos pasos quitada', {
        description: `${name} entra solo con la contraseña y la puede volver a activar desde Mi cuenta.`,
      });
      close(false);
    });
  }

  return (
    <Dialog open={user !== undefined} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle icon={ShieldOffIcon}>Quitar verificación en dos pasos</DialogTitle>
          <DialogDescription>
            {`Hacelo solo si ${name} perdió el celular y los códigos de respaldo, y confirmaste que el pedido es suyo. Va a entrar solo con la contraseña hasta que la vuelva a activar.`}
          </DialogDescription>
        </DialogHeader>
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
            Quitar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Blanqueo: el administrador pone una contraseña temporal y se la pasa al usuario. */
export function ResetPasswordDialog({
  user,
  onOpenChange,
}: {
  readonly user: UserListItem | undefined;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={user !== undefined} onOpenChange={onOpenChange}>
      <DialogContent>
        {user && (
          <ResetPasswordForm
            key={user.id}
            user={user}
            onDone={() => {
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordForm({
  user,
  onDone,
}: {
  readonly user: UserListItem;
  readonly onDone: () => void;
}) {
  const [error, setError] = useState<string | undefined>();
  const form = useForm<ResetUserPasswordInput>({
    resolver: contractResolver(ResetUserPasswordInputSchema),
    defaultValues: { userId: user.id, temporaryPassword: generateTemporaryPassword() },
  });

  async function submit(values: ResetUserPasswordInput) {
    setError(undefined);
    const message = await runAction(() => resetUserPasswordAction(values));
    if (message !== undefined) {
      setError(message);
      return;
    }
    toast.success('Contraseña blanqueada', {
      description: `Pasale la contraseña temporal a ${user.name}: la va a cambiar al entrar.`,
    });
    onDone();
  }

  const pending = form.formState.isSubmitting;

  return (
    <>
      <DialogHeader>
        <DialogTitle icon={KeyRoundIcon}>Blanquear contraseña</DialogTitle>
        <DialogDescription>
          {user.name} va a tener que entrar con esta contraseña y elegir una nueva. Se cierran sus
          sesiones abiertas.
        </DialogDescription>
      </DialogHeader>
      <Form {...form}>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => void form.handleSubmit(submit)(event)}
        >
          <FormAlert message={error} />
          <FormField
            control={form.control}
            name="temporaryPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Contraseña temporal</FormLabel>
                <div className="flex gap-2">
                  <FormControl>
                    <Input autoComplete="off" spellCheck={false} {...field} />
                  </FormControl>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      form.setValue('temporaryPassword', generateTemporaryPassword(), {
                        shouldValidate: true,
                      });
                    }}
                  >
                    <WandSparklesIcon className="h-4 w-4" />
                    Generar otra
                  </Button>
                </div>
                <FormDescription>Al menos 10 caracteres.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
              Blanquear
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </>
  );
}
