import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getContainer } from '../../../../container';
import {
  PortalActivity,
  type PortalActivityTexts,
} from '../../../../features/portals/components/portal-activity';
import type { SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Actividad de Zonaprop' };

const TEXTS: PortalActivityTexts = {
  path: '/mi-empresa/actividad-zonaprop',
  portal: 'Zonaprop',
  shortName: 'Zonaprop',
  searchHint: 'Código de ficha, código o ID del aviso, ruta o estado HTTP',
};

export default async function ZonapropActivityPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const portals = getContainer().portals;
  if (!portals || !actor.can('system-health:read') || !actor.can('portals:manage')) notFound();
  return (
    <PortalActivity texts={TEXTS} list={portals.listZonapropTraffic} searchParams={searchParams} />
  );
}
