import { cn } from '@norde/ui/lib/utils';
import Image from 'next/image';
import type { CSSProperties } from 'react';

import { BUSINESS } from '../../constants/business';
import { getCompanyLogo, type CompanyLogo as CompanyLogoData } from '../../lib/brand/company-logo';
import { getLogoSizes } from '../../lib/brand/logo-size-query';
import type { LogoSizes } from '../../lib/brand/logo-size';
import { routes } from '../../lib/seo/routes';
import { NordeLogo } from './norde-logo';

type LogoPlacement = 'header' | 'footer' | 'splash';

/** El alto del logo en la pantalla de carga: fijo, no se ajusta desde Payload. */
const SPLASH_HEIGHT = { mobile: 72, desktop: 96 } as const;

/**
 * Cuánto más ancho que alto puede ser un logo, para pedirle al optimizador un ancho que alcance sin
 * conocer la proporción del archivo (un wordmark apaisado anda por 3:1).
 */
const MAX_ASPECT_RATIO = 4;

/** El alto del logo cargado, según dónde va: lo elige Norde en Payload ("Apariencia"). */
function heightStyle(
  placement: LogoPlacement,
  sizes: LogoSizes,
): CSSProperties & Record<`--${string}`, string> {
  if (placement === 'footer') return { height: sizes.footer };
  if (placement === 'splash') {
    return {
      '--logo-h': `${SPLASH_HEIGHT.mobile}px`,
      '--logo-h-sm': `${SPLASH_HEIGHT.desktop}px`,
    };
  }
  // Variables CSS: el alto cambia con el ancho de la pantalla y un `style` no tiene media queries.
  return {
    '--logo-h': `${sizes.header.mobile}px`,
    '--logo-h-sm': `${sizes.header.desktop}px`,
  };
}

/** El ancho máximo que ocupa el logo en pantalla, para el `sizes` de la imagen optimizada. */
function displayWidth(placement: LogoPlacement, sizes: LogoSizes): number {
  const height =
    placement === 'footer'
      ? sizes.footer
      : placement === 'splash'
        ? SPLASH_HEIGHT.desktop
        : sizes.header.desktop;
  return Math.round(height * MAX_ASPECT_RATIO);
}

function LogoImage({
  logo,
  variant,
  placement,
  sizes,
  className,
}: {
  readonly logo: CompanyLogoData;
  readonly variant: 'light' | 'dark';
  readonly placement: LogoPlacement;
  readonly sizes: LogoSizes;
  readonly className?: string;
}) {
  // El archivo original llega a pesar decenas de KB para mostrarse a 50 px de alto: pasa por el
  // optimizador (WebP al ancho justo). Un SVG no se optimiza (Next no lo convierte).
  const svg = logo.contentType === 'image/svg+xml';
  return (
    <Image
      src={routes.companyLogo(logo.version, variant)}
      alt={BUSINESS.name}
      // Solo indican la proporción para reservar el lugar: el tamaño real lo da `style`.
      width={240}
      height={80}
      sizes={`${displayWidth(placement, sizes)}px`}
      unoptimized={svg}
      priority
      style={heightStyle(placement, sizes)}
      className={cn(
        'w-auto object-contain',
        placement !== 'footer' && 'h-(--logo-h) sm:h-(--logo-h-sm)',
        className,
      )}
    />
  );
}

/**
 * El logo de Norde: el que cargaron en el panel (Mi empresa) o, si no hay, el dibujado con texto.
 * Si cargaron también uno para fondos oscuros, ese reemplaza al común en el tema oscuro. Se muestra
 * siempre con sus colores, también sobre la foto de una portada.
 */
export async function CompanyLogo({
  placement,
  fallbackClassName,
}: {
  /** Dónde va: define el alto de la imagen (el ancho sigue la proporción del logo). */
  readonly placement: LogoPlacement;
  /** Para el logo de texto, cuando no hay uno cargado. */
  readonly fallbackClassName?: string;
}) {
  const [light, dark, sizes] = await Promise.all([
    getCompanyLogo('light'),
    getCompanyLogo('dark'),
    getLogoSizes(),
  ]);
  // Con logo oscuro, el común (o el de texto) se oculta en el tema oscuro y el oscuro aparece.
  const lightOnly = dark === null ? undefined : 'dark:hidden';

  return (
    <>
      {light === null ? (
        <NordeLogo className={cn(fallbackClassName, lightOnly)} />
      ) : (
        <LogoImage
          logo={light}
          variant="light"
          placement={placement}
          sizes={sizes}
          {...(lightOnly ? { className: lightOnly } : {})}
        />
      )}
      {dark !== null && (
        <LogoImage
          logo={dark}
          variant="dark"
          placement={placement}
          sizes={sizes}
          className="hidden dark:block"
        />
      )}
    </>
  );
}
