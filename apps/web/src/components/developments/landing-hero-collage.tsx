'use client';

import { cn } from '@norde/ui/lib/utils';
import { ArrowRight, Building2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import type { FeaturedDevelopmentView } from '../../lib/developments/view';
import { isExternal } from '../../lib/properties/images';
import { SkeletonImage } from '../layout/skeleton-image';

/** Cada cuánto cambia la foto grande. */
const ROTATE_MS = 3500;
/** Fotos que rotan en la grande; las dos siguientes van chicas al costado (solo desktop). */
const MAIN_PHOTOS = 3;

/**
 * El collage de la portada de emprendimientos: una foto grande que rota (pausada con
 * `prefers-reduced-motion`), dos chicas al costado en desktop y la tarjeta del emprendimiento.
 */
export function LandingHeroCollage({
  development,
}: {
  readonly development: FeaturedDevelopmentView;
}) {
  const main = development.photos.slice(0, MAIN_PHOTOS);
  const side = development.photos.slice(MAIN_PHOTOS, MAIN_PHOTOS + 2);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (main.length < 2) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => {
      setCurrent((index) => (index + 1) % main.length);
    }, ROTATE_MS);
    return () => {
      clearInterval(timer);
    };
  }, [main.length]);

  return (
    <div className="relative h-[21rem] sm:h-[28rem] lg:h-[min(68vh,38rem)]">
      <div
        className={cn(
          'bg-muted absolute inset-0 overflow-hidden rounded-md',
          side.length > 0 && 'lg:right-[18%] lg:bottom-[8%]',
        )}
      >
        {main.length === 0 ? (
          <Building2
            aria-hidden
            className="text-muted-foreground absolute top-1/2 left-1/2 size-12 -translate-x-1/2 -translate-y-1/2"
          />
        ) : (
          main.map((photo, index) => (
            <SkeletonImage
              key={photo.src}
              src={photo.src}
              alt={photo.alt}
              fill
              sizes="(min-width: 1024px) 50vw, 100vw"
              priority={index === 0}
              unoptimized={isExternal(photo.src)}
              aria-hidden={index !== current}
              className={cn(
                'object-cover transition-opacity duration-1000',
                index === current ? 'opacity-100' : 'opacity-0',
              )}
            />
          ))
        )}
        {main.length > 1 && (
          <span aria-hidden className="absolute top-4 left-4 flex gap-1.5">
            {main.map((photo, index) => (
              <span
                key={photo.src}
                className={cn(
                  'h-[3px] w-6 rounded-full transition-colors',
                  index === current ? 'bg-white' : 'bg-white/40',
                )}
              />
            ))}
          </span>
        )}
      </div>

      {side.map((photo, index) => (
        <div
          key={photo.src}
          className={cn(
            'border-band absolute right-0 hidden w-[34%] overflow-hidden rounded-md border-4 shadow-2xl lg:block',
            index === 0 ? 'top-[8%] h-[36%]' : 'bottom-0 h-[40%]',
          )}
        >
          <SkeletonImage
            src={photo.src}
            alt={photo.alt}
            fill
            sizes="20vw"
            unoptimized={isExternal(photo.src)}
            className="object-cover"
          />
        </div>
      ))}

      <div
        className={cn(
          'bg-background text-foreground absolute inset-x-3 bottom-3 rounded-md p-4 shadow-2xl sm:inset-x-auto sm:left-5 sm:max-w-xs',
          side.length > 0 ? 'sm:bottom-5 lg:bottom-[calc(8%+1.25rem)]' : 'sm:bottom-5',
        )}
      >
        <p className="text-primary text-[11px] font-bold tracking-[0.14em] uppercase">
          Destacado{development.constructionLabel && ` · ${development.constructionLabel}`}
        </p>
        <p className="font-display mt-0.5 text-3xl leading-tight">{development.name}</p>
        <p className="text-muted-foreground mt-1 text-[13px]">
          {[development.location, development.deliveryLabel].filter(Boolean).join(' · ')}
        </p>
        <Link
          href={development.href}
          className="border-primary mt-2 inline-flex items-center gap-1.5 border-b-2 text-[13px] font-bold"
        >
          Conocé el proyecto
          <ArrowRight aria-hidden className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}
