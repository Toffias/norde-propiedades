import { ArrowRight, Phone } from 'lucide-react';
import Link from 'next/link';

import { BUSINESS } from '../../constants/business';
import { routes } from '../../lib/seo/routes';

/**
 * Banda de tasación: lo primero que aparece al bajar desde el hero. Oscura en los dos temas, con
 * el pedido de tasación y, si hay teléfono, el botón para llamar. En desktop los botones van a la
 * derecha; en celular, debajo del texto.
 */
export function AppraisalBand() {
  return (
    <section
      aria-labelledby="appraisal-band-title"
      className="bg-band text-band-foreground relative isolate overflow-hidden"
    >
      {/* Círculos finos de adorno, en el rojo de la marca. */}
      <span
        aria-hidden
        className="border-brand-300/20 absolute -top-16 -right-16 -z-10 size-64 rounded-full border"
      />
      <span
        aria-hidden
        className="border-brand-300/15 absolute top-5 right-5 -z-10 size-36 rounded-full border"
      />
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-12 sm:px-6 sm:py-14 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-10">
        <div className="space-y-3">
          <p className="text-brand-300 text-xs font-bold tracking-[0.24em] uppercase">
            Vendé con quienes conocen el barrio
          </p>
          <h2
            id="appraisal-band-title"
            className="font-display text-[2rem] leading-[1.05] font-normal sm:text-5xl"
          >
            Tu propiedad vale lo que{' '}
            <span className="font-accent text-brand-300 italic">el barrio</span> sabe.
          </h2>
          <p className="text-band-foreground/70 max-w-xl">
            Tasamos con ventas reales de la zona, no con promedios de un portal.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 md:flex-nowrap md:justify-self-end">
          <Link
            href={routes.appraisals()}
            className="bg-primary text-primary-foreground hover:bg-primary-700 inline-flex h-12 items-center gap-2 rounded-md px-6 font-bold whitespace-nowrap transition-colors"
          >
            Pedir tasación
            <ArrowRight aria-hidden className="size-4" />
          </Link>
          {BUSINESS.telephone && (
            <a
              href={`tel:${BUSINESS.telephone}`}
              className="border-band-foreground/35 hover:border-band-foreground inline-flex h-12 items-center gap-2 rounded-md border px-6 font-bold whitespace-nowrap transition-colors"
            >
              <Phone aria-hidden className="size-4" />
              {BUSINESS.telephoneLabel ?? BUSINESS.telephone}
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
