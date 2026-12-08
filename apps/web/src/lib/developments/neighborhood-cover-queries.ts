import 'server-only';

import config from '@payload-config';
import { unstable_cache } from 'next/cache';
import { getPayload } from 'payload';

import { BLOG_CACHE_TAG, BLOG_REVALIDATE_SECONDS } from '../blog/cache';
import type { ListingImage } from '../properties/view';
import { toSitePath } from '../seo/routes';
import { getSiteUrl } from '../site-url';
import { neighborhoodKey } from './neighborhood-covers';

/** Más portadas de las que puede tener la portada de barrios: ninguna queda afuera. */
const MAX_COVERS = 50;

type CoverEntry = readonly [key: string, cover: ListingImage];

/**
 * Las portadas cargadas en Payload, como pares (el caché de Next guarda JSON: un `Map` no
 * sobrevive). Con el tag del contenido editorial, que invalidan los hooks de la colección.
 */
const coverEntries = unstable_cache(
  async (): Promise<readonly CoverEntry[]> => {
    const result = await (
      await getPayload({ config })
    ).find({
      collection: 'neighborhood-covers',
      overrideAccess: false,
      depth: 1,
      limit: MAX_COVERS,
      sort: 'name',
      select: { name: true, cover: true },
    });
    const siteUrl = getSiteUrl();
    return result.docs.flatMap((doc): CoverEntry[] => {
      const media = typeof doc.cover === 'object' ? doc.cover : null;
      if (!media?.url) return [];
      return [
        [
          neighborhoodKey(doc.name),
          {
            src: toSitePath(media.url, siteUrl),
            width: media.width ?? null,
            height: media.height ?? null,
            alt: media.alt,
          },
        ],
      ];
    });
  },
  ['developments:neighborhood-covers'],
  { tags: [BLOG_CACHE_TAG], revalidate: BLOG_REVALIDATE_SECONDS },
);

/** Las portadas de barrio de Payload, por nombre normalizado (`neighborhoodKey`). */
export async function neighborhoodCovers(): Promise<ReadonlyMap<string, ListingImage>> {
  return new Map(await coverEntries());
}
