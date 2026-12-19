'use client';

import { TwoFactorCodeInputSchema, type TwoFactorCodeInput } from '@norde/core/identity/contracts';
import { Button } from '@norde/ui/components/button';
import { Checkbox } from '@norde/ui/components/checkbox';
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
import { Label } from '@norde/ui/components/label';
import { Loader2Icon, MailIcon, ShieldCheckIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import { authClient } from '../../../lib/auth-client';
import { contractResolver } from '../../../lib/form';
import { FormAlert } from '../../shared/components/form-alert';
import { twoFactorSignInError, type SecondStepMethod } from '../two-factor';

export interface TwoFactorChallengeProps {
  /** Con qué verifica: la app (y sus códigos de respaldo) o un código por email. */
  readonly method: SecondStepMethod;
  /** El código fue correcto: ya hay sesión. */
  readonly onSignedIn: () => void;
  /** Volver a la contraseña (el desafío venció o el usuario quiere empezar de nuevo). */
  readonly onRestart: (message?: string) => void;
}

type Method = 'totp' | 'backup-code' | 'email';

/** Segundos antes de poder pedir otro código por email. */
const RESEND_AFTER_S = 30;

/**
 * Segundo paso del login: el código de la app autenticadora (o uno de respaldo) o el que le
 * mandamos por email (ADR 0063).
 */
export function TwoFactorChallenge({
  method: secondStep,
  onSignedIn,
  onRestart,
}: TwoFactorChallengeProps) {
  const trustId = useId();
  const [method, setMethod] = useState<Method>(secondStep === 'email' ? 'email' : 'totp');
  const [sending, setSending] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const sentOnce = useRef(false);
  const [trustDevice, setTrustDevice] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const form = useForm<TwoFactorCodeInput>({
    resolver: contractResolver(TwoFactorCodeInputSchema),
    defaultValues: { code: '' },
  });

  async function sendCode() {
    setSending(true);
    setError(undefined);
    const { error: failure } = await authClient.twoFactor.sendOtp();
    setSending(false);
    if (failure) {
      const { message, restart } = twoFactorSignInError(
        { status: failure.status, code: failure.code },
        'email',
      );
      if (restart) onRestart(message);
      else setError(message);
      return;
    }
    setResendIn(RESEND_AFTER_S);
  }

  // Con el email, el primer código sale solo al llegar a este paso.
  useEffect(() => {
    if (method !== 'email' || sentOnce.current) return;
    sentOnce.current = true;
    void sendCode();
    // `sendCode` solo cambia de identidad entre renders: se manda una vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => {
      setResendIn((left) => left - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [resendIn]);

  async function submit(values: TwoFactorCodeInput) {
    setError(undefined);
    const code = values.code.trim();
    const { error: failure } =
      method === 'totp'
        ? await authClient.twoFactor.verifyTotp({ code, trustDevice })
        : method === 'email'
          ? await authClient.twoFactor.verifyOtp({ code, trustDevice })
          : await authClient.twoFactor.verifyBackupCode({ code, trustDevice });
    if (!failure) {
      onSignedIn();
      return;
    }
    const { message, restart } = twoFactorSignInError(
      { status: failure.status, code: failure.code },
      method === 'email' ? 'email' : 'app',
    );
    if (restart) {
      onRestart(message);
      return;
    }
    setError(message);
    form.resetField('code');
    form.setFocus('code');
  }

  function switchMethod() {
    setMethod(method === 'totp' ? 'backup-code' : 'totp');
    setError(undefined);
    form.reset({ code: '' });
  }

  const pending = form.formState.isSubmitting;

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {method === 'email' ? (
            <MailIcon className="h-5 w-5 text-muted-foreground" aria-hidden />
          ) : (
            <ShieldCheckIcon className="h-5 w-5 text-muted-foreground" aria-hidden />
          )}
          <h1 className="font-body text-base font-semibold">Verificación en dos pasos</h1>
        </div>
        <p className="text-sm leading-normal text-muted-foreground">
          {method === 'totp'
            ? 'Abrí la app autenticadora de tu celular e ingresá el código de 6 dígitos.'
            : method === 'email'
              ? 'Te mandamos un código de 6 dígitos a tu email. Vence en unos minutos y sirve una sola vez.'
              : 'Ingresá uno de los códigos de respaldo que guardaste. Cada uno sirve una sola vez.'}
        </p>
      </header>

      <FormAlert message={error} />

      <Form {...form}>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => void form.handleSubmit(submit)(event)}
        >
          <FormField
            control={form.control}
            name="code"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{method === 'backup-code' ? 'Código de respaldo' : 'Código'}</FormLabel>
                <FormControl>
                  <Input
                    {...(method !== 'backup-code'
                      ? { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 6 }
                      : { autoComplete: 'off', maxLength: 32 })}
                    autoFocus
                    className="font-mono tracking-widest"
                    {...field}
                  />
                </FormControl>
                {method === 'backup-code' && (
                  <FormDescription>Con el guion, por ejemplo abcde-12345.</FormDescription>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={trustId}
              checked={trustDevice}
              onCheckedChange={(checked) => {
                setTrustDevice(checked === true);
              }}
            />
            <Label htmlFor={trustId} className="font-normal">
              No pedir el código en este dispositivo por 30 días
            </Label>
          </div>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            Verificar
          </Button>
        </form>
      </Form>

      <div className="flex flex-col gap-1">
        {method === 'email' ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={sending || resendIn > 0}
            onClick={() => void sendCode()}
          >
            {sending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            {resendIn > 0 ? `Pedir otro código (en ${resendIn} s)` : 'Pedir otro código'}
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={switchMethod}>
            {method === 'totp'
              ? 'No tengo el celular: usar un código de respaldo'
              : 'Usar la app autenticadora'}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            onRestart();
          }}
        >
          Volver
        </Button>
      </div>

      <p className="text-xs leading-normal text-muted-foreground">
        {method === 'email'
          ? '¿No te llega el email? Revisá el correo no deseado o pedile a un administrador que te quite la verificación en dos pasos.'
          : '¿Perdiste el celular y los códigos? Pedile a un administrador que te quite la verificación en dos pasos.'}
      </p>
    </section>
  );
}
