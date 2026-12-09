import type { Metadata } from 'next';

import { ConstructionStages } from '../../../components/developments/construction-stages';
import { LandingCatalog } from '../../../components/developments/landing-catalog';
import { LandingClosing } from '../../../components/developments/landing-closing';
import { LandingHero } from '../../../components/developments/landing-hero';
import { NeighborhoodShowcase } from '../../../components/developments/neighborhood-showcase';
import { neighborhoodCovers } from '../../../lib/developments/neighborhood-cover-queries';
import { withNeighborhoodCovers } from '../../../lib/developments/neighborhood-covers';
import {
  developmentNeighborhoods,
  developmentsLandingHero,
  developmentsLandingStats,
  searchDevelopments,
} from '../../../lib/developments/queries';
import { buildMetadata, withBrand } from '../../../lib/seo/metadata';
import { routes } from '../../../lib/seo/routes';

// La landing de emprendimientos: portada con el destacado, etapas de obra, barrios, los más
// recientes y el cierre con WhatsApp. El listado con todos los filtros es `/emprendimientos/listado`.
// Por request (el build corre sin base); los datos salen del caché.
export const dynamic = 'force-dynamic';

/** Tarjetas de la sección "Encontrá el tuyo": dos filas en desktop. */
const CATALOG_COUNT = 6;

export function generateMetadata(): Metadata {
  return buildMetadata({
    title: withBrand('Emprendimientos en pozo y a estrenar'),
    description:
      'Departamentos en pozo, en construcción y a estrenar en los barrios donde trabajamos. Elegí la etapa y el barrio, y consultá las unidades disponibles con Norde Propiedades.',
    path: routes.developments(),
  });
}

export default async function DevelopmentsLandingPage() {
  const [hero, stats, neighborhoods, covers, latest] = await Promise.all([
    developmentsLandingHero(),
    developmentsLandingStats(),
    developmentNeighborhoods(),
    neighborhoodCovers(),
    searchDevelopments({ sort: 'newest', page: 1 }, CATALOG_COUNT),
  ]);

  return (
    <div>
      <LandingHero
        development={hero}
        stats={stats}
        neighborhoodNames={neighborhoods.map((n) => n.name)}
      />
      <div className="space-y-20 py-20 sm:space-y-24 sm:py-24">
        <ConstructionStages stats={stats} />
        <NeighborhoodShowcase neighborhoods={withNeighborhoodCovers(neighborhoods, covers)} />
        <LandingCatalog developments={latest.items} stats={stats} />
      </div>
      <LandingClosing />
    </div>
  );
}
