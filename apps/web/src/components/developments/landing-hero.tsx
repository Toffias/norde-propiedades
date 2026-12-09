import { ArrowRight } from 'lucide-react';

import type { DevelopmentsLandingStats } from '../../lib/developments/queries';
import { joinNames, type FeaturedDevelopmentView } from '../../lib/developments/view';
import { LandingHeroCollage } from './landing-hero-collage';

interface LandingHeroProps {
  /** El destacado del panel o, sin él, el próximo a entregarse (`developmentsLandingHero`). */
  readonly development: FeaturedDevelopmentView | null;
  readonly stats: DevelopmentsLandingStats;
  /** Los barrios con más emprendimientos, para el texto ("en Villa Luro, Liniers y Mataderos"). */
  readonly neighborhoodNames: readonly string[];
}

/** Barrios que nombra el texto de la portada; el resto queda en la sección de barrios. */
const NAMED_NEIGHBORHOODS = 3;

/**
 * La portada de la landing de emprendimientos, con el H1 de la página: propuesta, botones, cifras y
 * el collage del destacado. Banda oscura en los dos temas. En celular la foto va primero.
 */
export function LandingHero({ development, stats, neighborhoodNames }: LandingHeroProps) {
  const places = joinNames(neighborhoodNames.slice(0, NAMED_NEIGHBORHOODS));
  const figures = [
    { value: stats.total, label: stats.total === 1 ? 'emprendimiento' : 'emprendimientos' },
    { value: stats.neighborhoods, label: stats.neighborhoods === 1 ? 'barrio' : 'barrios' },
    { value: stats.byStatus.finished, label: 'ya terminados' },
  ].filter((figure) => figure.value > 0);

  return (
    <section
      aria-labelledby="developments-title"
      className="bg-band text-band-foreground relative isolate overflow-hidden"
    >
      <span
        aria-hidden
        className="border-brand-300/15 absolute -bottom-24 -left-24 -z-10 size-72 rounded-full border"
      />
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:min-h-[calc(100svh-7.625rem)] lg:grid-cols-[5fr_7fr] lg:items-center lg:gap-12">
        <div className="lg:order-first">
          <p className="text-brand-300 text-xs font-bold tracking-[0.24em] uppercase">
            Emprendimientos Norde
          </p>
          <h1
            id="developments-title"
            className="mt-3 text-[2.5rem] leading-[1.02] font-extrabold sm:text-6xl"
          >
            Tu próximo hogar,{' '}
            <span className="font-accent text-brand-300 font-normal tracking-normal italic">
              desde el pozo
            </span>
          </h1>
          <p className="text-band-foreground/75 mt-5 max-w-[44ch] text-[1.0625rem]">
            {places === ''
              ? 'Departamentos en pozo, en construcción y a estrenar.'
              : `Departamentos en pozo, en construcción y a estrenar en ${places}.`}{' '}
            Te acompañamos desde la primera consulta hasta la entrega de llaves.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a
              href="#emprendimientos"
              className="bg-primary text-primary-foreground hover:bg-primary-700 inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-md px-6 font-bold whitespace-nowrap transition-colors sm:flex-none"
            >
              Ver emprendimientos
              <ArrowRight aria-hidden className="size-4" />
            </a>
            <a
              href="#etapas"
              className="border-band-foreground/35 hover:border-band-foreground inline-flex h-12 flex-1 items-center justify-center rounded-md border px-6 font-bold whitespace-nowrap transition-colors sm:flex-none"
            >
              ¿Pozo o a estrenar?
            </a>
          </div>
          {figures.length > 0 && (
            <dl className="border-band-foreground/15 mt-9 flex flex-wrap gap-x-9 gap-y-4 border-t pt-6">
              {figures.map((figure) => (
                <div key={figure.label} className="flex flex-col-reverse">
                  <dt className="text-band-foreground/65 text-xs tracking-wide">{figure.label}</dt>
                  <dd className="font-display text-[2.75rem] leading-none">{figure.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {development && (
          <div className="order-first lg:order-last">
            <LandingHeroCollage development={development} />
          </div>
        )}
      </div>
    </section>
  );
}
