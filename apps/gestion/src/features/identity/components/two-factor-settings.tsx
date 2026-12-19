'use client';

import {
  ConfirmPasswordInputSchema,
  TwoFactorCodeInputSchema,
  type ConfirmPasswordInput,
  type TwoFactorCodeInput,
  type TwoFactorMethodValue,
} from '@norde/core/identity/contracts';
import { Badge } from '@norde/ui/components/badge';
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
import { PasswordInput } from '@norde/ui/components/password-input';
import { SectionCard } from '@norde/ui/components/section-card';
import { toast } from '@norde/ui/components/sonner';
import {
  CopyIcon,
  DownloadIcon,
  KeyRoundIcon,
  Loader2Icon,
  MailIcon,
  QrCodeIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldOffIcon,
  SmartphoneIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import { authClient } from '../../../lib/auth-client';
import { contractResolver } from '../../../lib/form';
import { FormAlert } from '../../shared/components/form-alert';
import { manualEntryKey, twoFactorSettingsError } from '../two-factor';

// "Mi cuenta" (y la pantalla obligatoria de los administradores, ADR 0063): activar la
// verificación en dos pasos con una app o con un código por email, cambiar de método, regenerar los
// códigos de respaldo y desactivarla. Todo cambio sobre una verificación activa pide primero el
// código vigente y después la contraseña; el servidor lo vuelve a exigir.

type Flow = 'enable-app' | 'enable-email' | 'change' | 'regenerate' | 'disable';

interface Failure {
  readonly status: number;
  readonly code?: string | undefined;
}

/** Devuelve el error de Better Auth, si hubo. */
type Attempt = () => Promise<Failure | undefined | null>;

/** Segundos antes de poder pedir otro código por email. */
const RESEND_AFTER_S = 30;

const DESCRIPTION: Readonly<Record<TwoFactorMethodValue, string>> = {
  app: 'Al ingresar, después de la contraseña te pedimos el código de la app autenticadora de tu celular. Si no lo tenés a mano, podés usar un código de respaldo.',
  email:
    'Al ingresar, después de la contraseña te mandamos un código a tu email. Vence en unos minutos y sirve una sola vez.',
};

export interface TwoFactorSettingsProps {
  /** Con qué la verifica, o `undefined` si no la tiene activa. */
  readonly method: TwoFactorMethodValue | undefined;
  /** Su rol la exige: no puede desactivarla, solo cambiar de método. */
  readonly required: boolean;
  /** Su email: a donde le llegan los códigos. */
  readonly email: string;
}

export function TwoFactorSettings({ method, required, email }: TwoFactorSettingsProps) {
  const router = useRouter();
  const [flow, setFlow] = useState<Flow | undefined>();

  function close() {
    setFlow(undefined);
    router.refresh();
  }

  return (
    <SectionCard
      title="Verificación en dos pasos"
      icon={ShieldCheckIcon}
      action={
        method ? (
          <Badge variant="success">
            {method === 'app' ? 'Activa con app' : 'Activa por email'}
          </Badge>
        ) : (
          <Badge variant="secondary">Desactivada</Badge>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {required && method === undefined && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-warning-300 bg-warning-50 px-3 py-2 text-sm text-foreground dark:border-warning-500/50 dark:bg-warning-500/10"
          >
            <ShieldAlertIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>Tu rol de administrador la exige: activala para seguir usando el panel.</span>
          </div>
        )}
        <p className="text-sm leading-normal text-muted-foreground">
          {method
            ? DESCRIPTION[method]
            : 'Sumá un segundo paso al ingresar: además de la contraseña, un código que genera una app autenticadora en tu celular (Google Authenticator, Microsoft Authenticator u otra) o que te mandamos por email. Si alguien consigue tu contraseña, igual no puede entrar.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {method ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setFlow('change');
                }}
              >
                Cambiar método
              </Button>
              {method === 'app' && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setFlow('regenerate');
                  }}
                >
                  Generar códigos de respaldo nuevos
                </Button>
              )}
              {!required && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setFlow('disable');
                  }}
                >
                  Desactivar
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                onClick={() => {
                  setFlow('enable-app');
                }}
              >
                <SmartphoneIcon className="h-4 w-4" />
                Usar una app autenticadora
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setFlow('enable-email');
                }}
              >
                <MailIcon className="h-4 w-4" />
                Recibir el código por email
              </Button>
            </>
          )}
        </div>
      </div>

      <Dialog
        open={flow !== undefined}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="sm:max-w-md">
          {flow === 'enable-app' && <EnableAppFlow onDone={close} />}
          {flow === 'enable-email' && <EnableEmailFlow email={email} onDone={close} />}
          {method && (flow === 'change' || flow === 'regenerate' || flow === 'disable') && (
            <ProtectedFlow kind={flow} method={method} email={email} onDone={close} />
          )}
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}

