import { PlayCircle, Rotate3d } from 'lucide-react';

import { isExternal } from '../../lib/properties/images';
import { youtubeVideoId } from '../../lib/properties/youtube';
import type { ListingImage } from '../../lib/properties/view';
import { SkeletonImage } from '../layout/skeleton-image';

import { YouTubePlayer } from './youtube-player';

/**
 * "Planos y videos" de la ficha de una propiedad o de un emprendimiento. Los videos de YouTube se
 * ven en la página; cualquier otro link (un video viejo, un recorrido 360) queda como botón.
 */
export function ListingMedia({
  floorPlans,
  videoUrls,
  tourUrls,
}: {
  readonly floorPlans: readonly ListingImage[];
  readonly videoUrls: readonly string[];
  readonly tourUrls: readonly string[];
}) {
  const players: { readonly id: string; readonly title: string }[] = [];
  const links: {
    readonly url: string;
    readonly label: string;
    readonly Icon: typeof PlayCircle;
  }[] = [];
  videoUrls.forEach((url, i) => {
    const id = youtubeVideoId(url);
    const number = (i + 1).toString();
    if (id === undefined) links.push({ url, label: `Ver el video ${number}`, Icon: PlayCircle });
    else players.push({ id, title: `Video ${number}` });
  });
  tourUrls.forEach((url, i) => {
    links.push({ url, label: `Recorrido 360° ${(i + 1).toString()}`, Icon: Rotate3d });
  });
  if (floorPlans.length === 0 && players.length === 0 && links.length === 0) return null;
  return (
    <section aria-labelledby="media-title" className="space-y-4">
      <h2 id="media-title" className="text-xl font-extrabold">
        Planos y videos
      </h2>
      {players.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {players.map(({ id, title }) => (
            <li key={id} className={players.length === 1 ? 'sm:col-span-2' : undefined}>
              <YouTubePlayer id={id} title={title} />
            </li>
          ))}
        </ul>
      )}
      {floorPlans.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {floorPlans.map((plan) => (
            <li
              key={plan.src}
              className="bg-card relative aspect-[4/3] overflow-hidden rounded-2xl border"
            >
              <a href={plan.src} target="_blank" rel="noopener noreferrer" aria-label={plan.alt}>
                <SkeletonImage
                  src={plan.src}
                  alt={plan.alt}
                  fill
                  sizes="(min-width: 640px) 40vw, 100vw"
                  unoptimized={isExternal(plan.src)}
                  className="object-contain p-2"
                />
              </a>
            </li>
          ))}
        </ul>
      )}
      {links.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {links.map(({ url, label, Icon }) => (
            <li key={url}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:bg-muted inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors"
              >
                <Icon aria-hidden className="size-4" />
                {label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
