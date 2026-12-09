import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import { routes } from '../../lib/seo/routes';
import { whatsappHref } from '../../lib/whatsapp';

/**
 * El cierre de la landing de emprendimientos: banda oscura con el WhatsApp de un asesor (o, si
 * Norde no tiene número cargado, el contacto) y el listado completo.
 */
export function LandingClosing() {
  const whatsapp = whatsappHref('Hola, quiero información sobre los emprendimientos de Norde.');

  return (
    <section
      aria-labelledby="closing-title"
      className="bg-band text-band-foreground relative isolate overflow-hidden"
    >
      <span
        aria-hidden
        className="border-brand-300/20 absolute -top-16 -right-16 -z-10 size-64 rounded-full border"
      />
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-14 sm:px-6 sm:py-16 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-10">
        <div className="space-y-3">
          <p className="text-brand-300 text-xs font-bold tracking-[0.24em] uppercase">Hablemos</p>
          <h2 id="closing-title" className="text-3xl leading-[1.05] font-extrabold sm:text-5xl">
            ¿Encontraste{' '}
            <span className="font-accent text-brand-300 font-normal tracking-normal italic">
              el tuyo
            </span>
            ?
          </h2>
          <p className="text-band-foreground/70 max-w-xl">
            Contanos qué buscás y un asesor te muestra las unidades disponibles, los planos y las
            formas de pago.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 md:flex-nowrap md:justify-self-end">
          {whatsapp ? (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-whatsapp inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-md px-6 font-bold whitespace-nowrap text-white transition-opacity hover:opacity-90 sm:flex-none"
            >
              <WhatsAppIcon className="size-5" />
              Hablar con un asesor
            </a>
          ) : (
            <Link
              href={routes.contact()}
              className="bg-primary text-primary-foreground hover:bg-primary-700 inline-flex h-12 flex-1 items-center justify-center rounded-md px-6 font-bold whitespace-nowrap transition-colors sm:flex-none"
            >
              Contactanos
            </Link>
          )}
          <Link
            href={routes.developmentsList()}
            className="border-band-foreground/35 hover:border-band-foreground inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-md border px-6 font-bold whitespace-nowrap transition-colors sm:flex-none"
          >
            Ver todos
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