function EnableAppFlow({ onDone }: { readonly onDone: () => void }) {
  const [setup, setSetup] = useState<{ totpUri: string; backupCodes: readonly string[] }>();
  const [verified, setVerified] = useState(false);

  if (setup === undefined) {
    return (
      <>
        <DialogHeader>
          <DialogTitle icon={SmartphoneIcon}>Activar con una app autenticadora</DialogTitle>
          <DialogDescription>Confirmá tu contraseña para empezar.</DialogDescription>
        </DialogHeader>
        <PasswordStep
          submitLabel="Continuar"
          onCancel={onDone}
          onSubmit={async (password) => {
            const { data, error } = await authClient.twoFactor.enable({ password });
            if (error) return error;
            if (!('totpURI' in data)) return { status: 500 };
            setSetup({ totpUri: data.totpURI, backupCodes: data.backupCodes });
            return undefined;
          }}
        />
      </>
    );
  }

  if (!verified) {
    return (
      <>
        <DialogHeader>
          <DialogTitle icon={QrCodeIcon}>Escaneá el código con la app</DialogTitle>
          <DialogDescription>
            Abrí la app autenticadora, agregá una cuenta y escaneá este QR. Después ingresá el
            código de 6 dígitos que te muestra.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          {/* Fondo blanco fijo: las apps no leen bien un QR claro sobre oscuro. */}
          <div className="rounded-md bg-white p-3">
            <QRCodeSVG value={setup.totpUri} size={176} title="QR para la app autenticadora" />
          </div>
          <p className="text-center text-xs leading-normal text-muted-foreground">
            ¿No podés escanearlo? Cargá esta clave a mano:
            <br />
            <span className="font-mono text-sm text-foreground select-all">
              {manualEntryKey(setup.totpUri)}
            </span>
          </p>
        </div>
        <CodeStep
          label="Código de la app"
          submitLabel="Activar"
          onCancel={onDone}
          onSubmit={async (code) => {
            const { error } = await authClient.twoFactor.verifyTotp({ code });
            if (error) return error;
            setVerified(true);
            return undefined;
          }}
        />
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle icon={KeyRoundIcon}>Listo: guardá los códigos de respaldo</DialogTitle>
        <DialogDescription>
          La verificación en dos pasos quedó activa. Si perdés el celular, entrás con uno de estos
          códigos (cada uno sirve una vez). Guardalos en un lugar seguro: no los vas a volver a ver.
        </DialogDescription>
      </DialogHeader>
      <BackupCodes codes={setup.backupCodes} />
      <DialogFooter>
        <Button onClick={onDone}>Ya los guardé</Button>
      </DialogFooter>
    </>
  );
}

/** Activar con el código por email: se verifica uno, así sabemos que los emails te llegan. */
function EnableEmailFlow({
  email,
  onDone,
}: {
  readonly email: string;
  readonly onDone: () => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle icon={MailIcon}>Activar con un código por email</DialogTitle>
        <DialogDescription>
          Te mandamos un código a <span className="font-medium text-foreground">{email}</span>.
          Ingresalo para activar la verificación: así sabemos que los emails te llegan.
        </DialogDescription>
      </DialogHeader>
      <EmailCodeStep
        submitLabel="Activar"
        onCancel={onDone}
        onVerified={() => {
          toast.success('Activaste la verificación en dos pasos por email');
          onDone();
        }}
      />
    </>
  );
}

type ProtectedKind = 'change' | 'regenerate' | 'disable';

const PROTECTED_COPY: Readonly<
  Record<ProtectedKind, { title: string; password: string; submit: string }>
> = {
  change: {
    title: 'Cambiar el método de verificación',
    password:
      'Confirmá tu contraseña. Desactivamos el método actual y en el paso siguiente configurás el nuevo.',
    submit: 'Continuar',
  },
  regenerate: {
    title: 'Generar códigos de respaldo nuevos',
    password: 'Los códigos que tenías dejan de servir. Confirmá tu contraseña para seguir.',
    submit: 'Generar',
  },
  disable: {
    title: 'Desactivar la verificación en dos pasos',
    password:
      'Vas a ingresar solo con la contraseña y se cierran tus otras sesiones. Confirmá tu contraseña.',
    submit: 'Desactivar',
  },
};

/**
 * Un cambio sobre la verificación activa: primero el código vigente (de la app, de respaldo o por
 * email), después la contraseña.
 */
function ProtectedFlow({
  kind,
  method,
  email,
  onDone,
}: {
  readonly kind: ProtectedKind;
  readonly method: TwoFactorMethodValue;
  readonly email: string;
  readonly onDone: () => void;
}) {
  const [step, setStep] = useState<'code' | 'password' | 'choose' | 'codes'>('code');
  const [next, setNext] = useState<'enable-app' | 'enable-email' | undefined>();
  const [codes, setCodes] = useState<readonly string[]>([]);
  const copy = PROTECTED_COPY[kind];

  if (next === 'enable-app') return <EnableAppFlow onDone={onDone} />;
  if (next === 'enable-email') return <EnableEmailFlow email={email} onDone={onDone} />;

  if (step === 'code') {
    return (
      <>
        <DialogHeader>
          <DialogTitle icon={kind === 'disable' ? ShieldOffIcon : ShieldCheckIcon}>
            {copy.title}
          </DialogTitle>
          <DialogDescription>
            {method === 'app'
              ? 'Primero confirmá que sos vos con el código de la app autenticadora.'
              : 'Primero confirmá que sos vos: te mandamos un código a tu email.'}
          </DialogDescription>
        </DialogHeader>
        {method === 'app' ? (
          <CurrentAppCodeStep
            onCancel={onDone}
            onVerified={() => {
              setStep('password');
            }}
          />
        ) : (
          <EmailCodeStep
            submitLabel="Verificar"
            onCancel={onDone}
            onVerified={() => {
              setStep('password');
            }}
          />
        )}
      </>
    );
  }

  if (step === 'password') {
    return (
      <>
        <DialogHeader>
          <DialogTitle icon={kind === 'disable' ? ShieldOffIcon : KeyRoundIcon}>
            {copy.title}
          </DialogTitle>
          <DialogDescription>{copy.password}</DialogDescription>
        </DialogHeader>
        <PasswordStep
          submitLabel={copy.submit}
          destructive={kind === 'disable'}
          onCancel={onDone}
          onSubmit={async (password) => {
            if (kind === 'regenerate') {
              const { data, error } = await authClient.twoFactor.generateBackupCodes({ password });
              if (error) return error;
              setCodes(data.backupCodes);
              setStep('codes');
              return undefined;
            }
            const { error } = await authClient.twoFactor.disable({ password });
            if (error) return error;
            if (kind === 'disable') {
              toast.success('Desactivaste la verificación en dos pasos');
              onDone();
            } else {
              setStep('choose');
            }
            return undefined;
          }}
        />
      </>
    );
  }

  if (step === 'codes') {
    return (
      <>
        <DialogHeader>
          <DialogTitle icon={KeyRoundIcon}>Tus códigos de respaldo nuevos</DialogTitle>
          <DialogDescription>
            Cada uno sirve una vez. Guardalos en un lugar seguro: no los vas a volver a ver.
          </DialogDescription>
        </DialogHeader>
        <BackupCodes codes={codes} />
        <DialogFooter>
          <Button onClick={onDone}>Ya los guardé</Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle icon={ShieldCheckIcon}>Elegí el método nuevo</DialogTitle>
        <DialogDescription>
          Desactivamos el método anterior. Configurá el nuevo para volver a tener la verificación en
          dos pasos.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Button
          onClick={() => {
            setNext('enable-app');
          }}
        >
          <SmartphoneIcon className="h-4 w-4" />
          Usar una app autenticadora
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setNext('enable-email');
          }}
        >
          <MailIcon className="h-4 w-4" />
          Recibir el código por email
        </Button>
      </div>
    </>
  );
}

