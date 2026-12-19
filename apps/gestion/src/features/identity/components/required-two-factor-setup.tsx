'use client';

import { Button } from '@norde/ui/components/button';
import { ShieldCheckIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';

import { authClient } from '../../../lib/auth-client';
import { TwoFactorSettings } from './two-factor-settings';

/**
 * La pantalla obligatoria de un administrador sin verificación en dos pasos (ADR 0063): solo puede
 * activarla o salir. Al activarla, la página lo manda al panel.
 */
export function RequiredTwoFactorSetup({
  email,
  required,
}: {
  readonly email: string;
  readonly required: boolean;
}) {
  const router = useRouter();

  async function signOut() {
    await authClient.signOut();
    router.replace('/ingresar');
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <ShieldCheckIcon className="h-5 w-5 text-muted-foreground" aria-hidden />
          <h1 className="font-body text-base font-semibold">Activá la verificación en dos pasos</h1>
        </div>
        <p className="text-sm leading-normal text-muted-foreground">
          Como administrador, para usar el panel necesitás un segundo paso al ingresar. Elegí cómo
          querés recibir el código.
        </p>
      </header>

      <TwoFactorSettings method={undefined} required={required} email={email} />

      <Button type="button" variant="ghost" size="sm" onClick={() => void signOut()}>
        Salir
      </Button>
    </section>
  );
}
