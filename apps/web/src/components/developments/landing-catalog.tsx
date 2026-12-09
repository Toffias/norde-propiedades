import Link from 'next/link';

import {
  CONSTRUCTION_STATUS_OPTIONS,
  developmentsHref,
} from '../../lib/developments/listing-filters';
import type { DevelopmentsLandingStats } from '../../lib/developments/queries';
import type { DevelopmentCard } from '../../lib/developments/view';
import { routes } from '../../lib/seo/routes';
import { SectionHeading } from '../layout/section-heading';
import { DevelopmentGrid } from './development-card';

const CHIP =
  'bg-card hover:border-foreground inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors';

/**
 * Los emprendimientos más recientes de la landing, con chips por etapa que llevan al listado
 * filtrado (`/emprendimientos/listado`), donde están la paginación y el resto de los filtros.
 */
export function LandingCatalog({
  developments,
  stats,
}: {
  readonly developments: readonly DevelopmentCard[];
  readonly stats: DevelopmentsLandingStats;
}) {
  if (developments.length === 0) return null;
  const all = routes.developmentsList();

  return (
    <section
      id="emprendimientos"
      aria-labelledby="catalog-title"
      className="mx-auto max-w-7xl scroll-mt-28 px-4 sm:px-6"
    >
      <SectionHeading
        id="catalog-title"
        title="Encontrá"
        accent="el tuyo"
        {...(stats.total > developments.length && {
          link: { href: all, label: `Ver los ${stats.total}` },
        })}
      />
      <nav aria-label="Emprendimientos por etapa" className="mt-6">
        <ul className="flex flex-wrap gap-2">
          <li>
            <Link href={all} className={CHIP}>
              Todos <span className="text-muted-foreground text-xs">{stats.total}</span>
            </Link>
          </li>
          {CONSTRUCTION_STATUS_OPTIONS.filter((o) => stats.byStatus[o.value] > 0).map((o) => (
            <li key={o.value}>
              <Link
                href={developmentsHref(
                  { sort: 'newest', page: 1 },
                  { constructionStatus: o.value },
                )}
                className={CHIP}
              >
                {o.label}{' '}
                <span className="text-muted-foreground text-xs">{stats.byStatus[o.value]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6">
        <DevelopmentGrid developments={developments} />
      </div>
      {stats.total > developments.length && (
        <div className="mt-8 flex justify-center">
          <Link
            href={all}
            className="hover:border-foreground inline-flex h-12 items-center rounded-md border px-6 font-bold transition-colors"
          >
            Ver los {stats.total} emprendimientos
          </Link>
        </div>
      )}
    </section>
  );
}
