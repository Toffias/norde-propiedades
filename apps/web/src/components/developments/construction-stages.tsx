import type { ConstructionStatusValue } from '@norde/core/properties/contracts';
import { cn } from '@norde/ui/lib/utils';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import type { DevelopmentsLandingStats } from '../../lib/developments/queries';
import { developmentsHref } from '../../lib/developments/listing-filters';
import { SectionHeading } from '../layout/section-heading';

interface Stage {
  readonly status: ConstructionStatusValue;
  readonly title: string;
  readonly text: string;
  readonly points: readonly string[];
}

/** Las tres etapas de obra, en orden, con lo que conviene de cada una. */
const STAGES: readonly Stage[] = [
  {
    status: 'pre_sale',
    title: 'En pozo',
    text: 'Para quien planifica: entrás al mejor valor y pagás mientras se construye.',
    points: ['Precio de lanzamiento', 'Elegís la unidad y la orientación', 'Pagos durante la obra'],
  },
  {
    status: 'under_construction',
    title: 'En construcción',
    text: 'El edificio ya está en marcha: ves cómo avanza y la entrega está más cerca.',
    points: [
      'Obra a la vista',
      'Menos espera hasta las llaves',
      'Recorrés el avance con un asesor',
    ],
  },
  {
    status: 'finished',
    title: 'A estrenar',
    text: 'Terminado y listo para mudarte o alquilar desde el primer mes.',
    points: ['Lo que ves es lo que comprás', 'Te mudás enseguida', 'Renta desde el primer mes'],
  },
];

/**
 * "Elegí cuándo entrar": una tarjeta por etapa de obra con su cantidad, que lleva al listado
 * filtrado. Las etapas sin emprendimientos no se muestran.
 */
export function ConstructionStages({ stats }: { readonly stats: DevelopmentsLandingStats }) {
  const stages = STAGES.map((stage, index) => ({
    ...stage,
    step: index + 1,
    count: stats.byStatus[stage.status],
  })).filter((stage) => stage.count > 0);
  if (stages.length === 0) return null;

  return (
    <section
      id="etapas"
      aria-labelledby="stages-title"
      className="mx-auto max-w-7xl scroll-mt-28 px-4 sm:px-6"
    >
      <SectionHeading
        id="stages-title"
        title="Elegí"
        accent="cuándo entrar"
        description="No es lo mismo comprar en pozo que a estrenar: elegí según cuándo te querés mudar."
      />
      <ul className="mt-8 grid gap-4 md:grid-cols-3">
        {stages.map((stage) => (
          <li key={stage.status} className="flex">
            <Link
              href={developmentsHref(
                { sort: 'newest', page: 1 },
                { constructionStatus: stage.status },
              )}
              className="group bg-card hover:border-primary flex w-full flex-col gap-3 rounded-md border p-6 transition-[border-color,translate,box-shadow] duration-300 hover:-translate-y-0.5 hover:shadow-xl motion-reduce:hover:translate-y-0"
            >
              <span className="flex items-center gap-4">
                <span aria-hidden className="font-display text-primary text-5xl leading-none">
                  {String(stage.step).padStart(2, '0')}
                </span>
                <span aria-hidden className="flex flex-1 gap-1">
                  {STAGES.map((other, index) => (
                    <span
                      key={other.status}
                      className={cn(
                        'h-1 flex-1 rounded-full',
                        index < stage.step ? 'bg-primary' : 'bg-border',
                      )}
                    />
                  ))}
                </span>
              </span>
              <span className="text-xl font-extrabold">{stage.title}</span>
              <span className="text-muted-foreground text-[0.9375rem]">{stage.text}</span>
              <ul className="grid gap-1.5 text-sm">
                {stage.points.map((point) => (
                  <li key={point} className="before:text-primary before:me-2 before:content-['—']">
                    {point}
                  </li>
                ))}
              </ul>
              <span className="mt-auto flex items-center justify-between border-t border-dashed pt-4 text-sm font-bold">
                {stage.count === 1 ? '1 emprendimiento' : `${stage.count} emprendimientos`}
                <span className="bg-primary text-primary-foreground grid size-9 place-items-center rounded-full transition-transform duration-300 group-hover:-rotate-45">
                  <ArrowRight aria-hidden className="size-4" />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
