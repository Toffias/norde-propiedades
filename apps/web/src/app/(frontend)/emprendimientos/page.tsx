import type { Metadata } from 'next';

import { NeighborhoodShowcase } from '../../../components/developments/neighborhood-showcase';
import { neighborhoodCovers } from '../../../lib/developments/neighborhood-cover-queries';
import { withNeighborhoodCovers } from '../../../lib/developments/neighborhood-covers';
import { developmentNeighborhoods } from '../../../lib/developments/queries';
import { buildMetadata, withBrand } from '../../../lib/seo/metadata';
import { routes } from '../../../lib/seo/routes';

// La portada de emprendimientos: "Elegí tu barrio", a pantalla completa. Cada barrio (y "Ver
// todos") lleva al listado con tarjetas y filtros (`/emprendimientos/listado`).
// Por request (el build corre sin base); los datos salen del caché.
export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMetadata({
    title: withBrand('Emprendimientos por barrio'),
    description:
      'Departamentos en pozo, en construcción y a estrenar en los barrios donde trabajamos. Elegí tu barrio y mirá las unidades disponibles con Norde Propiedades.',
    path: routes.developments(),
  });
}

export default async function DevelopmentsLandingPage() {
  const [neighborhoods, covers] = await Promise.all([
    developmentNeighborhoods(),
    neighborhoodCovers(),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <NeighborhoodShowcase
        neighborhoods={withNeighborhoodCovers(neighborhoods, covers)}
        allHref={routes.developmentsList()}
      />
    </div>
  );
}
