import { ArrowRight, Building2 } from 'lucide-react';
import Link from 'next/link';

import { developmentsHref } from '../../lib/developments/listing-filters';
import type { NeighborhoodShowcaseItem } from '../../lib/developments/queries';
import { isExternal } from '../../lib/properties/images';
import { TitleAccent } from '../layout/section-heading';
import { SkeletonImage } from '../layout/skeleton-image';

/**
 * La portada de emprendimientos ("Elegí tu barrio"), con el H1 de la página: ocupa la altura
 * visible debajo del header. "Ver todos" y un panel por barrio, que llevan al listado (filtrado
 * por ese barrio). En desktop el panel que se señala se ensancha y muestra el detalle; en celular
 * se apilan como franjas que llenan la pantalla, con el detalle a la vista.
 */
export function NeighborhoodShowcase({
  neighborhoods,
  allHref,
}: {
  readonly neighborhoods: readonly NeighborhoodShowcaseItem[];
  /** El listado completo, sin filtros. */
  readonly allHref: string;
}) {
  return (
    // Alto visible menos el header (barra de contacto + navegación).
    <section
      aria-labelledby="neighborhoods-title"
      className="flex min-h-[calc(100svh-8rem)] flex-col py-6 md:h-[calc(100svh-7.625rem)] md:min-h-[32rem] md:py-8"
    >
      <div className="max-w-2xl space-y-1">
        <h1 id="neighborhoods-title" className="text-3xl font-extrabold sm:text-4xl">
          Elegí <TitleAccent>tu barrio</TitleAccent>
        </h1>
        <p className="text-muted-foreground text-[0.9375rem] italic">
          Departamentos en pozo y a estrenar donde trabajamos todos los días.
        </p>
      </div>

      <ul className="mt-6 flex flex-1 flex-col gap-2.5 md:flex-row">
        <li className="flex md:flex-[0.7] md:transition-[flex-grow] md:duration-500 md:hover:flex-1">
          <Link
            href={allHref}
            className="group bg-band text-band-foreground flex w-full items-center justify-between gap-4 rounded-md p-5 md:flex-col md:items-start md:p-6"
          >
            <span className="font-display text-3xl leading-none">Ver todos</span>
            <span className="bg-primary text-primary-foreground grid size-12 shrink-0 place-items-center rounded-full transition-transform duration-300 group-hover:-rotate-45">
              <ArrowRight aria-hidden className="size-5" />
            </span>
          </Link>
        </li>
        {neighborhoods.map((neighborhood, index) => (
          <li
            key={neighborhood.locationId}
            className="flex min-h-36 min-w-0 flex-1 md:transition-[flex-grow] md:duration-500 md:ease-[cubic-bezier(0.2,0.7,0.2,1)] md:focus-within:flex-[2.4] md:hover:flex-[2.4]"
          >
            <Link
              href={developmentsHref(
                { sort: 'newest', page: 1 },
                { locationId: neighborhood.locationId },
              )}
              className="group bg-muted relative isolate flex w-full overflow-hidden rounded-md text-white"
            >
              {neighborhood.cover ? (
                <SkeletonImage
                  src={neighborhood.cover.src}
                  alt=""
                  fill
                  sizes="(min-width: 768px) 50vw, 100vw"
                  priority={index === 0}
                  unoptimized={isExternal(neighborhood.cover.src)}
                  className="-z-20 object-cover"
                />
              ) : (
                <Building2
                  aria-hidden
                  className="text-muted-foreground absolute top-1/2 left-1/2 -z-20 size-12 -translate-x-1/2 -translate-y-1/2"
                />
              )}
              <span
                aria-hidden
                className="absolute inset-0 -z-10 bg-gradient-to-b from-black/0 from-30% to-black/80"
              />
              <span
                aria-hidden
                className="font-display absolute top-4 left-5 text-sm tracking-[0.2em] opacity-85"
              >
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="absolute inset-x-5 bottom-5">
                <span className="font-display block text-[2rem] leading-none text-balance md:text-[clamp(2rem,3vw,2.875rem)]">
                  {neighborhood.name}
                </span>
                <span className="mt-2 inline-block rounded-full bg-white/15 px-2.5 py-1 text-[13px] font-bold backdrop-blur-sm">
                  {neighborhood.developmentCount === 1
                    ? '1 emprendimiento'
                    : `${String(neighborhood.developmentCount)} emprendimientos`}
                </span>
                <span className="mt-2 flex items-center gap-1.5 text-sm text-white/85 md:mt-0 md:max-h-0 md:overflow-hidden md:opacity-0 md:transition-all md:duration-500 md:group-hover:mt-2.5 md:group-hover:max-h-10 md:group-hover:opacity-100 md:group-focus-visible:mt-2.5 md:group-focus-visible:max-h-10 md:group-focus-visible:opacity-100">
                  <span className="border-brand-300 border-b font-semibold text-white">
                    Ver emprendimientos
                  </span>
                  <ArrowRight aria-hidden className="size-3.5" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
