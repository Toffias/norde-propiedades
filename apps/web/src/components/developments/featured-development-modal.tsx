'use client';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@norde/ui/components/dialog';
import { WhatsAppIcon } from '@norde/ui/components/whatsapp-icon';
import { cn } from '@norde/ui/lib/utils';
import { ArrowRight, Building2, CalendarDays, KeyRound, MapPin, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';

import type { FeaturedDevelopmentView } from '../../lib/developments/view';
import { isExternal } from '../../lib/properties/images';
import { routes } from '../../lib/seo/routes';
import { SkeletonImage } from '../layout/skeleton-image';

/** Ya se mostró en esta sesión (por emprendimiento: si cambia el destacado, se vuelve a ver). */
const SEEN_KEY = 'norde:featured-development-seen';
/** Cuánto tarda en aparecer la X: el tiempo mínimo a la vista. Esc cierra siempre (accesibilidad). */
const LOCK_MS = 2000;
/** Pausa después de la pantalla de carga, para que no aparezcan las dos juntas. */
const AFTER_SPLASH_MS = 500;
/** Cada cuánto rota el collage. */
const SHUFFLE_MS = 3200;
/** Desde este ancho, ventana; más chico, banner abajo (sin interstitial en mobile). */
const DESKTOP_QUERY = '(min-width: 768px)';

type Variant = 'modal' | 'banner';

/**
 * Ventana de bienvenida con el emprendimiento destacado: una vez por sesión, después de la pantalla
 * de carga. En desktop es una ventana con un collage de fotos que rota y la X aparece a los 2
 * segundos; en mobile, un banner chico abajo que no tapa el contenido. No se muestra en la ficha del
 * propio emprendimiento ni en un envío de propiedades (`/e/…`), que el cliente abre por un link.
 */
export function FeaturedDevelopmentModal({
  development,
  whatsappHref,
}: {
  readonly development: FeaturedDevelopmentView;
  readonly whatsappHref: string | null;
}) {
  const pathname = usePathname();
  const [variant, setVariant] = useState<Variant | undefined>();

  useEffect(() => {
    if (pathname === development.href || pathname.startsWith(routes.sharedListing(''))) return;
    try {
      if (sessionStorage.getItem(SEEN_KEY) === development.id) return;
    } catch {
      // Sin sessionStorage (modo privado estricto) no se puede recordar: no se muestra, para no
      // repetirla en cada página.
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const html = document.documentElement;
    const show = () => {
      timer = setTimeout(() => {
        try {
          sessionStorage.setItem(SEEN_KEY, development.id);
        } catch {
          return;
        }
        setVariant(window.matchMedia(DESKTOP_QUERY).matches ? 'modal' : 'banner');
      }, AFTER_SPLASH_MS);
    };
    // La pantalla de carga marca `data-splash` en <html>: se espera a que termine.
    if (html.getAttribute('data-splash') !== 'on') {
      show();
      return () => {
        clearTimeout(timer);
      };
    }
    const observer = new MutationObserver(() => {
      if (html.getAttribute('data-splash') === 'on') return;
      observer.disconnect();
      show();
    });
    observer.observe(html, { attributes: true, attributeFilter: ['data-splash'] });
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
    // Si la primera página era la del propio emprendimiento, aparece en la siguiente.
  }, [development.id, development.href, pathname]);

  const close = useCallback(() => {
    setVariant(undefined);
  }, []);

  if (variant === 'banner') {
    return <FeaturedBanner development={development} whatsappHref={whatsappHref} onClose={close} />;
  }
  return (
    <FeaturedDialog
      open={variant === 'modal'}
      development={development}
      whatsappHref={whatsappHref}
      onClose={close}
    />
  );
}

function FeaturedDialog({
  open,
  development,
  whatsappHref,
  onClose,
}: {
  readonly open: boolean;
  readonly development: FeaturedDevelopmentView;
  readonly whatsappHref: string | null;
  readonly onClose: () => void;
}) {
  const [locked, setLocked] = useState(true);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setLocked(false);
    }, LOCK_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Durante el bloqueo, el click afuera no cierra; Esc sí, siempre.
        onPointerDownOutside={(event) => {
          if (locked) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (locked) event.preventDefault();
        }}
        className="featured-dev-dialog bg-card grid max-h-[calc(100dvh-3rem)] w-[min(960px,calc(100%-3rem))] max-w-none gap-0 overflow-hidden rounded-[2rem] border-0 p-0 shadow-2xl sm:max-w-none md:grid-cols-[1.1fr_1fr]"
      >
        <PhotoCollage development={development} />
        <div className="relative flex min-w-0 flex-col overflow-x-hidden overflow-y-auto p-7 lg:p-10">
          <CloseButton locked={locked} onClose={onClose} />
          <p className="text-brand-600 dark:text-brand-300 flex items-center gap-1.5 text-xs font-extrabold tracking-[0.18em] uppercase">
            <Sparkles aria-hidden className="size-3.5" />
            Emprendimiento destacado
          </p>
          <DialogTitle className="mt-3 pr-10 text-3xl leading-[1.05] font-extrabold tracking-tight text-balance lg:text-4xl">
            {development.name}
          </DialogTitle>
          {development.location !== '' && (
            <p className="text-muted-foreground mt-2 flex items-center gap-1.5 text-sm font-semibold">
              <MapPin aria-hidden className="size-4 shrink-0" />
              {development.location}
            </p>
          )}

          <Chips development={development} className="mt-5" />

          {development.summary !== '' ? (
            <DialogDescription className="text-muted-foreground mt-5 text-sm leading-relaxed">
              {development.summary}
            </DialogDescription>
          ) : (
            <DialogDescription className="sr-only">
              Conocé el emprendimiento {development.name}.
            </DialogDescription>
          )}

          <div className="mt-auto pt-7">
            <p
              className={cn(
                'tracking-tight',
                development.priceFromLabel
                  ? 'text-2xl font-extrabold'
                  : 'text-muted-foreground text-lg font-bold',
              )}
            >
              {development.priceFromLabel ?? 'Consultá precios y formas de pago'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="featured-dev-cta bg-whatsapp flex h-12 grow items-center whitespace-nowrap justify-center gap-2 rounded-xl px-5 text-sm font-bold text-white shadow-lg transition-transform hover:-translate-y-0.5"
                >
                  <WhatsAppIcon className="size-5" />
                  Consultar por WhatsApp
                </a>
              )}
              <Link
                href={development.href}
                onClick={onClose}
                className="hover:bg-muted flex h-12 grow items-center justify-center gap-1.5 rounded-xl border px-5 whitespace-nowrap text-sm font-bold transition-colors"
              >
                Ver emprendimiento
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * La X, que aparece a los 2 segundos. Mientras tanto, un anillo se completa alrededor: así se
 * entiende que se va a poder cerrar.
 */
/** Variables CSS en línea: `CSSProperties` no las tipa. */
type CssVariables = CSSProperties & Record<`--${string}`, string>;

const RING_STYLE: CssVariables = { '--featured-lock': `${String(LOCK_MS)}ms` };

function CloseButton({
  locked,
  onClose,
}: {
  readonly locked: boolean;
  readonly onClose: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      disabled={locked}
      aria-label="Cerrar"
      className="text-foreground hover:bg-muted absolute top-5 right-5 grid size-10 place-items-center rounded-full transition-colors disabled:cursor-default disabled:hover:bg-transparent"
    >
      <svg aria-hidden viewBox="0 0 40 40" className="absolute inset-0 size-10 -rotate-90">
        <circle cx="20" cy="20" r="18" className="stroke-border fill-none" strokeWidth="2" />
        <circle
          cx="20"
          cy="20"
          r="18"
          pathLength={100}
          className="featured-dev-ring stroke-brand-600 fill-none"
          strokeWidth="2"
          strokeLinecap="round"
          style={RING_STYLE}
        />
      </svg>
      <X
        aria-hidden
        className={cn('size-4 transition-all duration-300', locked ? 'scale-50 opacity-0' : '')}
      />
    </button>
  );
}

/**
 * Hasta tres fotos apiladas e inclinadas, sobre el fondo del tema. Cada tanto la de adelante pasa
 * al fondo; también con un click. Con una sola foto, queda una sola, grande.
 */
function PhotoCollage({ development }: { readonly development: FeaturedDevelopmentView }) {
  const { photos } = development;
  const [front, setFront] = useState(0);
  const count = photos.length;

  const next = useCallback(() => {
    if (count > 1) setFront((current) => (current + 1) % count);
  }, [count]);

  useEffect(() => {
    if (count < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(next, SHUFFLE_MS);
    return () => {
      clearInterval(timer);
    };
  }, [count, next]);

  return (
    <div className="featured-dev-collage bg-card relative min-h-[420px] overflow-hidden border-r lg:min-h-[520px]">
      <div
        aria-hidden
        className="featured-dev-orb bg-foreground/5 absolute -top-24 -left-24 size-72 rounded-full blur-2xl"
      />
      <div
        aria-hidden
        className="featured-dev-orb bg-foreground/5 absolute -right-16 -bottom-28 size-80 rounded-full blur-2xl"
      />

      {count === 0 ? (
        <div className="text-muted-foreground absolute inset-0 grid place-items-center">
          <Building2 aria-hidden className="size-16" />
        </div>
      ) : (
        <button
          type="button"
          onClick={next}
          disabled={count < 2}
          aria-label={count > 1 ? 'Ver otra foto' : undefined}
          className="absolute inset-0 cursor-pointer disabled:cursor-default"
        >
          {photos.map((photo, index) => {
            const rank = (index - front + count) % count;
            return (
              <div
                key={photo.src}
                className="featured-dev-card absolute top-1/2 left-1/2 aspect-[4/5] w-[58%] bg-muted overflow-hidden rounded-2xl shadow-2xl ring-4 ring-white transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] dark:ring-white/20"
                style={cardStyle(rank, index)}
              >
                <SkeletonImage
                  src={photo.src}
                  alt={rank === 0 ? photo.alt : ''}
                  fill
                  sizes="(min-width: 1024px) 320px, 40vw"
                  priority={index === 0}
                  unoptimized={isExternal(photo.src)}
                  className="object-cover"
                />
              </div>
            );
          })}
        </button>
      )}

      {development.constructionLabel && (
        <span className="featured-dev-badge bg-brand-600 absolute bottom-6 left-6 rounded-full px-3.5 py-1.5 text-xs font-extrabold text-white shadow-lg">
          {development.constructionLabel}
        </span>
      )}
      {count > 1 && (
        <div aria-hidden className="absolute right-6 bottom-7 flex gap-1.5">
          {photos.map((photo, index) => (
            <span
              key={photo.src}
              className={cn(
                'bg-foreground h-1.5 rounded-full transition-all duration-500',
                index === front ? 'w-5' : 'w-1.5 opacity-30',
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Dónde queda cada foto según su lugar en la pila: adelante, atrás a la izquierda, atrás a la derecha. */
const CARD_POSITIONS: readonly CSSProperties[] = [
  { transform: 'translate(-50%, -50%) rotate(-2deg)', zIndex: 3, opacity: 1 },
  { transform: 'translate(-92%, -46%) rotate(-11deg) scale(0.86)', zIndex: 2, opacity: 0.95 },
  { transform: 'translate(-10%, -56%) rotate(9deg) scale(0.82)', zIndex: 1, opacity: 0.9 },
  // El resto espera detrás de la de adelante, sin verse.
  { transform: 'translate(-50%, -50%) rotate(0deg) scale(0.7)', zIndex: 0, opacity: 0 },
];

function cardStyle(rank: number, index: number): CssVariables {
  return {
    ...CARD_POSITIONS[Math.min(rank, CARD_POSITIONS.length - 1)],
    // Entran de a una.
    '--featured-delay': `${String(150 + index * 120)}ms`,
  };
}

function Chips({
  development,
  className,
}: {
  readonly development: FeaturedDevelopmentView;
  readonly className?: string;
}) {
  const chips = [
    { icon: Building2, label: development.typeLabel },
    { icon: CalendarDays, label: development.deliveryLabel },
    { icon: KeyRound, label: development.unitsLabel },
  ].flatMap(({ icon, label }) => (label ? [{ icon, label }] : []));
  return (
    <ul className={cn('flex flex-wrap gap-2', className)}>
      {chips.map(({ icon: Icon, label }) => (
        <li
          key={label}
          className="bg-muted flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
        >
          <Icon aria-hidden className="text-brand-600 dark:text-brand-300 size-3.5" />
          {label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Mobile: una tarjeta chica abajo, sin tapar la página (Google penaliza los interstitials). Deja
 * libre la esquina del botón flotante (WhatsApp o chat).
 */
function FeaturedBanner({
  development,
  whatsappHref,
  onClose,
}: {
  readonly development: FeaturedDevelopmentView;
  readonly whatsappHref: string | null;
  readonly onClose: () => void;
}) {
  const [first, second] = development.photos;
  return (
    <aside
      aria-label="Emprendimiento destacado"
      className="featured-dev-banner bg-card fixed right-22 bottom-4 left-3 z-(--z-float) flex items-center gap-3 rounded-2xl border p-2.5 pr-3 shadow-2xl"
    >
      <Link
        href={development.href}
        onClick={onClose}
        className="relative size-14 shrink-0"
        aria-label={`Ver ${development.name}`}
      >
        {second && (
          <span className="absolute inset-0 rotate-[10deg] overflow-hidden rounded-xl ring-2 ring-card">
            <SkeletonImage
              src={second.src}
              alt=""
              fill
              sizes="56px"
              unoptimized={isExternal(second.src)}
              className="object-cover"
            />
          </span>
        )}
        <span className="bg-muted absolute inset-0 -rotate-3 overflow-hidden rounded-xl ring-2 ring-card">
          {first ? (
            <SkeletonImage
              src={first.src}
              alt=""
              fill
              sizes="56px"
              unoptimized={isExternal(first.src)}
              className="object-cover"
            />
          ) : (
            <Building2 aria-hidden className="text-muted-foreground m-auto mt-4 size-6" />
          )}
        </span>
      </Link>
      <div className="min-w-0 flex-1">
        <p className="text-brand-600 dark:text-brand-300 flex items-center gap-1 text-[10px] font-extrabold tracking-[0.14em] uppercase">
          <Sparkles aria-hidden className="size-3" />
          Destacado
        </p>
        <Link
          href={development.href}
          onClick={onClose}
          className="block truncate text-sm leading-tight font-extrabold"
        >
          {development.name}
        </Link>
        <p className="text-muted-foreground truncate text-xs font-semibold">
          {development.priceFromLabel ?? development.location}
        </p>
      </div>
      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Consultar por WhatsApp por ${development.name}`}
          className="bg-whatsapp grid size-10 shrink-0 place-items-center rounded-full text-white"
        >
          <WhatsAppIcon className="size-5" />
        </a>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar"
        className="bg-card text-muted-foreground absolute -top-2.5 -right-2.5 grid size-7 place-items-center rounded-full border shadow"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </aside>
  );
}
