import { Card } from '@norde/ui/components/card';
import { PageHeader } from '@norde/ui/components/page-header';
import { ConstructionIcon, type LucideIcon } from 'lucide-react';

import { loadAllowedPaths } from '../queries';
import { ForbiddenSection } from './forbidden-section';

/**
 * Una pantalla del menú que todavía no está construida: muestra "Sección en desarrollo" a quien
 * tiene permiso y "No podés ver esta sección" al resto. Como no hay caso de uso que la cargue, el
 * permiso sale de las mismas reglas del menú (`route-access.ts`); cuando la pantalla exista, lo
 * decide su caso de uso.
 */
export async function UnderConstructionSection({
  href,
  icon,
  title,
  subtitle,
}: {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: string;
  readonly subtitle: string;
}) {
  const header = <PageHeader icon={icon} title={title} subtitle={subtitle} />;
  const allowed = await loadAllowedPaths();
  if (!allowed.includes(href)) return <ForbiddenSection header={header} />;

  return (
    <div className="flex flex-col gap-5">
      {header}
      <Card className="items-center gap-4 px-5 py-10 text-center">
        <div className="rounded-full bg-muted p-3">
          <ConstructionIcon className="h-6 w-6 text-muted-foreground" aria-hidden />
        </div>
        <div className="flex max-w-sm flex-col gap-1">
          <h2 className="font-body text-base font-semibold">Sección en desarrollo</h2>
          <p className="text-sm leading-normal text-muted-foreground">
            Estamos construyendo esta parte del panel. Muy pronto vas a poder usarla desde acá.
          </p>
        </div>
      </Card>
    </div>
  );
}
