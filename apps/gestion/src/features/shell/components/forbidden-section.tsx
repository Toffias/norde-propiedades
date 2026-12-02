import { Button } from '@norde/ui/components/button';
import { Card } from '@norde/ui/components/card';
import { LockIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * El aviso de una pantalla que quien entra no puede ver (su caso de uso devolvió `Forbidden`). Es
 * el mismo en todo el panel: mantiene la cabecera de la pantalla (`header`, su `PageHeader`; en
 * "Mi empresa" la pone el layout) y explica qué hacer.
 */
export function ForbiddenSection({ header }: { readonly header?: ReactNode }) {
  const notice = (
    <Card role="alert" className="items-center gap-4 px-5 py-10 text-center">
      <div className="rounded-full bg-muted p-3">
        <LockIcon className="h-6 w-6 text-muted-foreground" aria-hidden />
      </div>
      <div className="flex max-w-sm flex-col gap-1">
        <h2 className="font-body text-base font-semibold">No podés ver esta sección</h2>
        <p className="text-sm leading-normal text-muted-foreground">
          Tu rol no tiene permiso para verla. Si la necesitás, pedile acceso a un administrador.
        </p>
      </div>
      <Button asChild variant="outline" size="sm">
        <Link href="/">Ir al inicio</Link>
      </Button>
    </Card>
  );
  if (header === undefined) return notice;
  return (
    <div className="flex flex-col gap-5">
      {header}
      {notice}
    </div>
  );
}