/** El código vigente de la app, o uno de respaldo si no tiene el celular. */
function CurrentAppCodeStep({
  onCancel,
  onVerified,
}: {
  readonly onCancel: () => void;
  readonly onVerified: () => void;
}) {
  const [backup, setBackup] = useState(false);

  return (
    <div className="flex flex-col gap-2">
      <CodeStep
        key={backup ? 'backup' : 'app'}
        label={backup ? 'Código de respaldo' : 'Código de la app'}
        backup={backup}
        submitLabel="Verificar"
        onCancel={onCancel}
        onSubmit={async (code) => {
          const { error } = backup
            ? await authClient.twoFactor.verifyBackupCode({ code })
            : await authClient.twoFactor.verifyTotp({ code });
          if (error) return error;
          onVerified();
          return undefined;
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          setBackup(!backup);
        }}
      >
        {backup ? 'Usar la app autenticadora' : 'No tengo el celular: usar un código de respaldo'}
      </Button>
    </div>
  );
}

/** Manda un código por email al abrirse (y otro cuando se pide) y lo verifica. */
function EmailCodeStep({
  submitLabel,
  onCancel,
  onVerified,
}: {
  readonly submitLabel: string;
  readonly onCancel: () => void;
  readonly onVerified: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | undefined>();
  const [resendIn, setResendIn] = useState(0);
  const sentOnce = useRef(false);

  const send: Attempt = async () => {
    setSending(true);
    setSendError(undefined);
    const { error } = await authClient.twoFactor.sendOtp();
    setSending(false);
    if (error) {
      setSendError(twoFactorSettingsError({ status: error.status, code: error.code }));
      return error;
    }
    setResendIn(RESEND_AFTER_S);
    return undefined;
  };

  useEffect(() => {
    if (sentOnce.current) return;
    sentOnce.current = true;
    // Se manda una sola vez al abrir.
    void send();
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => {
      setResendIn((left) => left - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [resendIn]);

  return (
    <div className="flex flex-col gap-2">
      <FormAlert message={sendError} />
      <CodeStep
        label="Código del email"
        submitLabel={submitLabel}
        onCancel={onCancel}
        onSubmit={async (code) => {
          const { error } = await authClient.twoFactor.verifyOtp({ code });
          if (error) return error;
          onVerified();
          return undefined;
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={sending || resendIn > 0}
        onClick={() => void send()}
      >
        {sending ? (
          <Loader2Icon className="h-4 w-4 animate-spin" />
        ) : (
          <RefreshCwIcon className="h-4 w-4" />
        )}
        {resendIn > 0 ? `Pedir otro código (en ${resendIn} s)` : 'Pedir otro código'}
      </Button>
    </div>
  );
}

function PasswordStep({
  submitLabel,
  destructive = false,
  onCancel,
  onSubmit,
}: {
  readonly submitLabel: string;
  readonly destructive?: boolean;
  readonly onCancel: () => void;
  /** Devuelve el error de Better Auth, si hubo. */
  readonly onSubmit: (password: string) => Promise<Failure | undefined | null>;
}) {
  const [error, setError] = useState<string | undefined>();
  const form = useForm<ConfirmPasswordInput>({
    resolver: contractResolver(ConfirmPasswordInputSchema),
    defaultValues: { password: '' },
  });

  async function submit(values: ConfirmPasswordInput) {
    setError(undefined);
    const failure = await onSubmit(values.password);
    if (failure) {
      setError(twoFactorSettingsError({ status: failure.status, code: failure.code }));
      form.resetField('password');
    }
  }

  const pending = form.formState.isSubmitting;

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
      >
        <FormAlert message={error} />
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Contraseña</FormLabel>
              <FormControl>
                <PasswordInput autoComplete="current-password" autoFocus {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            type="submit"
            variant={destructive ? 'destructive' : 'default'}
            disabled={pending}
          >
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function CodeStep({
  label,
  submitLabel,
  backup = false,
  onCancel,
  onSubmit,
}: {
  readonly label: string;
  readonly submitLabel: string;
  /** Un código de respaldo (letras y guion) en lugar de 6 dígitos. */
  readonly backup?: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: (code: string) => Promise<Failure | undefined | null>;
}) {
  const [error, setError] = useState<string | undefined>();
  const form = useForm<TwoFactorCodeInput>({
    resolver: contractResolver(TwoFactorCodeInputSchema),
    defaultValues: { code: '' },
  });

  async function submit(values: TwoFactorCodeInput) {
    setError(undefined);
    const failure = await onSubmit(values.code.trim());
    if (failure) {
      setError(twoFactorSettingsError({ status: failure.status, code: failure.code }));
      form.resetField('code');
    }
  }

  const pending = form.formState.isSubmitting;

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => void form.handleSubmit(submit)(event)}
      >
        <FormAlert message={error} />
        <FormField
          control={form.control}
          name="code"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <FormControl>
                <Input
                  {...(backup
                    ? { autoComplete: 'off', maxLength: 32 }
                    : { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 6 })}
                  autoFocus
                  className="font-mono tracking-widest"
                  {...field}
                />
              </FormControl>
              {backup && <FormDescription>Con el guion, por ejemplo abcde-12345.</FormDescription>}
              <FormMessage />
            </FormItem>
          )}
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}

function BackupCodes({ codes }: { readonly codes: readonly string[] }) {
  const text = codes.join('\n');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Copiaste los códigos');
    } catch {
      toast.error('No pudimos copiarlos. Seleccionalos y copialos a mano.');
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([`${text}\n`], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'norde-codigos-de-respaldo.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/40 p-3 font-mono text-sm select-all">
        {codes.map((code) => (
          <li key={code} className="text-center">
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          <CopyIcon className="h-4 w-4" />
          Copiar
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <DownloadIcon className="h-4 w-4" />
          Descargar
        </Button>
      </div>
    </div>
  );
}
