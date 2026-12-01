'use client';

import { Play } from 'lucide-react';
import { useState } from 'react';

import { youtubeEmbedUrl, youtubeThumbnailUrl } from '../../lib/properties/youtube';
import { SkeletonImage } from '../layout/skeleton-image';

/**
 * Un video de YouTube dentro de la ficha. Hasta que se toca play muestra solo la miniatura: el
 * reproductor de YouTube pesa cerca de 1 MB de scripts y frenaría la carga de la página.
 */
export function YouTubePlayer({ id, title }: { readonly id: string; readonly title: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="relative aspect-video overflow-hidden rounded-2xl border bg-black">
      {playing ? (
        <iframe
          src={youtubeEmbedUrl(id)}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 size-full"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setPlaying(true);
          }}
          aria-label={`Reproducir: ${title}`}
          className="group absolute inset-0 size-full cursor-pointer"
        >
          <SkeletonImage
            src={youtubeThumbnailUrl(id)}
            alt=""
            fill
            sizes="(min-width: 640px) 40vw, 100vw"
            unoptimized
            className="object-cover"
          />
          <span className="absolute inset-0 grid place-items-center bg-black/20 transition-colors group-hover:bg-black/30">
            <span className="bg-primary text-primary-foreground grid size-16 place-items-center rounded-full shadow-lg transition-transform group-hover:scale-105">
              <Play aria-hidden className="ml-1 size-7 fill-current" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
