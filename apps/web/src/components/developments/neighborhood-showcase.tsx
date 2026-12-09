import { ArrowRight, Building2 } from 'lucide-react';
import Link from 'next/link';

import { developmentsHref } from '../../lib/developments/listing-filters';
import type { NeighborhoodShowcaseItem } from '../../lib/developments/queries';
import { isExternal } from '../../lib/properties/images';
import { SectionHeading } from '../layout/section-heading';
import { SkeletonImage } from '../layout/skeleton-image';

/**
 * "Elegí tu barrio", una sección de la landing de emprendimientos: un panel por barrio que lleva al
 * listado filtrado por ese barrio. En desktop el panel que se señala se ensancha y muestra el
 * detalle; en celular se apilan como franjas, con el detalle a la vista.
 */
export function NeighborhoodShowcase({
  neighborhoods,
}: {
  readonly neighborhoods: readonly NeighborhoodShowcaseItem[];
}) {
  if (neighborhoods.length === 0) return null;
  return (
    <section
      id="barrios"
      aria-labelledby="neighborhoods-title"
      className="mx-auto max-w-7xl scroll-mt-28 px-4 sm:px-6"
    >
      <SectionHeading
        id="neighborhoods-title"
        title="Elegí"
        accent="tu barrio"
        description="Edificios donde trabajamos todos los días."
      />

      <ul className="mt-8 flex flex-col gap-2.5 md:h-[22rem] md:flex-row">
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
                className="font-display absolute top-4 left-5 hidden text-sm md:block tracking-[0.2em] opacity-85"
              >
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="absolute inset-x-5 bottom-5">
                <span className="font-display block text-[2rem] leading-none text-balance md:text-[clamp(1.75rem,2.6vw,2.5rem)]">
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
