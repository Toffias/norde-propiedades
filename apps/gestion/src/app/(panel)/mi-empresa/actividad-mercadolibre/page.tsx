import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { getContainer } from '../../../../container';
import {
  PortalActivity,
  type PortalActivityTexts,
} from '../../../../features/portals/components/portal-activity';
import type { SearchParams } from '../../../../lib/list-params';
import { requireSession } from '../../../../lib/session';

export const metadata: Metadata = { title: 'Actividad de Mercado Libre' };

const TEXTS: PortalActivityTexts = {
  path: '/mi-empresa/actividad-mercadolibre',
  portal: 'Mercado Libre',
  shortName: 'ML',
  searchHint: 'MLA, código de ficha, ruta, estado HTTP o ID de solicitud',
};

export default async function MercadoLibreActivityPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const { actor } = await requireSession();
  const portals = getContainer().portals;
  if (!portals || !actor.can('system-health:read') || !actor.can('portals:manage')) notFound();
  return (
    <PortalActivity
      texts={TEXTS}
      list={portals.listMercadoLibreTraffic}
      searchParams={searchParams}
    />
  );
}
